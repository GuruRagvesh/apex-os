import Foundation

/// The Apex sign-in shared by the app and its widget (one App Group).
enum Session {
    static let group = "group.com.technoedge.apexos.workday"
    private static var store: UserDefaults? { UserDefaults(suiteName: group) }
    static var token: String? { store?.string(forKey: "token") }
    static var api: String? { store?.string(forKey: "api") }
    static func save(token: String, api: String) {
        store?.set(token, forKey: "token")
        store?.set(api.hasSuffix("/") ? String(api.dropLast()) : api, forKey: "api")
    }
    static func clear() { store?.removeObject(forKey: "token"); store?.removeObject(forKey: "api") }
}

/// What the widget shows, from GET /api/workday/today. The same rule as the
/// Apex OS widget (frontend/components/workday/widget/workday-time.ts): stored
/// break and meeting minutes come off, and an open break or meeting holds the
/// time where it stood.
enum Face: Equatable {
    case running(since: Date)
    case held(seconds: Int, label: String)
    case status(String)
}

private let iso: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
}()
private func time(_ object: [String: Any], _ key: String) -> Date? {
    guard let text = object[key] as? String else { return nil }
    return iso.date(from: text) ?? ISO8601DateFormatter().date(from: text)
}
private func minutes(_ object: [String: Any], _ key: String) -> Int { (object[key] as? NSNumber)?.intValue ?? 0 }
private func list(_ value: Any?) -> [[String: Any]] { value as? [[String: Any]] ?? [] }

func faceOf(_ today: [String: Any], now: Date, readAt: Date) -> Face {
    let total = (today["focusedWorkMinutes"] as? NSNumber ?? today["elapsedWorkMinutes"] as? NSNumber)?.intValue ?? 0
    guard let live = today["session"] as? [String: Any],
          ["WORKING", "ON_BREAK"].contains(live["status"] as? String ?? ""),
          let start = time(live, "startWorkAt"), time(live, "logoutAt") == nil
    else { return total > 0 ? .held(seconds: total * 60, label: "Day ended") : .status("Not started") }

    let sessions = list(today["allSessions"]).isEmpty ? [live] : list(today["allSessions"])
    let liveId = live["id"] as? String
    let earlier = sessions.filter { $0["id"] as? String != liveId }.reduce(0) { $0 + minutes($1, "totalWorkMinutes") }
    let meetings = sessions.flatMap { list($0["breakLogs"]) }
        .filter { $0["breakType"] as? String == "MEETING" && $0["source"] as? String != "MEETING_CANCELLED" && time($0, "endAt") != nil }
        .reduce(0) { sum, log in
            sum + ((log["durationMinutes"] as? NSNumber)?.intValue
                ?? Int((time(log, "endAt")!.timeIntervalSince(time(log, "startAt") ?? time(log, "endAt")!)) / 60))
        }
    let pause = list(live["breakLogs"]).first { time($0, "endAt") == nil }
    func at(_ moment: Date) -> Int {
        let running = Int(((pause.flatMap { time($0, "startAt") }) ?? moment).timeIntervalSince(start))
        return (earlier - meetings - minutes(live, "totalBreakMinutes")) * 60 + running
    }
    // If this phone's clock is off by minutes, the server's own total wins.
    let clockOff = total - at(readAt) / 60
    let worked = max(0, at(now) + (abs(clockOff) > 1 ? clockOff * 60 : 0))
    guard let pause else { return .running(since: now.addingTimeInterval(-Double(worked))) }
    return .held(seconds: worked, label: pause["breakType"] as? String == "MEETING" ? "In a meeting" : "On a break")
}
