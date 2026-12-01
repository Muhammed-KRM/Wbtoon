import Foundation
import WebKit

/// Injects universal-capture.iife.js into iOS WKWebView and forwards DOM-ranked strips
/// or safety-guard CAPTCHA/paywall alerts back to Flutter via WKScriptMessageHandler.
final class WKWebViewBridge: NSObject, WKScriptMessageHandler {
    private let onPayload: (String) -> Void

    init(onPayload: @escaping (String) -> Void) {
        self.onPayload = onPayload
        super.init()
    }

    func attach(to config: WKWebViewConfiguration, captureScript: String) {
        let userContent = config.userContentController
        userContent.add(self, name: "wbtoon")
        if !captureScript.isEmpty {
            let script = WKUserScript(
                source: captureScript,
                injectionTime: .atDocumentEnd,
                forMainFrameOnly: true
            )
            userContent.addUserScript(script)
        }
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == "wbtoon", let json = message.body as? String else { return }
        onPayload(json)
    }
}
