import SwiftUI
import WebKit
import AppKit
import Combine

private let appURL=URL(string:"https://technical.teamduck.pt/")!
private let appHost="technical.teamduck.pt"

@MainActor final class TechnicalShell: NSObject, ObservableObject {
    @Published var calendar:BridgeModel?
    @Published var presentingCalendar=false
    @Published var loadError:String?
    private(set) var web:WKWebView!
    private var owner:String?
    private var pending:String?
    private var bridgeHandler:NativeHandler!
    private var downloadDelegate:SafeDownload!
    private var loaded=false

    override init() {
        super.init()
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let controller=WKUserContentController()
        bridgeHandler=NativeHandler(shell:self)
        downloadDelegate=SafeDownload()
        controller.add(bridgeHandler,name:"teamDuckNativeCalendar")
        if let sourceURL=Bundle.main.url(forResource:"native-calendar",withExtension:"js"),
           let source=try? String(contentsOf:sourceURL,encoding:.utf8){
            controller.addUserScript(WKUserScript(source:source,injectionTime:.atDocumentEnd,forMainFrameOnly:true))
        }else{loadError="Não foi possível carregar a integração das agendas."}
        config.userContentController=controller
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        web.uiDelegate=self
        web.allowsBackForwardNavigationGestures=true
        web.customUserAgent=nil
    }
    func start() {
        guard !loaded else{return}
        loaded=true;web.load(URLRequest(url:appURL))
    }
    func reload() {loadError=nil;web.load(URLRequest(url:appURL))}
    func closeCalendar(){presentingCalendar=false}
    func requestOpen(){web.evaluateJavaScript("void window.TeamDuckNativeCalendar?.open(true)")}
    func tick() async {
        guard let calendar,owner==calendar.ownerID,calendar.connected else{return}
        await calendar.backgroundSync()
    }
    private func validOwner(_ value:Any?)->String? {
        guard let id=value as? String,UUID(uuidString:id) != nil else{return nil}
        return id
    }
    func receive(_ body:[String:Any]) {
        guard let type=body["type"] as? String else{return}
        if type=="signOut"{signOut();return}
        guard let id=validOwner(body["owner"]) else{return}
        if type=="resume" || type=="open" {
            let ids=Set((body["deviceIDs"] as? [String] ?? []).filter{UUID(uuidString:$0) != nil})
            Task{await openCalendar(owner:id,deviceIDs:ids,show:type=="open")}
        }else if type=="setup" || type=="pairError" {
            guard owner==id,let calendar,calendar.ownerID==id,let nonce=body["nonce"] as? String,pending==nonce else{return}
            pending=nil;calendar.busy=false
            if type=="pairError"{calendar.message=(body["message"] as? String ?? "Não foi possível ligar.").prefix(240).description;return}
            guard let config=body["config"] as? String else{calendar.message="Ligação inválida. Tenta novamente.";return}
            Task{
                await calendar.acceptSetup(config)
                if self.owner==id && self.calendar===calendar && calendar.connected {await calendar.authorizeCalendars()}
            }
        }
    }
    private func signOut(){
        calendar?.endSession();calendar=nil;owner=nil;pending=nil;presentingCalendar=false
    }
    private func openCalendar(owner id:String,deviceIDs:Set<String>,show:Bool) async {
        if owner != id {signOut();owner=id}
        if let calendar,calendar.busy {
            if show{presentingCalendar=true};return
        }
        let stored=CredentialStore.get(id)
        let valid=stored.map{deviceIDs.contains($0.basicAuth.username)} ?? false
        // Resume only previously paired active devices. Never create a new one
        // or request permissions merely because the user launched the app.
        guard show || valid else{return}
        if let existing=calendar,existing.connected,valid {
            if show {presentingCalendar=true;await existing.authorizeCalendars()};return
        }
        calendar?.endSession()
        let model=BridgeModel(ownerID:id);calendar=model
        if show{presentingCalendar=true}
        if valid,let stored {
            await model.connect(stored)
            if owner==id,calendar===model,show,model.connected{await model.authorizeCalendars()}
            return
        }
        if show {requestPair(id,model:model)}
    }
    private func requestPair(_ id:String,model:BridgeModel) {
        guard pending==nil,owner==id,calendar===model else{return}
        let nonce=UUID().uuidString;pending=nonce;model.busy=true;model.message="A ligar à Team Duck Technical…"
        // UUIDs are validated locally; use JSON serialization rather than
        // interpolating user-controlled code into the web page.
        let args=try? JSONSerialization.data(withJSONObject:[id,nonce])
        guard let args,let json=String(data:args,encoding:.utf8) else{pending=nil;model.busy=false;return}
        web.evaluateJavaScript("void window.TeamDuckNativeCalendar.pair.apply(null, \(json))"){[weak self] _,err in
            guard let self,let err,self.pending==nonce else{return}
            self.pending=nil;model.busy=false;model.message="Não foi possível comunicar com a aplicação. Tenta novamente. (\(err.localizedDescription))"
        }
        Task{[weak self] in
            try? await Task.sleep(nanoseconds:25_000_000_000)
            guard let self,self.pending==nonce else{return}
            self.pending=nil;model.busy=false;model.message="A ligação demorou demasiado. Tenta novamente."
        }
    }
}
@MainActor private final class NativeHandler:NSObject,WKScriptMessageHandler {
    weak var shell:TechnicalShell?
    init(shell:TechnicalShell){self.shell=shell}
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage){
        let origin=message.frameInfo.securityOrigin
        guard message.name=="teamDuckNativeCalendar",message.frameInfo.isMainFrame,
              origin.protocol=="https",origin.host==appHost,(origin.port==0 || origin.port==443),
              let body=message.body as? [String:Any] else{return}
        shell?.receive(body)
    }
}
extension TechnicalShell:WKNavigationDelegate,WKUIDelegate {
    private func internalURL(_ url:URL)->Bool{
        url.scheme=="https" && url.host==appHost && (url.port==nil || url.port==443) && url.user==nil && url.password==nil
    }
    private func external(_ url:URL){
        guard let scheme=url.scheme?.lowercased(),["https","http","mailto","tel","whatsapp","maps"].contains(scheme) else{return}
        NSWorkspace.shared.open(url)
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        guard let url=action.request.url else{decisionHandler(.cancel);return}
        if action.shouldPerformDownload{decisionHandler(.download);return}
        if action.targetFrame?.isMainFrame==false{decisionHandler(.allow);return}
        if action.targetFrame==nil{decisionHandler(.allow);return}
        if internalURL(url){decisionHandler(.allow)}
        else if url.scheme=="blob",url.absoluteString.hasPrefix("blob:https://"+appHost+"/"){decisionHandler(.allow)}
        else{decisionHandler(.cancel);if action.navigationType == .linkActivated{external(url)}}
    }
    func webView(_ webView:WKWebView,decidePolicyFor response:WKNavigationResponse,decisionHandler:@escaping(WKNavigationResponsePolicy)->Void){
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }
    func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView?{
        if let url=navigationAction.request.url{if internalURL(url){webView.load(navigationAction.request)}else{external(url)}}
        return nil
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){
        guard frame.isMainFrame,frame.securityOrigin.host==appHost,frame.securityOrigin.protocol=="https" else{completionHandler(nil);return}
        let panel=NSOpenPanel();panel.canChooseFiles=true;panel.canChooseDirectories=parameters.allowsDirectories;panel.allowsMultipleSelection=parameters.allowsMultipleSelection
        panel.begin{result in completionHandler(result == .OK ? panel.urls : nil)}
    }
    func webView(_ webView:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload){download.delegate=downloadDelegate}
    func webView(_ webView:WKWebView,navigationResponse:WKNavigationResponse,didBecome download:WKDownload){download.delegate=downloadDelegate}
    func webView(_ webView:WKWebView,didStartProvisionalNavigation navigation:WKNavigation!){signOut()}
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){
        if (error as NSError).code != NSURLErrorCancelled {loadError="Não foi possível abrir a Team Duck. Verifica a ligação à internet."}
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){loadError=nil}
}
@MainActor private final class SafeDownload:NSObject,WKDownloadDelegate{
    func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,suggestedFilename:String,completionHandler:@escaping(URL?)->Void){
        let panel=NSSavePanel();panel.nameFieldStringValue=(suggestedFilename as NSString).lastPathComponent
        panel.begin{result in completionHandler(result == .OK ? panel.url : nil)}
    }
    func download(_ download:WKDownload,didFailWithError error:Error,resumeData:Data?){}
}
struct TechnicalWebView:NSViewRepresentable{
    @ObservedObject var shell:TechnicalShell
    func makeNSView(context:Context)->WKWebView{shell.start();return shell.web}
    func updateNSView(_ nsView:WKWebView,context:Context){}
}
struct TechnicalRoot:View{
    @ObservedObject var shell:TechnicalShell
    private let syncTimer=Timer.publish(every:60,on:.main,in:.common).autoconnect()
    var body:some View{
        ZStack{
            TechnicalWebView(shell:shell)
            if let error=shell.loadError {
                VStack(spacing:16){Text(error).font(.headline);Button("Tentar novamente"){shell.reload()}.buttonStyle(.borderedProminent)}
                    .padding(32).background(.regularMaterial,in:RoundedRectangle(cornerRadius:16))
            }
        }.frame(minWidth:760,minHeight:590)
        .sheet(isPresented:$shell.presentingCalendar){
            if let model=shell.calendar{
                BridgeView(model:model,retry:{shell.requestOpen()},dismiss:{shell.closeCalendar()})
                    .frame(minWidth:760,idealWidth:900,minHeight:590,idealHeight:650)
                    .interactiveDismissDisabled(model.busy)
            }
        }
        .onReceive(syncTimer){_ in Task{await shell.tick()}}
    }
}
@main struct TeamDuckTechnical:App{
    @StateObject private var shell=TechnicalShell()
    var body: some Scene{
        Window("Team Duck Technical",id:"main"){
            TechnicalRoot(shell:shell)
        }.windowResizability(.contentMinSize)
        .commands{CommandMenu("Team Duck"){Button("Atualizar aplicação"){shell.reload()}.keyboardShortcut("r",modifiers:.command)}}
    }
}
