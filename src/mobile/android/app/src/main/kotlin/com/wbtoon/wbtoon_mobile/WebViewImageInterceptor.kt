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
 * Injects universal-capture.iife.js into in-app WebView pages, intercepts image traffic
 * safely, and immediately pauses automation when safety-guard flags a CAPTCHA/paywall.
 */
class WebViewImageInterceptor(
    private val context: Context,
    private val eventChannel: MethodChannel,
) {
    @Volatile
    var lastCapturedJson: String = "{}"
        private set

    fun handleMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "getCaptureScript" -> result.success(loadBundledCaptureScript())
            "getLastPayload" -> result.success(lastCapturedJson)
            else -> result.notImplemented()
        }
    }

    fun attachToWebView(webView: WebView, customSelector: String? = null) {
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.addJavascriptInterface(JsBridge(), "WbtoonAndroid")
        webView.webViewClient = object : WebViewClient() {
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
