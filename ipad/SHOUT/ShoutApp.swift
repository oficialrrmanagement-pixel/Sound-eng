import AVFoundation
import Speech
import SwiftUI
import UniformTypeIdentifiers

struct Channel: Identifiable {
    let id: Int
    var name: String
    var input = 0
    var level: Float = 0
    let color: Color
}

struct Caption: Identifiable {
    let id = UUID()
    let channel: Int
    let name: String
    let text: String
    let date = Date()
}

struct Transcript: FileDocument {
    static var readableContentTypes: [UTType] { [.plainText] }
    var text = ""
    init(text: String) { self.text = text }
    init(configuration: ReadConfiguration) throws {
        text = String(decoding: configuration.file.regularFileContents ?? Data(), as: UTF8.self)
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: Data(text.utf8))
    }
}

final class Pipe {
    let channel: Int
    let input: Int
    let request = SFSpeechAudioBufferRecognitionRequest()
    var task: SFSpeechRecognitionTask?
    init(channel: Int, input: Int) {
        self.channel = channel
        self.input = input
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        request.contextualStrings = ["backing track", "line check", "DI", "jack", "XLR", "Speakon", "FOH", "Dante", "talkback", "backline"]
    }
}

@MainActor
final class Desk: ObservableObject {
    @Published var channels = [Color.green, .cyan, .orange, .purple, .pink, .yellow].enumerated().map {
        Channel(id: $0.offset, name: "Canal \($0.offset + 1)", color: $0.element)
    }
    @Published var history: [Caption] = []
    @Published var partial: [Int: String] = [:]
    @Published var route = "Liga uma mesa ou interface USB."
    @Published var available = 0
    @Published var status = ""
    @Published var running = false
    @Published var preparing = false
    @Published var keywords = "FOH, line check"
    @Published var language = "pt-PT"
    @Published var alert: String?
    private var alertID = UUID()
    private var alertedChannels = Set<Int>()
    private let engine = AVAudioEngine()
    private var pipes: [Pipe] = []
    private var recognizer: SFSpeechRecognizer?
    private var token = UUID()
    private var tapped = false

    func refresh() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.record, mode: .measurement)
            try session.setActive(true)
            if let usb = session.availableInputs?.first(where: { $0.portType == .usbAudio }) {
                try session.setPreferredInput(usb)
            }
            if session.maximumInputNumberOfChannels > 0 {
                try? session.setPreferredInputNumberOfChannels(session.maximumInputNumberOfChannels)
            }
            route = session.currentRoute.inputs.map(\.portName).joined(separator: ", ")
            available = session.inputNumberOfChannels
            for index in channels.indices where channels[index].input > available {
                channels[index].input = 0
            }
            if route.isEmpty { route = "Sem entrada disponível" }
        } catch { status = error.localizedDescription }
    }

    func start() async {
        guard !running && !preparing else { return }
        preparing = true
        defer { preparing = false }
        let speech = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
        let mic = await withCheckedContinuation { continuation in
            AVAudioApplication.requestRecordPermission { continuation.resume(returning: $0) }
        }
        guard speech == .authorized, mic else {
            status = "Autoriza o microfone e o reconhecimento de voz nas Definições."
            return
        }
        refresh()
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language)),
              recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
            status = "O reconhecimento local deste idioma está indisponível neste iPad."
            return
        }
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        let selected = channels.filter { $0.input > 0 }
        guard !selected.isEmpty, format.sampleRate > 0, format.channelCount > 0,
              selected.allSatisfy({ $0.input <= Int(format.channelCount) }),
              let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: format.sampleRate, channels: 1, interleaved: false) else {
            status = "Seleciona uma ou mais entradas válidas."
            return
        }
        self.recognizer = recognizer
        let run = UUID()
        token = run
        let tasks = selected.map { Pipe(channel: $0.id, input: $0.input - 1) }
        pipes = tasks
        running = true
        for pipe in tasks {
            let channel = pipe.channel
            pipe.task = recognizer.recognitionTask(with: pipe.request) { [weak self] result, error in
                let value = result?.bestTranscription.formattedString
                let final = result?.isFinal == true
                let failure = error?.localizedDescription
                DispatchQueue.main.async {
                    guard let self, self.token == run else { return }
                    if let value { self.receive(value, channel: channel, final: final) }
                    if let failure {
                        self.stop()
                        self.status = "Canal \(channel + 1) · \(failure)"
                    } else if final {
                        self.stop()
                        self.status = "Sessão do motor de voz concluída. Carrega em Iniciar para continuar."
                    }
                }
            }
        }
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
            guard let audio = buffer.floatChannelData, buffer.frameLength > 0 else { return }
            var levels: [Int: Float] = [:]
            for pipe in tasks {
                guard let chunk = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: buffer.frameLength),
                      let destination = chunk.floatChannelData?[0] else { continue }
                chunk.frameLength = buffer.frameLength
                let source = audio[pipe.input]
                let count = Int(buffer.frameLength)
                destination.update(from: source, count: count)
                let peak = UnsafeBufferPointer(start: source, count: count).reduce(Float.zero) { max($0, abs($1)) }
                levels[pipe.channel] = min(peak, 1)
                pipe.request.append(chunk)
            }
            let update = levels
            DispatchQueue.main.async {
                guard let self, self.token == run else { return }
                for (id, level) in update { self.channels[id].level = level }
            }
        }
        tapped = true
        do {
            try engine.start()
            status = "A transcrever no iPad"
        } catch {
            stop()
            status = error.localizedDescription
        }
    }

    func stop() {
        token = UUID()
        engine.stop()
        if tapped { engine.inputNode.removeTap(onBus: 0); tapped = false }
        for pipe in pipes {
            pipe.request.endAudio()
            pipe.task?.cancel()
        }
        pipes.removeAll()
        recognizer = nil
        for (channel, text) in partial.sorted(by: { $0.key < $1.key }) {
            if !text.isEmpty { history.append(Caption(channel: channel, name: channels[channel].name, text: text)) }
        }
        partial.removeAll()
        alertedChannels.removeAll()
        for i in channels.indices { channels[i].level = 0 }
        running = false
        status = "Captação parada"
    }

    private func receive(_ text: String, channel: Int, final: Bool) {
        partial[channel] = text
        let terms = keywords.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        if !alertedChannels.contains(channel), terms.contains(where: {
            guard !$0.isEmpty else { return false }
            let pattern = "\\b" + NSRegularExpression.escapedPattern(for: $0) + "\\b"
            return text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
        }) {
            alertedChannels.insert(channel)
            let id = UUID()
            alertID = id
            alert = channels[channel].name + " · " + text
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
                if self?.alertID == id { self?.alert = nil }
            }
        }
        if final, let value = partial.removeValue(forKey: channel), !value.isEmpty {
            history.append(Caption(channel: channel, name: channels[channel].name, text: value))
        }
    }
}

@main
struct ShoutApp: App {
    var body: some Scene { WindowGroup { ConsoleView().preferredColorScheme(.dark) } }
}

struct ConsoleView: View {
    @StateObject private var desk = Desk()
    @State private var exporting = false
    @State private var document = Transcript(text: "")

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                VStack(alignment: .leading) {
                    Text("TEAM DUCK").font(.caption.bold()).foregroundStyle(.green)
                    Text("SHOUT").font(.largeTitle.bold())
                }
                Spacer()
                Button("Identificar entradas") { desk.refresh() }.disabled(desk.running || desk.preparing)
                Button(desk.running ? "Parar" : "Iniciar") {
                    if desk.running { desk.stop() }
                    else { Task { await desk.start() } }
                }.buttonStyle(.borderedProminent).tint(.green).disabled(desk.preparing)
            }
            Text("\(desk.route) · \(desk.available) entradas disponíveis")
            Text(desk.status).font(.footnote).foregroundStyle(.secondary)
            if let alert = desk.alert {
                Text(alert).font(.title2.bold()).padding().frame(maxWidth: .infinity, alignment: .leading)
                    .background(.red, in: RoundedRectangle(cornerRadius: 10))
                    .accessibilityAddTraits(.isHeader)
            }
            HStack(alignment: .top, spacing: 18) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        ForEach($desk.channels) { $channel in
                            VStack(alignment: .leading, spacing: 5) {
                                TextField("Nome", text: $channel.name).textFieldStyle(.roundedBorder)
                                    .disabled(desk.running || desk.preparing)
                                Picker("Entrada", selection: $channel.input) {
                                    Text("Desligado").tag(0)
                                    ForEach(0..<desk.available, id: \.self) { Text("USB \($0 + 1)").tag($0 + 1) }
                                }.disabled(desk.running || desk.preparing)
                                ProgressView(value: channel.level).tint(channel.color)
                            }
                        }
                    }
                }.frame(width: 245)
                VStack(alignment: .leading) {
                    Text("Transcrição").font(.title2.bold())
                    Picker("Idioma da fala", selection: $desk.language) {
                        Text("Português").tag("pt-PT")
                        Text("Inglês").tag("en-GB")
                    }.pickerStyle(.segmented).disabled(desk.running || desk.preparing)
                    TextField("Palavras de alerta, separadas por vírgula", text: $desk.keywords)
                        .textFieldStyle(.roundedBorder)
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 10) {
                            ForEach(desk.history) { line in
                                Text(line.name + " · " + line.text).foregroundStyle(desk.channels[line.channel].color)
                            }
                            ForEach(desk.channels) { channel in
                                if let text = desk.partial[channel.id] {
                                    Text(channel.name + " · " + text).foregroundStyle(channel.color).opacity(0.75)
                                }
                            }
                        }.frame(maxWidth: .infinity, alignment: .leading)
                    }
                    HStack {
                        Button("Exportar texto") {
                            document = Transcript(text: desk.history.map {
                                "[\($0.date.formatted(date: .omitted, time: .standard))] \($0.name) · \($0.text)"
                            }.joined(separator: "\n"))
                            exporting = true
                        }.disabled(desk.history.isEmpty)
                        Button("Limpar histórico") { desk.history.removeAll() }.disabled(desk.running)
                    }
                }
            }
            Text("Developed by Rosas").font(.caption).foregroundStyle(.secondary)
        }.padding()
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.routeChangeNotification)) { event in
            let raw = event.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            guard raw == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue ||
                  raw == AVAudioSession.RouteChangeReason.newDeviceAvailable.rawValue else { return }
            if desk.running { desk.stop() }
            desk.refresh()
        }
        .fileExporter(isPresented: $exporting, document: document, contentType: .plainText, defaultFilename: "SHOUT") { result in
            if case let .failure(error) = result { desk.status = error.localizedDescription }
        }
    }
}
