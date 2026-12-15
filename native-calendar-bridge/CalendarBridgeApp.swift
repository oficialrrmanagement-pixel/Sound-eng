import SwiftUI
import EventKit
import Security
import AppKit
import Combine

struct NativeCalendar: Identifiable {
    let id: String
    let name: String
    let source: String
    let writable: Bool
}
enum CredentialStore {
    static let service = "pt.teamduck.technical.calendar-bridge"
    static let account = "device"
    static func query() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }
    static func get() -> Credentials? {
        var q = query(); q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let d = item as? Data,
              let value = try? JSONDecoder().decode(Credentials.self, from: d), value.valid() else { return nil }
        return value
    }
    static func save(_ value: Credentials) throws {
        let d = try JSONEncoder().encode(value)
        var q = query(); q[kSecValueData as String] = d
        let status = SecItemAdd(q as CFDictionary, nil)
        if status == errSecDuplicateItem {
            guard SecItemUpdate(query() as CFDictionary, [kSecValueData as String:d] as CFDictionary) == errSecSuccess else { throw BridgeError("Não foi possível guardar a ligação no Porta-chaves.") }
        } else if status != errSecSuccess { throw BridgeError("Não foi possível guardar a ligação no Porta-chaves.") }
    }
    static func remove() { SecItemDelete(query() as CFDictionary) }
}
struct SavedAssociation: Codable {
    var artistHref: String
    var nativeCalendarID: String
    var links: [String: EventLink] = [:]
    var autoSync: Bool? = nil
    var autoStart: Date? = nil
    var autoEnd: Date? = nil
}
@MainActor final class BridgeModel: ObservableObject {
    @Published var calendars = [NativeCalendar]()
    @Published var artists = [ArtistCalendar]()
    @Published var selectedArtist = ""
    @Published var selectedCalendar = ""
    @Published var rows = [Proposal]()
    @Published var message = "Liga a Team Duck e autoriza a leitura dos calendários."
    @Published var busy = false
    @Published var connected = false
    @Published var hasCalendarAccess = false
    @Published var calendarStatus = "Calendários por autorizar"
    @Published var sourceCount = 0
    @Published var startDate = Calendar.current.date(byAdding:.year,value:-2,to:Date()) ?? Date()
    @Published var endDate = Calendar.current.date(byAdding:.year,value:3,to:Date()) ?? Date()
    private var store = EKEventStore()
    private var readingCalendars = false
    private var client: CalendarClient?
    @Published private var associations = [SavedAssociation]()
    private var cachedLocal = [String:EKEvent]()
    private var currentPreviewKey = ""
    private let defaultsKey = "teamduck.calendar.bridge.associations.v1"
    init() {
        if let data = UserDefaults.standard.data(forKey:defaultsKey),
           let saved = try? JSONDecoder().decode([SavedAssociation].self,from:data) { associations = saved }
    }
    var selectedNative: NativeCalendar? { calendars.first { $0.id == selectedCalendar } }
    var pickedArtist: ArtistCalendar? { artists.first { $0.href == selectedArtist } }
    var newCount: Int { rows.filter { $0.action == .importNew }.count }
    var coincidentCount: Int { rows.filter { $0.action == .linkExisting }.count }
    var conflictCount: Int { rows.filter { [.conflict,.unavailable,.importDistinct].contains($0.action) }.count }
    var autoActive: Bool { associations.first{$0.artistHref==selectedArtist && $0.nativeCalendarID==selectedCalendar}?.autoSync == true }
    var canPreview: Bool { connected && hasCalendarAccess && !selectedArtist.isEmpty && !selectedCalendar.isEmpty && endDate > startDate && !busy }
    func begin() async {
        if let c = CredentialStore.get() { await connect(c) }
        await authorizeCalendars()
    }
    private func fullCalendarAccess() -> Bool {
        let status=EKEventStore.authorizationStatus(for:.event)
        if #available(macOS 14.0, *) { return status == .fullAccess }
        return status == .authorized
    }
    func openPrivacySettings() {
        if let url=URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars") {NSWorkspace.shared.open(url)}
    }
    func openNativeCalendar() {
        if let url=NSWorkspace.shared.urlForApplication(withBundleIdentifier:"com.apple.iCal"){NSWorkspace.shared.open(url)}
    }
    func openTeamDuck() {
        if let url=URL(string:"https://technical.teamduck.pt"){NSWorkspace.shared.open(url)}
    }
    private func listCalendarSources() -> [NativeCalendar] {
        // EventKit can briefly return an empty list after permission changes
        // or account sync. Include calendars exposed by each existing source.
        let sources=store.sources
        sourceCount=sources.count
        let all=store.calendars(for:.event)+sources.flatMap{Array($0.calendars(for:.event))}
        var unique=[String:NativeCalendar]()
        for cal in all {
            unique[cal.calendarIdentifier]=NativeCalendar(id:cal.calendarIdentifier,name:cal.title,source:cal.source.title,writable:cal.allowsContentModifications)
        }
        return unique.values.sorted {($0.source+" "+$0.name).localizedCaseInsensitiveCompare($1.source+" "+$1.name) == .orderedAscending}
    }
    func authorizeCalendars() async {
        guard !readingCalendars,!busy else{return}
        readingCalendars=true;defer{readingCalendars=false}
        calendarStatus="A verificar a autorização do Mac…"
        do {
            if !fullCalendarAccess() {
                let allowed: Bool
                if #available(macOS 14.0, *) {allowed=try await store.requestFullAccessToEvents()}
                else {allowed=try await withCheckedThrowingContinuation { (continuation:CheckedContinuation<Bool,Error>) in
                    store.requestAccess(to:.event){granted,error in if let error{continuation.resume(throwing:error)}else{continuation.resume(returning:granted)}}
                }}
                if !allowed || !fullCalendarAccess() {
                    hasCalendarAccess=false;calendars=[];sourceCount=0
                    calendarStatus="Sem acesso completo aos calendários."
                    message="Nas Definições do Sistema → Privacidade e segurança → Calendários, permite Acesso completo a Team Duck Calendar Bridge. Depois carrega em Atualizar calendários."
                    return
                }
                // A new store after the OS grants access avoids retaining the
                // pre-authorization view of accounts/calendars.
                store=EKEventStore()
            }
            hasCalendarAccess=true
            await refreshCalendarsAfterAccess()
        }catch {
            hasCalendarAccess=false;calendars=[];sourceCount=0
            calendarStatus="Não foi possível autorizar os calendários."
            message="Confirma o acesso completo nas Definições do Sistema e tenta atualizar novamente."
        }
    }
    private func refreshCalendarsAfterAccess() async {
        let previous=selectedCalendar
        calendarStatus="A procurar calendários neste Mac…"
        store.refreshSourcesIfNecessary()
        var found=listCalendarSources()
        // Shared or remote accounts can arrive a little after the first refresh.
        for delay in [UInt64(350_000_000),UInt64(900_000_000),UInt64(1_500_000_000)] where found.isEmpty {
            try? await Task.sleep(nanoseconds:delay)
            store.refreshSourcesIfNecessary()
            found=listCalendarSources()
        }
        if found.isEmpty {
            // No pending writes exist here. Reinitialize the local EventKit store,
            // not the calendars, to release stale source caches.
            store=EKEventStore()
            store.refreshSourcesIfNecessary()
            found=listCalendarSources()
        }
        calendars=found
        calendarStatus="\(calendars.count) calendários encontrados em \(sourceCount) contas/origens."
        if calendars.isEmpty {
            message="O Mac autorizou o acesso, mas devolveu zero calendários. Abre a app Calendário, confirma que as contas e partilhas aparecem e carrega em Atualizar calendários."
        } else {
            if calendars.contains(where:{$0.id==previous}) {selectedCalendar=previous}
            else {restoreSelection()}
            message=connected ? "Escolhe o artista e o calendário original." : "Calendários encontrados. Liga a Team Duck para associar os teus artistas."
        }
    }
    func reloadCalendars() async {
        guard !readingCalendars,!busy else{return}
        if !fullCalendarAccess() {
            hasCalendarAccess=false;calendars=[];sourceCount=0
            await authorizeCalendars();return
        }
        readingCalendars=true;defer{readingCalendars=false}
        hasCalendarAccess=true
        await refreshCalendarsAfterAccess()
    }
    func onMacActivated() async {
        guard !readingCalendars,!busy else{return}
        if fullCalendarAccess() {
            if !hasCalendarAccess || calendars.isEmpty {await reloadCalendars()}
        }else if hasCalendarAccess {
            hasCalendarAccess=false;calendars=[];sourceCount=0;rows=[]
            calendarStatus="Autorização dos calendários alterada. Atualiza a lista."
        }
    }
    func connect(_ c: Credentials) async {
        guard c.valid() else { message = "Ligação Team Duck inválida."; return }
        busy = true; defer { busy = false }
        do {
            let next = CalendarClient(c), list = try await next.artists()
            try CredentialStore.save(c)
            client = next; artists = list; connected = true
            let allowed = Set(list.map(\.href)); associations=associations.filter{allowed.contains($0.artistHref)};persist()
            if !artists.contains(where:{$0.href == selectedArtist}) { selectedArtist = artists.first?.href ?? "" }
            restoreSelection(); message = "Ligação segura ativa. Escolhe um calendário por artista."
            if fullCalendarAccess() && calendars.isEmpty {hasCalendarAccess=true;await refreshCalendarsAfterAccess()}
        } catch { message = error.localizedDescription }
    }
    func acceptSetup(_ input: String) async {
        if busy { message = "Aguarda e tenta novamente."; return }
        var link = input.trimmingCharacters(in:.whitespacesAndNewlines)
        if let url = URL(string:link), url.scheme == "teamduckcalendar" {
            link = URLComponents(url:url,resolvingAgainstBaseURL:false)?.queryItems?.first(where:{$0.name == "config"})?.value ?? ""
        }
        guard let url = URL(string:link), url.scheme == "https", url.host == teamDuckHost, url.path == setupPath,
              url.user == nil, url.password == nil, (url.port == nil || url.port == 443),
              let q = URLComponents(url:url,resolvingAgainstBaseURL:false)?.queryItems,
              q.first(where:{$0.name=="format"})?.value == "bridge",
              q.first(where:{$0.name=="profile"})?.value?.range(of:"^[0-9a-f]{64}$",options:.regularExpression) != nil else {
            message = "Abre uma ligação de associação Team Duck válida."; return
        }
        busy = true
        do {
            let (data,response) = try await URLSession(configuration:.ephemeral).data(from:url)
            busy = false
            guard let http = response as? HTTPURLResponse, http.statusCode == 200, http.url?.host == teamDuckHost else { throw BridgeError("Ligação expirada. Cria uma nova associação na Team Duck.") }
            let c = try JSONDecoder().decode(Credentials.self,from:data)
            if let previous = CredentialStore.get(), previous.basicAuth.username != c.basicAuth.username {
                // Stored mappings are user-specific. Keep old data untouched, but
                // do not reuse matches from a different device/account.
                message = "A ligar novo dispositivo. As associações anteriores serão revistas."
            }
            await connect(c)
        } catch { busy = false; message = error.localizedDescription }
    }
    func connectManual(username:String,password:String) async {
        let c=Credentials(baseRoot:teamDuckBase.absoluteString,basicAuth:.init(username:username.trimmingCharacters(in:.whitespacesAndNewlines),password:password.trimmingCharacters(in:.whitespacesAndNewlines)))
        guard c.valid() else { message = "Confirma os dados da associação CalDAV."; return }
        await connect(c)
    }
    func disconnect() {
        CredentialStore.remove();client=nil;artists=[];rows=[];selectedArtist="";selectedCalendar="";cachedLocal=[:];connected=false
        associations=[];persist();message="Ligação removida deste Mac. Revoga o dispositivo na Team Duck se já não o utilizares."
    }
    func restoreSelection() {
        rows=[];currentPreviewKey=""
        if let found=associations.first(where:{$0.artistHref==selectedArtist}),calendars.contains(where:{$0.id==found.nativeCalendarID}) { selectedCalendar=found.nativeCalendarID }
        else { selectedCalendar="" }
    }
    func selectionChanged() { rows=[];currentPreviewKey="" }
    func forgetAssociation() {
        associations.removeAll{$0.artistHref==selectedArtist};persist();selectedCalendar="";selectionChanged()
        message="Associação esquecida neste Mac. Nenhum trabalho ou evento foi apagado."
    }
    private func persist() { if let d=try? JSONEncoder().encode(associations) {UserDefaults.standard.set(d,forKey:defaultsKey)} }
    private func associationIndex(_ a: ArtistCalendar,_ c: NativeCalendar) throws -> Int {
        if let index=associations.firstIndex(where:{$0.artistHref==a.href && $0.nativeCalendarID==c.id}) {return index}
        if associations.contains(where:{$0.nativeCalendarID==c.id && $0.artistHref != a.href}) {throw BridgeError("Este calendário original já está associado a outro artista.")}
        if associations.contains(where:{$0.artistHref==a.href && $0.nativeCalendarID != c.id}) {throw BridgeError("Este artista já tem um calendário original associado. Revê a associação antes de escolher outro.")}
        associations.append(SavedAssociation(artistHref:a.href,nativeCalendarID:c.id));persist()
        return associations.count-1
    }
    private func key(_ event:EKEvent) -> String {
        let external=event.calendarItemExternalIdentifier ?? ""
        let recurring=event.hasRecurrenceRules || event.isDetached
        let raw=external.isEmpty ? event.calendarItemIdentifier : external
        // Recurring instances have an occurrence key; single events keep their
        // key when the date changes. Internal event values are not sent as IDs.
        return digest(raw+(recurring ? "|"+String(Int((event.occurrenceDate ?? event.startDate ?? Date()).timeIntervalSince1970)) : ""))
    }
    private func nativeSchedule(_ event:EKEvent) -> Schedule {
        Schedule(start:event.startDate,end:event.endDate,location:event.location ?? "",allDay:event.isAllDay)
    }
    private func scan(_ c: NativeCalendar, from:Date?=nil, to:Date?=nil) throws -> [LocalItem] {
        guard let calendar=store.calendar(withIdentifier:c.id) else { throw BridgeError("O calendário original não está disponível.") }
        let start=from ?? startDate, end=to ?? endDate
        guard end > start else {throw BridgeError("Intervalo inválido.")}
        var cursor=start, unique=[String:LocalItem](), cache=[String:EKEvent]()
        while cursor<end {
            let next=min(Calendar.current.date(byAdding:.year,value:1,to:cursor) ?? end,end)
            if next<=cursor {break}
            let predicate=store.predicateForEvents(withStart:cursor,end:next,calendars:[calendar])
            for event in store.events(matching:predicate) {
                guard let id=event.eventIdentifier, let eventStart=event.startDate, let eventEnd=event.endDate,eventEnd>eventStart else {continue}
                let k=key(event), s=nativeSchedule(event)
                unique[k]=LocalItem(key:k,eventID:id,title:event.title ?? "Data",schedule:s,recurring:event.hasRecurrenceRules || event.isDetached,attendees:event.hasAttendees)
                cache[k]=event
            }
            cursor=next
        }
        cachedLocal=cache
        return unique.values.sorted{$0.schedule.start<$1.schedule.start}
    }
    private func snapshot(_ a:ArtistCalendar,_ c:NativeCalendar,_ client:CalendarClient) async throws -> ([LocalItem],[RemoteEvent],Int) {
        let local=try scan(c), remote=try await client.events(in:a,start:startDate,end:endDate)
        let i=try associationIndex(a,c)
        return(local,remote,i)
    }
    func preview() async {
        guard let a=pickedArtist,let c=selectedNative,let client,canPreview else {return}
        busy=true;defer{busy=false}
        do {
            let (local,remote,i)=try await snapshot(a,c,client)
            guard a.href==selectedArtist,c.id==selectedCalendar else {return}
            rows=planSync(local:local,remote:remote,links:associations[i].links)
            currentPreviewKey=a.href+"|"+c.id
            message="\(local.count) datas originais · \(remote.count) trabalhos na Team Duck. Nada foi alterado."
        }catch{message=error.localizedDescription}
    }
    private func record(_ item:LocalItem,_ remote:RemoteEvent,index:Int) {
        associations[index].links[item.key]=EventLink(href:remote.href,localFingerprint:item.schedule.fingerprint,remoteFingerprint:remote.schedule.fingerprint)
        persist()
    }
    private func checkedContext() throws -> (ArtistCalendar,NativeCalendar,CalendarClient) {
        guard let a=pickedArtist,let c=selectedNative,let client,currentPreviewKey==a.href+"|"+c.id else {throw BridgeError("Atualiza a pré-visualização antes de agir.")}
        return(a,c,client)
    }
    func linkCoincident() async {
        guard !busy else{return};busy=true;defer{busy=false}
        do {
            let (a,c,client)=try checkedContext(),(local,remote,i)=try await snapshot(a,c,client)
            let current=planSync(local:local,remote:remote,links:associations[i].links)
            var count=0
            for row in current where row.action == .linkExisting { if let l=row.local,let r=row.remote {record(l,r,index:i);count+=1} }
            rows=planSync(local:local,remote:remote,links:associations[i].links)
            message="\(count) datas associadas sem alterar ou duplicar qualquer evento."
        }catch{message=error.localizedDescription}
    }
    func importNew() async {
        guard !busy else{return};busy=true;defer{busy=false}
        do {
            let (a,c,client)=try checkedContext()
            let (local,initial,i)=try await snapshot(a,c,client)
            let wanted=Set(rows.filter{$0.action == .importNew}.compactMap{$0.local?.key})
            var working=initial
            var count=0, failed=0
            for key in wanted.sorted() {
                let current=planSync(local:local,remote:working,links:associations[i].links)
                guard let row=current.first(where:{$0.local?.key==key && $0.action == .importNew}),let l=row.local else {failed+=1;continue}
                do{
                    let href=try await client.write(l,artist:a,existing:nil)
                    working=try await client.events(in:a,start:startDate,end:endDate)
                    if let r=working.first(where:{$0.href==href}){record(l,r,index:i);count+=1}
                    else {failed+=1}
                }catch{failed+=1}
            }
            let (latest,remote,_)=try await snapshot(a,c,client)
            rows=planSync(local:latest,remote:remote,links:associations[i].links)
            message="\(count) datas importadas. \(failed) por rever. O calendário original não foi alterado."
        }catch{message=error.localizedDescription}
    }
    func setAuto(_ enable:Bool) {
        guard let a=pickedArtist,let c=selectedNative,let i=associations.firstIndex(where:{$0.artistHref==a.href && $0.nativeCalendarID==c.id}) else {message="Compara primeiro as agendas.";return}
        if enable && (currentPreviewKey != a.href+"|"+c.id || newCount>0 || coincidentCount>0) {message="Conclui a primeira importação e associa as datas coincidentes antes de ativar a atualização automática.";return}
        associations[i].autoSync=enable
        if enable {associations[i].autoStart=startDate;associations[i].autoEnd=endDate}
        persist()
        message=enable ? "Atualização automática para a Team Duck ativa enquanto este conector estiver aberto. Escritas na agenda original exigem sempre confirmação." : "Atualização automática desativada neste artista."
    }
    // Incoming updates from selected calendars are safe after explicit opt-in.
    // No outgoing changes, deletions or ambiguous imports are automated.
    func backgroundSync() async {
        guard !busy,hasCalendarAccess,let client,associations.contains(where:{$0.autoSync==true}) else{return}
        busy=true;defer{busy=false}
        let targets=associations.filter{$0.autoSync==true}
        var completed=0, review=0, errors=0
        for binding in targets {
            guard let a=artists.first(where:{$0.href==binding.artistHref}),let c=calendars.first(where:{$0.id==binding.nativeCalendarID}),
                  let i=associations.firstIndex(where:{$0.artistHref==binding.artistHref && $0.nativeCalendarID==binding.nativeCalendarID}) else{errors+=1;continue}
            let lower=binding.autoStart ?? startDate,upper=max(binding.autoEnd ?? endDate,Calendar.current.date(byAdding:.year,value:3,to:Date()) ?? endDate)
            do {
                let local=try scan(c,from:lower,to:upper)
                var remote=try await client.events(in:a,start:lower,end:upper)
                for key in local.map(\.key) {
                    let proposals=planSync(local:local,remote:remote,links:associations[i].links)
                    guard let row=proposals.first(where:{$0.local?.key==key}),let l=row.local else{continue}
                    if row.action == .linkExisting,let r=row.remote {record(l,r,index:i);continue}
                    if row.action == .importNew || row.action == .updateTeamDuck {
                        // Only the original → Team Duck direction. Each write
                        // uses a fresh plan, stable UID and ETag precondition.
                        do{
                            let href=try await client.write(l,artist:a,existing:row.action == .updateTeamDuck ? row.remote : nil)
                            remote=try await client.events(in:a,start:lower,end:upper)
                            if let r=remote.first(where:{$0.href==href}){record(l,r,index:i);completed+=1}else{errors+=1}
                        }catch{errors+=1}
                    }
                }
                let pending=planSync(local:local,remote:remote,links:associations[i].links)
                review+=pending.filter{[.conflict,.unavailable,.importDistinct,.updateOriginal,.addOriginal].contains($0.action)}.count
                if selectedArtist==a.href && selectedCalendar==c.id {
                    let localView=try scan(c),remoteView=try await client.events(in:a,start:startDate,end:endDate)
                    rows=planSync(local:localView,remote:remoteView,links:associations[i].links);currentPreviewKey=a.href+"|"+c.id
                }
            }catch{errors+=1}
        }
        message="Sincronização para a Team Duck: \(completed) alterações · \(review) por rever · \(errors) erros. Nenhuma escrita automática na agenda original."
    }
    func linkCandidate(_ row:Proposal, candidate:RemoteEvent) async {
        guard !busy else{return};busy=true;defer{busy=false}
        do{
            let(a,c,client)=try checkedContext(),(local,remote,i)=try await snapshot(a,c,client)
            guard let l=row.local,let fresh=local.first(where:{$0.key==l.key}),fresh.schedule.fingerprint==l.schedule.fingerprint,
                  let r=remote.first(where:{$0.href==candidate.href}),r.etag==candidate.etag,
                  !associations[i].links.values.contains(where:{$0.href==r.href}) else {throw BridgeError("A correspondência mudou entretanto. Atualiza antes de associar.")}
            guard r.schedule.sameDay(fresh.schedule) else{throw BridgeError("Datas em dias diferentes: revê a associação manualmente.")}
            let href=try await client.write(fresh,artist:a,existing:r)
            let current=try await client.events(in:a,start:startDate,end:endDate)
            guard let updated=current.first(where:{$0.href==href}) else {throw BridgeError("O trabalho foi alterado mas a confirmação da ligação ficou pendente. Atualiza a comparação.")}
            record(fresh,updated,index:i)
            rows=planSync(local:local,remote:current,links:associations[i].links)
            message="Data associada e alinhada na Team Duck. O calendário original não foi alterado."
        }catch{message=error.localizedDescription}
    }
    func apply(_ row:Proposal, useOriginal:Bool?=nil) async {
        guard !busy else{return};busy=true;defer{busy=false}
        do {
            let(a,c,client)=try checkedContext(),(local,remote,i)=try await snapshot(a,c,client)
            let current=planSync(local:local,remote:remote,links:associations[i].links)
            guard let p=current.first(where:{$0.id==row.id}),p.local?.schedule.fingerprint==row.local?.schedule.fingerprint,p.remote?.etag==row.remote?.etag else {throw BridgeError("As datas mudaram entretanto. Atualiza antes de confirmar.")}
            if p.action == .linkExisting,let l=p.local,let r=p.remote{record(l,r,index:i)}
            else if [.importNew,.importDistinct,.updateTeamDuck].contains(p.action) || (p.action == .conflict && useOriginal==true) {
                guard let l=p.local else {throw BridgeError("Seleciona primeiro a data original.")}
                let target=p.action == .updateTeamDuck || p.action == .conflict ? p.remote : nil
                let href=try await client.write(l,artist:a,existing:target)
                if let r=try await client.events(in:a,start:startDate,end:endDate).first(where:{$0.href==href}){record(l,r,index:i)}
            } else if [.addOriginal,.updateOriginal].contains(p.action) || (p.action == .conflict && useOriginal==false) {
                guard let r=p.remote,let cal=store.calendar(withIdentifier:c.id),cal.allowsContentModifications else {throw BridgeError("O calendário partilhado é apenas de leitura.")}
                let event:EKEvent
                if let l=p.local {
                    guard !l.recurring else {throw BridgeError("Evento recorrente: altera esta ocorrência diretamente na agenda original.")}
                    guard let native=cachedLocal[l.key],nativeSchedule(native).fingerprint==l.schedule.fingerprint else {throw BridgeError("A data original mudou. Atualiza a pré-visualização.")}
                    event=native
                } else {
                    if local.contains(where:{$0.schedule.sameDay(r.schedule)}){throw BridgeError("Existe uma data neste dia. Rever antes de adicionar.")}
                    event=EKEvent(eventStore:store);event.calendar=cal;event.title=r.title
                }
                // Only dates/location are updated. Preserve the existing title,
                // notes, attachments, attendees and calendar. Never delete.
                event.isAllDay=r.schedule.allDay;event.startDate=r.schedule.start;event.endDate=r.schedule.end;event.location=r.schedule.location
                try store.save(event,span:.thisEvent,commit:true)
                if let id=event.eventIdentifier {
                    let k=key(event),l=LocalItem(key:k,eventID:id,title:event.title ?? "",schedule:nativeSchedule(event),recurring:false,attendees:event.hasAttendees)
                    if let old=p.local?.key,old != k {associations[i].links.removeValue(forKey:old)}
                    record(l,r,index:i)
                }
            } else {throw BridgeError("Esta data exige revisão manual; nada foi alterado.")}
            let(latest,updated,_)=try await snapshot(a,c,client)
            rows=planSync(local:latest,remote:updated,links:associations[i].links);message="Alteração concluída. Nenhuma data foi eliminada."
        }catch{message=error.localizedDescription}
    }
}
@main struct TeamDuckCalendarBridge: App {
    @StateObject private var model=BridgeModel()
    var body: some Scene {
        WindowGroup("Team Duck Technical · Calendários existentes") {
            BridgeView(model:model)
                .frame(minWidth:760,minHeight:590)
                .task {await model.begin()}
                .onOpenURL {url in Task{await model.acceptSetup(url.absoluteString)}}
        }
        .windowResizability(.contentMinSize)
    }
}
struct BridgeView: View {
    @ObservedObject var model:BridgeModel
    @State private var setup=""
    @State private var username=""
    @State private var password=""
    @State private var manual=false
    @State private var pending:Proposal?
    @State private var direction:Bool?
    @State private var pendingCandidate:RemoteEvent?
    @State private var confirmImport=false
    @State private var confirmForget=false
    @State private var confirmAuto=false
    private let syncTimer=Timer.publish(every:60,on:.main,in:.common).autoconnect()
    @State private var showConfirmation=false
    @State private var showOptions=false
    var body:some View {
        VStack(alignment:.leading,spacing:14) {
            HStack {
                VStack(alignment:.leading,spacing:4){
                    Text("Team Duck Technical").font(.title2.bold()).foregroundStyle(Color(red:0.03,green:0.42,blue:0.22))
                    Text("Associar calendários existentes").font(.headline)
                }
                Spacer()
                if model.connected { Button("Desligar deste Mac"){model.disconnect()}.disabled(model.busy) }
                if model.busy {ProgressView().controlSize(.small)}
            }
            if !model.connected {
                VStack(alignment:.leading,spacing:8) {
                    Text("1. Abre a Team Duck e escolhe Ligar agenda → Usar os meus calendários.").font(.callout)
                    HStack {Button("Abrir Team Duck"){model.openTeamDuck()}.buttonStyle(.borderedProminent);Button("Colar ligação e ligar"){if let link=NSPasteboard.general.string(forType:.string),!link.isEmpty{Task{await model.acceptSetup(link)}}else{model.message="Copia primeiro a ligação que aparece na Team Duck."}}.disabled(model.busy)}
                    DisclosureGroup("Mais opções",isExpanded:$manual){
                        HStack {TextField("Ligação de configuração Team Duck",text:$setup).textFieldStyle(.roundedBorder);Button("Ligar"){let input=setup;setup="";Task{await model.acceptSetup(input)}}.disabled(setup.isEmpty || model.busy)}
                        TextField("Utilizador do dispositivo",text:$username).textFieldStyle(.roundedBorder)
                        SecureField("Palavra-passe do calendário",text:$password).textFieldStyle(.roundedBorder)
                        Button("Associar"){let u=username,p=password;password="";Task{await model.connectManual(username:u,password:p)}}.disabled(username.isEmpty || password.isEmpty || model.busy)
                    }
                }
                Divider()
            }
            VStack(alignment:.leading,spacing:7) {
                HStack {
                    Image(systemName:model.hasCalendarAccess && !model.calendars.isEmpty ? "checkmark.circle.fill" : "calendar.badge.exclamationmark")
                        .foregroundStyle(model.hasCalendarAccess && !model.calendars.isEmpty ? Color.green : Color.orange)
                    Text(model.calendarStatus).font(.callout.bold())
                    Spacer()
                    Button(model.hasCalendarAccess ? "Atualizar calendários" : "Autorizar calendários"){Task{await model.reloadCalendars()}}.disabled(model.busy)
                }
                if !model.hasCalendarAccess || model.calendars.isEmpty {
                    HStack {
                        Button("Abrir Definições de Privacidade"){model.openPrivacySettings()}
                        Button("Abrir Calendário"){model.openNativeCalendar()}
                    }
                    Text("O Mac precisa de Acesso completo aos calendários. A Team Duck só consulta e sincroniza o calendário que escolheres.").font(.caption).foregroundStyle(.secondary)
                }
            }.padding(12).background(RoundedRectangle(cornerRadius:10).fill(Color.gray.opacity(0.08)))
            HStack(alignment:.top,spacing:16) {
                VStack(alignment:.leading){
                    Text("Artista na Team Duck").font(.caption)
                    Picker("",selection:$model.selectedArtist){Text("Selecionar").tag("");ForEach(model.artists){a in Text(a.name).tag(a.href)}}.labelsHidden()
                    .onChange(of:model.selectedArtist){_ in model.restoreSelection()}
                }
                VStack(alignment:.leading){
                    Text("Calendário original no Mac").font(.caption)
                    Picker("",selection:$model.selectedCalendar){Text("Selecionar").tag("");ForEach(model.calendars){c in Text(c.name+" · "+c.source+(c.writable ? "" : " (só leitura)")).tag(c.id)}}.labelsHidden()
                    .onChange(of:model.selectedCalendar){_ in model.selectionChanged()}
                }
            }.disabled(model.busy)
            HStack {
                Spacer()
                Button("Comparar datas"){Task{await model.preview()}}.buttonStyle(.borderedProminent).disabled(!model.canPreview)
            }
            DisclosureGroup("Intervalo e opções",isExpanded:$showOptions){
                HStack {
                    DatePicker("De",selection:$model.startDate,displayedComponents:.date).onChange(of:model.startDate){_ in model.selectionChanged()}
                    DatePicker("Até",selection:$model.endDate,displayedComponents:.date).onChange(of:model.endDate){_ in model.selectionChanged()}
                    Spacer()
                    Button("Desassociar"){confirmForget=true}.disabled(model.selectedArtist.isEmpty || model.busy)
                }
            }.disabled(model.busy)
            HStack {
                Button(model.autoActive ? "Pausar atualização automática" : "Ativar atualização automática"){if model.autoActive{model.setAuto(false)}else{confirmAuto=true}}.disabled(!model.canPreview)
                Text("Entrada automática na Team Duck; alterações na agenda original sempre por confirmação.").font(.caption).foregroundStyle(.secondary)
            }
            Text("As agendas e partilhas originais ficam intactas. Confirma todas as escritas na agenda original; eventos removidos ou em conflito são mantidos para revisão.").font(.caption).foregroundStyle(.secondary)
            HStack {
                Text("\(model.newCount) novas · \(model.coincidentCount) coincidentes · \(model.conflictCount) por rever").font(.callout.bold())
                Spacer()
                Button("Associar coincidentes"){Task{await model.linkCoincident()}}.disabled(model.coincidentCount==0 || model.busy)
                Button("Importar novas"){confirmImport=true}.buttonStyle(.borderedProminent).disabled(model.newCount==0 || model.busy)
            }
            if model.rows.isEmpty {
                Spacer()
                Text("Compara as agendas antes de importar ou alterar datas.").foregroundStyle(.secondary).frame(maxWidth:.infinity)
                Spacer()
            } else {
                List(model.rows){row in rowView(row)}
                    .listStyle(.inset)
            }
            Text(model.message).font(.callout).foregroundStyle(.secondary).frame(maxWidth:.infinity,alignment:.leading)
        }.padding(20)
        .onReceive(syncTimer){_ in Task{await model.backgroundSync()}}
        .onReceive(NotificationCenter.default.publisher(for:NSApplication.didBecomeActiveNotification)){_ in Task{await model.onMacActivated()}}
        .alert("Ativar atualização automática?",isPresented:$confirmAuto){
            Button("Cancelar",role:.cancel){}
            Button("Ativar"){model.setAuto(true)}
        } message:{Text("Enquanto o conector estiver aberto, datas novas e alterações no calendário original serão enviadas para a Team Duck, exceto conflitos. Não será escrita nem eliminada nenhuma data no calendário original sem confirmação.")}
        .alert("Esquecer associação?",isPresented:$confirmForget) {
            Button("Cancelar",role:.cancel){}
            Button("Desassociar"){model.forgetAssociation()}
        } message:{Text("Só elimina a correspondência neste Mac. Não apaga nem move datas de qualquer calendário.")}
        .alert("Importar datas novas?",isPresented:$confirmImport) {
            Button("Cancelar",role:.cancel){}
            Button("Importar \(model.newCount) datas"){Task{await model.importNew()}}
        } message:{Text("Serão criados apenas trabalhos em falta na Team Duck. Não serão modificadas nem eliminadas datas no calendário original.")}
        .alert("Confirmar alteração",isPresented:$showConfirmation){
            Button("Cancelar",role:.cancel){pending=nil;direction=nil;pendingCandidate=nil}
            Button("Confirmar"){if let row=pending{let use=direction,candidate=pendingCandidate;pending=nil;direction=nil;pendingCandidate=nil;Task{if let candidate{await model.linkCandidate(row,candidate:candidate)}else{await model.apply(row,useOriginal:use)}}}}
        } message: {
            if let row=pending {
                Text((pendingCandidate != nil ? "Associar ao trabalho escolhido e atualizar as horas na Team Duck com a data original." : row.message)+"\n\n"+(row.action == .updateOriginal || row.action == .addOriginal || direction == false ? "A alteração será feita diretamente no calendário original. Se for partilhado, os outros participantes poderão vê-la; um convite poderá ser atualizado." : "Apenas a Team Duck será alterada. O calendário original permanece intacto."))
            }
        }
    }
    private func prompt(_ row:Proposal,direction useOriginal:Bool?=nil){pending=row;direction=useOriginal;pendingCandidate=nil;showConfirmation=true}
    @ViewBuilder private func rowView(_ row:Proposal)->some View {
        HStack(alignment:.center,spacing:10){
            VStack(alignment:.leading,spacing:4){
                Text(row.local?.title ?? row.remote?.title ?? "Data").font(.headline)
                if let l=row.local {Text("Original: "+l.schedule.start.formatted(date:.abbreviated,time:.shortened)+" · "+l.schedule.location).font(.caption)}
                if let r=row.remote {Text("Team Duck: "+r.schedule.start.formatted(date:.abbreviated,time:.shortened)+" · "+r.schedule.location).font(.caption)}
                Text(row.message).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            if !row.candidates.isEmpty {
                Menu("Associar existente"){
                    ForEach(row.candidates){r in
                        Button(r.schedule.start.formatted(date:.abbreviated,time:.shortened)+" · "+r.schedule.location){
                            pending=row;direction=true;pendingCandidate=r;showConfirmation=true
                        }
                    }
                }
            }
            if row.action == .linkExisting { Button("Associar"){Task{await model.apply(row)}} }
            else if row.action == .importNew {Button("Importar"){prompt(row)}}
            else if row.action == .importDistinct {Button("Data distinta"){prompt(row)}}
            else if row.action == .updateTeamDuck {Button("Atualizar Team Duck"){prompt(row)}}
            else if row.action == .addOriginal || row.action == .updateOriginal {
                Button("Confirmar na agenda"){prompt(row)}.disabled(model.selectedNative?.writable != true || row.local?.recurring == true)
            } else if row.action == .conflict,row.local != nil,row.remote != nil {
                Button("Usar original"){prompt(row,direction:true)}
                Button("Usar Team Duck"){prompt(row,direction:false)}.disabled(model.selectedNative?.writable != true || row.local?.recurring == true)
            } else if row.action == .linked {Image(systemName:"checkmark.circle.fill").foregroundStyle(.green)}
        }.padding(.vertical,4).disabled(model.busy)
    }
}
