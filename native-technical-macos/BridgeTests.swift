import Foundation
@main struct BridgeTests {
    static func main() throws {
        let start=Date(timeIntervalSince1970:1900000000),end=start.addingTimeInterval(3600)
        let s=Schedule(start:start,end:end,location:"Teatro",allDay:false)
        let local=LocalItem(key:"a",eventID:"local",title:"Data artista",schedule:s,recurring:false,attendees:false)
        let remote=RemoteEvent(href:"/work.ics",etag:"\"one\"",uid:"remote",title:"Artista",schedule:s)
        func check(_ condition:Bool,_ message:String) {if !condition {fatalError(message)}}
        check(planSync(local:[local],remote:[],links:[:]).first?.action == .importNew,"initial import")
        check(planSync(local:[local],remote:[remote],links:[:]).first?.action == .linkExisting,"exact dedup")
        let link=EventLink(href:remote.href,localFingerprint:s.fingerprint,remoteFingerprint:s.fingerprint)
        check(planSync(local:[local],remote:[remote],links:["a":link]).first?.action == .linked,"linked stable")
        let later=Schedule(start:start.addingTimeInterval(7200),end:end.addingTimeInterval(7200),location:"Teatro",allDay:false)
        let modified=LocalItem(key:"a",eventID:"local",title:"Data artista",schedule:later,recurring:false,attendees:false)
        check(planSync(local:[modified],remote:[remote],links:["a":link]).first?.action == .updateTeamDuck,"local → app")
        let changed=RemoteEvent(href:remote.href,etag:"\"two\"",uid:remote.uid,title:remote.title,schedule:later)
        check(planSync(local:[local],remote:[changed],links:["a":link]).first?.action == .updateOriginal,"app → local requires review")
        let distinct=Schedule(start:start.addingTimeInterval(10800),end:end.addingTimeInterval(10800),location:"Teatro",allDay:false)
        let twice=RemoteEvent(href:remote.href,etag:"\"three\"",uid:remote.uid,title:remote.title,schedule:distinct)
        check(planSync(local:[modified],remote:[twice],links:["a":link]).first?.action == .conflict,"both changed conflict")
        check(planSync(local:[],remote:[remote],links:["a":link]).first?.action == .unavailable,"deleted original is not recreated/deleted")
        check(planSync(local:[local],remote:[],links:["a":link]).first?.action == .unavailable,"deleted app is not recreated/deleted")
        check(planSync(local:[modified],remote:[remote],links:[:]).contains{$0.action == .importDistinct && $0.candidates.count == 1},"same day ambiguity with existing candidate")
        let escaped=Schedule(start:start,end:end,location:"Porto, teatro; linha\n2\\",allDay:false)
        var record=DAVResponseParser.Record();record.href="/work.ics";record.tag="\"test\"";record.calendarData=makeICS(uid:"test",title:"Artista",schedule:escaped)
        let parsed=try parseRemote(record)
        check(parsed.schedule.fingerprint == escaped.fingerprint,"ICS round trip")
        let xml=Data("<d:multistatus xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\"><d:response><d:href>/home/</d:href><d:propstat><d:prop><d:displayname>Artista &amp; Equipa</d:displayname><c:calendar-home-set><d:href>/home/</d:href></c:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>".utf8)
        let records=try DAVResponseParser.parse(xml)
        check(records.first?.home=="/home/" && records.first?.name=="Artista & Equipa","DAV XML discovery")
        print("PASS: safe linking, de-duplication, both sync directions, conflict detection, no deletion, ICS and DAV discovery")
    }
}
