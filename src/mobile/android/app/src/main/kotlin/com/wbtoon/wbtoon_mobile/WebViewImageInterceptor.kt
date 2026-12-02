package com.wbtoon.wbtoon_mobile

import android.content.Context
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * Injects universal-capture.iife.js into in-app WebView pages, handles navigation controls,
 * unwraps DuckDuckGo redirect wrappers, and immediately pauses automation when safety-guard
 * flags a CAPTCHA/paywall.
 */
class WebViewImageInterceptor(
    private val context: Context,
    private val eventChannel: MethodChannel,
) {
    @Volatile
    var lastCapturedJson: String = "{}"
        private set

    @Volatile
    private var activeWebView: WebView? = null

    fun bindActiveWebView(webView: WebView) {
        activeWebView = webView
    }

    fun unbindActiveWebView(webView: WebView) {
        if (activeWebView === webView) {
            activeWebView = null
        }
    }

    fun handleMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "getCaptureScript" -> result.success(loadBundledCaptureScript())
            "getLastPayload" -> result.success(lastCapturedJson)
            "loadUrl" -> {
                val rawUrl = call.argument<String>("url") ?: ""
                val safeUrl = WbtoonPlatformWebView.normalizeAndValidateUrl(rawUrl)
                if (safeUrl == null) {
                    result.error("SSRF_BLOCKED", "Blocked private or invalid URL.", null)
                    return
                }
                activeWebView?.post { activeWebView?.loadUrl(safeUrl) }
                result.success(safeUrl)
            }
            "goBack" -> {
                activeWebView?.post {
                    if (activeWebView?.canGoBack() == true) activeWebView?.goBack()
                }
                result.success(true)
            }
            "goForward" -> {
                activeWebView?.post {
                    if (activeWebView?.canGoForward() == true) activeWebView?.goForward()
                }
                result.success(true)
            }
            "reload" -> {
                activeWebView?.post { activeWebView?.reload() }
                result.success(true)
            }
            "triggerCapture" -> {
                val selectorArg = (call.argument<String>("selector") ?: "").replace("'", "\\'")
                val script = loadBundledCaptureScript()
                activeWebView?.post {
                    if (script.isNotBlank()) activeWebView?.evaluateJavascript(script, null)
                    activeWebView?.evaluateJavascript(
                        "window.WbtoonCapture && window.WbtoonCapture.emitRankedCaptureSnapshot('$selectorArg');",
                        null,
                    )
                }
                result.success(true)
            }
            else -> result.notImplemented()
        }
    }

    fun attachToWebView(webView: WebView, customSelector: String? = null) {
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.addJavascriptInterface(JsBridge(), "WbtoonAndroid")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val reqUrl = request?.url?.toString() ?: return false
                val safe = WbtoonPlatformWebView.normalizeAndValidateUrl(reqUrl) ?: return true
                if (safe != reqUrl) {
                    view?.loadUrl(safe)
                    return true
                }
                return false
            }

            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                return super.shouldInterceptRequest(view, request)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val script = loadBundledCaptureScript()
                if (script.isNotBlank()) {
                    view?.evaluateJavascript(script, null)
                    val selectorArg = customSelector?.replace("'", "\\'") ?: ""
                    view?.evaluateJavascript(
                        "window.WbtoonCapture && window.WbtoonCapture.emitRankedCaptureSnapshot('$selectorArg');",
                        null,
                    )
                }
                if (!url.isNullOrBlank()) {
                    eventChannel.invokeMethod("onUrlChanged", url)
                }
            }
        }
    }

    private fun loadBundledCaptureScript(): String {
        return try {
            context.assets.open("flutter_assets/assets/js/universal-capture.iife.js")
                .bufferedReader()
                .use { it.readText() }
        } catch (_: Exception) {
            ""
        }
    }

    inner class JsBridge {
        @JavascriptInterface
        fun postMessage(jsonPayload: String) {
            lastCapturedJson = jsonPayload
            eventChannel.invokeMethod("onCapturePayload", jsonPayload)
        }
    }
}
