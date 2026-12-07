import SwiftUI
import WidgetKit

/// The home-screen and lock-screen widget. iOS refreshes it about every 15
/// minutes; between refreshes the time counts by itself.
struct Entry: TimelineEntry {
    let date: Date
    let face: Face?
    let message: String?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, face: .running(since: .now.addingTimeInterval(-9_000)), message: nil) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(placeholder(in: context)) }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let next = Date.now.addingTimeInterval(15 * 60)
        guard let token = Session.token, let api = Session.api, let url = URL(string: api + "/workday/today") else {
            return completion(Timeline(entries: [Entry(date: .now, face: nil, message: "Open Apex Workday to sign in")], policy: .after(next)))
        }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        URLSession.shared.dataTask(with: request) { data, response, _ in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 401 { Session.clear() }
            let json = (data.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]).map { ($0["data"] as? [String: Any]) ?? $0 }
            let entry: Entry
            if status == 200, let json {
                entry = Entry(date: .now, face: faceOf(json, now: .now, readAt: .now), message: nil)
            } else {
                entry = Entry(date: .now, face: nil, message: status == 401 ? "Open Apex Workday to sign in" : "Can't reach Apex")
            }
            completion(Timeline(entries: [entry], policy: .after(next)))
        }.resume()
    }
}

struct WorkdayView: View {
    let entry: Entry
    var body: some View {
        VStack(spacing: 4) {
            switch entry.face {
            case .running(let since):
                Text(since, style: .timer).font(.system(size: 34, weight: .light).monospacedDigit())
                    .shadow(color: Color(red: 0.56, green: 0.71, blue: 1), radius: 8)
                Text("Working").font(.caption).foregroundStyle(.secondary)
            case .held(let seconds, let label):
                Text(String(format: "%02d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60))
                    .font(.system(size: 34, weight: .light).monospacedDigit())
                Text(label).font(.caption).foregroundStyle(.secondary)
            case .status(let label):
                Text(label).font(.headline)
            case nil:
                Text(entry.message ?? "").font(.footnote).multilineTextAlignment(.center)
            }
        }
        .foregroundStyle(Color(red: 0.91, green: 0.94, blue: 0.98))
        .containerBackground(for: .widget) {
            LinearGradient(colors: [Color(red: 0.04, green: 0.09, blue: 0.19), Color(red: 0.12, green: 0.23, blue: 0.54)], startPoint: .topLeading, endPoint: .bottomTrailing)
        }
    }
}

@main
struct WorkdayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ApexWorkday", provider: Provider()) { WorkdayView(entry: $0) }
            .configurationDisplayName("Apex Workday")
            .description("Your Apex OS workday time.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}
