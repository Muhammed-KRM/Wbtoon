import Flutter
import UIKit
import WebKit

final class WbtoonPlatformWebViewFactory: NSObject, FlutterPlatformViewFactory {
    private let messenger: FlutterBinaryMessenger

    init(messenger: FlutterBinaryMessenger) {
        self.messenger = messenger
        super.init()
    }

    func createArgsCodec() -> FlutterMessageCodec & NSObjectProtocol {
        FlutterStandardMessageCodec.sharedInstance()
    }

    func create(withFrame frame: CGRect, viewIdentifier viewId: Int64, arguments args: Any?) -> FlutterPlatformView {
        let params = args as? [String: Any]
        let initialUrl = params?["initialUrl"] as? String
        return WbtoonPlatformWebView(frame: frame, messenger: messenger, initialUrl: initialUrl)
    }
}

final class WbtoonPlatformWebView: NSObject, FlutterPlatformView, WKNavigationDelegate, WKScriptMessageHandler {
    private let webView: WKWebView
    private let channel: FlutterMethodChannel

    init(frame: CGRect, messenger: FlutterBinaryMessenger, initialUrl: String?) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        self.channel = FlutterMethodChannel(name: "com.wbtoon.mobile/browser", binaryMessenger: messenger)

        if let scriptPath = Bundle.main.path(forResource: "universal-capture.iife", ofType: "js"),
           let jsSource = try? String(contentsOfFile: scriptPath, encoding: .utf8) {
            let userScript = WKUserScript(source: jsSource, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
            config.userContentController.addUserScript(userScript)
        }

        self.webView = WKWebView(frame: frame, configuration: config)
        super.init()
        config.userContentController.add(self, name: "wbtoonCapture")
        self.webView.navigationDelegate = self

        channel.setMethodCallHandler { [weak self] call, result in
            guard let self = self else { return }
            switch call.method {
            case "loadUrl":
                let raw = (call.arguments as? [String: Any])?["url"] as? String ?? ""
                if let url = Self.normalizeAndValidateUrl(raw) {
                    self.webView.load(URLRequest(url: url))
                    result(url.absoluteString)
                } else {
                    result(FlutterError(code: "SSRF_BLOCKED", message: "Blocked private or invalid URL.", details: nil))
                }
            case "goBack":
                if self.webView.canGoBack { self.webView.goBack() }
                result(true)
            case "goForward":
                if self.webView.canGoForward { self.webView.goForward() }
                result(true)
            case "reload":
                self.webView.reload()
                result(true)
            case "triggerCapture":
                self.webView.evaluateJavaScript("window.WbtoonCapture && window.WbtoonCapture.emitRankedCaptureSnapshot('');")
                result(true)
            default:
                result(FlutterMethodNotImplemented)
            }
        }

        if let initial = Self.normalizeAndValidateUrl(initialUrl ?? "https://www.google.com") {
            self.webView.load(URLRequest(url: initial))
        }
    }

    func view() -> UIView { webView }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if let json = message.body as? String {
            channel.invokeMethod("onCapturePayload", arguments: json)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let url = webView.url?.absoluteString {
            channel.invokeMethod("onUrlChanged", arguments: url)
        }
    }

    static func normalizeAndValidateUrl(_ raw: String) -> URL? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return URL(string: "https://www.google.com") }
        guard let url = URL(string: trimmed.contains("://") ? trimmed : "https://\(trimmed)"),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = url.host?.lowercased(),
              host != "localhost", !host.hasSuffix(".local"), !host.hasPrefix("127."), !host.hasPrefix("192.168."), !host.hasPrefix("10.") else {
            return nil
        }
        return url
    }
}
