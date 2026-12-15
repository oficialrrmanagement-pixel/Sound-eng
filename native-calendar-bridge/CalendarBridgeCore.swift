import Foundation
import CryptoKit

let teamDuckHost = "fnuchugrbwvmmtfbpboa.supabase.co"
let teamDuckBase = URL(string: "https://\(teamDuckHost)/functions/v1/technical-device-caldav/")!
let setupPath = "/functions/v1/technical-device-link"

struct BridgeError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}
func digest(_ value: String) -> String {
    SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
}
func makeUTCFormatter() -> DateFormatter {
    let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX")
    f.calendar = Calendar(identifier: .gregorian)
    f.timeZone = TimeZone(secondsFromGMT: 0); f.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
    return f
}
func makeDayFormatter() -> DateFormatter {
    let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX")
    f.calendar = Calendar(identifier: .gregorian)
    f.timeZone = TimeZone(identifier: "Europe/Lisbon"); f.dateFormat = "yyyyMMdd"
    return f
}
struct Schedule: Codable, Equatable {
    var start: Date
    var end: Date
    var location: String
    var allDay: Bool
    var fingerprint: String {
        digest("\(Int(start.timeIntervalSince1970))|\(Int(end.timeIntervalSince1970))|\(location.trimmingCharacters(in: .whitespacesAndNewlines))|\(allDay)")
    }
    func timeMatches(_ other: Schedule) -> Bool {
        allDay == other.allDay && abs(start.timeIntervalSince(other.start)) < 60 && abs(end.timeIntervalSince(other.end)) < 60
    }
    func sameDay(_ other: Schedule) -> Bool {
        makeDayFormatter().string(from: start) == makeDayFormatter().string(from: other.start)
    }
}
struct ArtistCalendar: Codable, Identifiable, Hashable {
    let href: String
    let name: String
    var id: String { href }
}
struct RemoteEvent: Codable, Identifiable {
    let href: String
    let etag: String
    let uid: String
    let title: String
    let schedule: Schedule
    var id: String { href }
}
struct LocalItem: Identifiable {
    let key: String
    let eventID: String
    let title: String
    let schedule: Schedule
    let recurring: Bool
    let attendees: Bool
    var id: String { key }
    var uid: String { "td-native-\(key)@technical.teamduck.pt" }
}
struct EventLink: Codable {
    let href: String
    let localFingerprint: String
    let remoteFingerprint: String
}
enum ProposedAction: String, Equatable {
    case linked, linkExisting, importNew, importDistinct, updateTeamDuck, updateOriginal, addOriginal, conflict, unavailable
}
struct Proposal: Identifiable {
    let action: ProposedAction
    let local: LocalItem?
    let remote: RemoteEvent?
    let message: String
    var candidates: [RemoteEvent] = []
    var id: String { (local?.key ?? remote?.href ?? message) + "|" + action.rawValue }
    var schedule: Schedule? { local?.schedule ?? remote?.schedule }
}
// Conservative reconciliation. Never removes either side. A same-day ambiguity
// is sent to review; only an unused, exact-time event can be linked automatically.
func planSync(local: [LocalItem], remote: [RemoteEvent], links: [String: EventLink]) -> [Proposal] {
    var rows = [Proposal](), used = Set<String>()
    let byHref = Dictionary(remote.map { ($0.href, $0) }, uniquingKeysWith: { first, _ in first })
    let sorted = local.sorted { $0.schedule.start < $1.schedule.start }
    // Reserve already-linked rows before matching unlinked local events.
    for l in sorted {
        if let link = links[l.key], byHref[link.href] != nil { used.insert(link.href) }
    }
    for l in sorted {
        if let link = links[l.key] {
            guard let r = byHref[link.href] else {
                rows.append(Proposal(action: .unavailable, local: l, remote: nil, message: "Data ligada indisponível na Team Duck. Nada será apagado nem recriado.")); continue
            }
            let lc = l.schedule.fingerprint != link.localFingerprint
            let rc = r.schedule.fingerprint != link.remoteFingerprint
            if !lc && !rc {
                rows.append(Proposal(action: .linked, local: l, remote: r, message: "Associado"))
            } else if l.schedule.fingerprint == r.schedule.fingerprint {
                rows.append(Proposal(action: .linkExisting, local: l, remote: r, message: "Alterações coincidem; atualizar associação."))
            } else if lc && rc {
                rows.append(Proposal(action: .conflict, local: l, remote: r, message: "Ambos os lados mudaram. Rever sem substituir automaticamente."))
            } else if lc {
                rows.append(Proposal(action: .updateTeamDuck, local: l, remote: r, message: "Alteração na agenda original → Team Duck"))
            } else {
                rows.append(Proposal(action: .updateOriginal, local: l, remote: r, message: "Alteração na Team Duck → agenda original (confirmação obrigatória)"))
            }
            continue
        }
        let stable = remote.filter { $0.uid == l.uid && !used.contains($0.href) }
        let exact = remote.filter { $0.schedule.timeMatches(l.schedule) && ($0.schedule.location.isEmpty || l.schedule.location.isEmpty || $0.schedule.location.trimmingCharacters(in:.whitespacesAndNewlines).localizedCaseInsensitiveCompare(l.schedule.location.trimmingCharacters(in:.whitespacesAndNewlines)) == .orderedSame) && !used.contains($0.href) }
        let match = stable.count == 1 ? stable : exact
        if match.count == 1 {
            let r = match[0]; used.insert(r.href)
            if r.schedule.timeMatches(l.schedule) && (r.schedule.location.isEmpty || l.schedule.location.isEmpty || r.schedule.location.trimmingCharacters(in:.whitespacesAndNewlines).localizedCaseInsensitiveCompare(l.schedule.location.trimmingCharacters(in:.whitespacesAndNewlines)) == .orderedSame) {
                rows.append(Proposal(action: .linkExisting, local: l, remote: r, message: "Data já existente: associar sem duplicar."))
            } else {
                rows.append(Proposal(action: .conflict, local: l, remote: r, message: "Identificador conhecido com horas diferentes. Rever os dois lados."))
            }
        } else if match.count > 1 {
            rows.append(Proposal(action: .conflict, local: l, remote: nil, message: "Mais de uma data coincide; escolher manualmente antes de ligar.", candidates:match))
            match.forEach { used.insert($0.href) }
        } else if remote.contains(where: { $0.schedule.sameDay(l.schedule) }) {
            rows.append(Proposal(action: .importDistinct, local: l, remote: nil, message: "Já existe trabalho neste dia. Associa ao trabalho correto ou importa apenas se for uma data distinta.", candidates:remote.filter{$0.schedule.sameDay(l.schedule) && !used.contains($0.href)}))
        } else {
            rows.append(Proposal(action: .importNew, local: l, remote: nil, message: "Nova data da agenda original → Team Duck"))
        }
    }
    let locallyPresent = Set(local.map(\.key))
    for (key, link) in links where !locallyPresent.contains(key) {
        if let r = byHref[link.href] {
            used.insert(r.href)
            rows.append(Proposal(action: .unavailable, local: nil, remote: r, message: "Evento original não encontrado. Nada será apagado nem recriado."))
        }
    }
    for r in remote where !used.contains(r.href) {
        let potential = local.contains { $0.schedule.sameDay(r.schedule) }
        rows.append(Proposal(action: potential ? .conflict : .addOriginal, local: nil, remote: r,
            message: potential ? "Possível data existente na agenda original. Rever." : "Data só na Team Duck: adicionar à agenda original se autorizares."))
    }
    return rows.sorted { ($0.schedule?.start ?? .distantFuture) < ($1.schedule?.start ?? .distantFuture) }
}

struct Credentials: Codable {
    let baseRoot: String
    let basicAuth: Auth
    struct Auth: Codable { let username: String; let password: String }
    func valid() -> Bool {
        baseRoot == teamDuckBase.absoluteString && UUID(uuidString: basicAuth.username) != nil
            && basicAuth.password.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil
    }
}
final class DAVResponseParser: NSObject, XMLParserDelegate {
    struct Record { var href = "", name = "", tag = "", calendarData = "", principal = "", home = "" }
    var records: [Record] = [], record: Record?, path = [String](), value = ""
    func parser(_ parser: XMLParser, didStartElement elementName: String, namespaceURI: String?, qualifiedName qName: String?, attributes attributeDict: [String : String] = [:]) {
        let tag = elementName.split(separator: ":").last.map(String.init) ?? elementName
        path.append(tag); value = ""
        if tag == "response" { record = Record() }
    }
    func parser(_ parser: XMLParser, foundCharacters string: String) { value += string }
    func parser(_ parser: XMLParser, didEndElement elementName: String, namespaceURI: String?, qualifiedName qName: String?) {
        guard let last = path.last else { return }
        if last == "href" {
            let parent = path.dropLast().last
            if parent == "response" { record?.href = value.trimmingCharacters(in: .whitespacesAndNewlines) }
            else if parent == "calendar-home-set" { record?.home = value.trimmingCharacters(in: .whitespacesAndNewlines) }
            else if parent == "current-user-principal" { record?.principal = value.trimmingCharacters(in: .whitespacesAndNewlines) }
        } else if last == "displayname" { record?.name = value }
        else if last == "getetag" { record?.tag = value.trimmingCharacters(in: .whitespacesAndNewlines) }
        else if last == "calendar-data" { record?.calendarData = value }
        if last == "response", let record { records.append(record); self.record = nil }
        _ = path.popLast(); value = ""
    }
    static func parse(_ data: Data) throws -> [Record] {
        let delegate = DAVResponseParser(), parser = XMLParser(data: data)
        parser.shouldProcessNamespaces = true; parser.shouldResolveExternalEntities = false
        parser.delegate = delegate
        guard parser.parse() else { throw BridgeError("Resposta de calendário inválida.") }
        return delegate.records
    }
}
func unescapeICS(_ s: String) -> String {
    var result = "", escaped = false
    for ch in s { if escaped { result.append(ch == "n" || ch == "N" ? "\n" : ch); escaped = false }
        else if ch == "\\" { escaped = true } else { result.append(ch) } }
    if escaped { result.append("\\") }; return result
}
func parseRemote(_ record: DAVResponseParser.Record) throws -> RemoteEvent {
    let unfolded = record.calendarData.replacingOccurrences(of: "\r\n ", with: "").replacingOccurrences(of: "\r\n\t", with: "").replacingOccurrences(of: "\n ", with: "").replacingOccurrences(of: "\n\t", with: "")
    var fields = [String: String](), allDay = false
    for raw in unfolded.split(whereSeparator: \.isNewline) {
        let line = String(raw)
        guard let colon = line.firstIndex(of: ":") else { continue }
        let header = String(line[..<colon]), key = header.split(separator: ";").first.map(String.init) ?? header
        fields[key] = String(line[line.index(after: colon)...])
        if key == "DTSTART" && header.contains("VALUE=DATE") { allDay = true }
    }
    let f = allDay ? makeDayFormatter() : makeUTCFormatter()
    guard let uid = fields["UID"], let start = fields["DTSTART"].flatMap({ f.date(from: $0) }), let end = fields["DTEND"].flatMap({ f.date(from: $0) }), end > start, !record.href.isEmpty, !record.tag.isEmpty else { throw BridgeError("Data inválida recebida da Team Duck.") }
    return RemoteEvent(href: record.href, etag: record.tag, uid: unescapeICS(uid), title: unescapeICS(fields["SUMMARY"] ?? "Trabalho"), schedule: Schedule(start: start, end: end, location: unescapeICS(fields["LOCATION"] ?? ""), allDay: allDay))
}
func escapeICS(_ value: String) -> String {
    value.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\r\n", with: "\\n").replacingOccurrences(of: "\r", with: "\\n").replacingOccurrences(of: "\n", with: "\\n").replacingOccurrences(of: ";", with: "\\;").replacingOccurrences(of: ",", with: "\\,")
}
func makeICS(uid: String, title: String, schedule: Schedule) -> String {
    let f = schedule.allDay ? makeDayFormatter() : makeUTCFormatter()
    let dateParam = schedule.allDay ? ";VALUE=DATE:" : ":"
    return ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Team Duck//Calendar Bridge//PT","CALSCALE:GREGORIAN","BEGIN:VEVENT","UID:"+escapeICS(uid),"DTSTAMP:"+makeUTCFormatter().string(from: Date()),"DTSTART"+dateParam+f.string(from:schedule.start),"DTEND"+dateParam+f.string(from:schedule.end),"SUMMARY:"+escapeICS(title),"LOCATION:"+escapeICS(schedule.location),"END:VEVENT","END:VCALENDAR",""].joined(separator:"\r\n")
}
final class CalendarClient {
    let credentials: Credentials
    private let session: URLSession
    init(_ credentials: Credentials) {
        self.credentials = credentials
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil; config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 25
        session = URLSession(configuration: config)
    }
    static func endpoint(_ href: String) throws -> URL {
        guard let url = URL(string: href, relativeTo: teamDuckBase)?.absoluteURL,
              url.scheme == "https", url.host == teamDuckHost,
              url.path.hasPrefix(teamDuckBase.path), url.user == nil, url.password == nil, url.query == nil else {
            throw BridgeError("Endereço de calendário inválido.")
        }
        return url
    }
    func request(_ method: String, _ href: String, depth: String? = nil, body: String? = nil, match: String? = nil, create: Bool = false) async throws -> (Data, HTTPURLResponse) {
        var req = URLRequest(url: try Self.endpoint(href)); req.httpMethod = method
        req.setValue("Basic "+Data("\(credentials.basicAuth.username):\(credentials.basicAuth.password)".utf8).base64EncodedString(), forHTTPHeaderField:"Authorization")
        if let depth { req.setValue(depth, forHTTPHeaderField:"Depth") }
        if let body { req.httpBody = Data(body.utf8); req.setValue(method == "PUT" ? "text/calendar; charset=utf-8" : "application/xml; charset=utf-8", forHTTPHeaderField:"Content-Type") }
        if let match { req.setValue(match, forHTTPHeaderField:"If-Match") }
        if create { req.setValue("*", forHTTPHeaderField:"If-None-Match") }
        let (data, resp) = try await session.data(for:req)
        guard let http = resp as? HTTPURLResponse, http.url?.host == teamDuckHost else { throw BridgeError("Resposta de ligação inválida.") }
        guard (200...299).contains(http.statusCode) else {
            let message = http.statusCode == 412 ? "A data mudou entretanto. Atualiza antes de tentar novamente." : http.statusCode == 401 ? "Ligação revogada ou inválida. Associa novamente o dispositivo." : http.statusCode == 403 ? "Operação não autorizada ou trabalho fechado." : "Calendário indisponível (\(http.statusCode))."
            throw BridgeError(message)
        }
        return (data,http)
    }
    func artists() async throws -> [ArtistCalendar] {
        let body = "<d:propfind xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\"><d:prop><d:current-user-principal/><c:calendar-home-set/><d:displayname/><d:resourcetype/></d:prop></d:propfind>"
        let (data,_) = try await request("PROPFIND",teamDuckBase.absoluteString,depth:"0",body:body)
        let root = try DAVResponseParser.parse(data)
        guard let home = root.first?.home, !home.isEmpty else { throw BridgeError("Não foi encontrada a área pessoal de calendários.") }
        let (listing,_) = try await request("PROPFIND",home,depth:"1",body:body)
        return try DAVResponseParser.parse(listing).filter { $0.href.split(separator:"/").last?.hasPrefix("artist-") == true }.map { ArtistCalendar(href:$0.href,name:$0.name) }.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }
    func events(in artist: ArtistCalendar, start: Date, end: Date) async throws -> [RemoteEvent] {
        let f = makeUTCFormatter()
        let body = "<c:calendar-query xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name=\"VCALENDAR\"><c:comp-filter name=\"VEVENT\"><c:time-range start=\"\(f.string(from:start))\" end=\"\(f.string(from:end))\"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>"
        let (data,_) = try await request("REPORT",artist.href,depth:"1",body:body)
        return try DAVResponseParser.parse(data).map(parseRemote)
    }
    func write(_ item: LocalItem, artist: ArtistCalendar, existing: RemoteEvent?) async throws -> String {
        let href = existing?.href ?? artist.href+"td-native-"+item.key+".ics"
        let uid = existing?.uid ?? item.uid
        _ = try await request("PUT",href,body:makeICS(uid:uid,title:artist.name,schedule:item.schedule),match:existing?.etag,create:existing == nil)
        return href
    }
}
