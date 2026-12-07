import SwiftUI
import WebKit
import WidgetKit

/// The Apex OS address the app signs in to; set APEX_URL in the target's Info.plist.
let apexURL = URL(string: Bundle.main.object(forInfoDictionaryKey: "APEX_URL") as? String ?? "https://apex-os-frontend-staging.vercel.app")!

@main
struct ApexWorkdayApp: App {
    var body: some Scene {
        WindowGroup { SignInView().ignoresSafeArea(edges: .bottom) }
    }
}

/// Apex OS sign-in on the page /mobile-widget. Once the person connects there,
/// the page hands the session to the app and the widget fills.
struct SignInView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "apex")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        var page = URLComponents(url: apexURL, resolvingAgainstBaseURL: false)!
        page.path = "/mobile-widget"
        page.queryItems = [URLQueryItem(name: "platform", value: "ios")]
        web.load(URLRequest(url: page.url!))
        return web
    }
    func updateUIView(_ web: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        private func isApex(_ url: URL?) -> Bool { url?.scheme == apexURL.scheme && url?.host == apexURL.host && url?.port == apexURL.port }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            // Accepted only from the Apex page itself.
            guard isApex(message.frameInfo.request.url), message.frameInfo.isMainFrame,
                  let body = message.body as? [String: Any] else { return }
            if body["signOut"] as? Bool == true { Session.clear() }
            else if let token = body["token"] as? String, let api = body["apiUrl"] as? String, api.hasPrefix("https://") {
                Session.save(token: token, api: api)
            }
            WidgetCenter.shared.reloadAllTimelines()
        }

        func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if let url = action.request.url, !isApex(url), action.targetFrame?.isMainFrame != false {
                UIApplication.shared.open(url)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }
    }
}
