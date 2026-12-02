package com.wbtoon.wbtoon_mobile

import android.content.Context
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebView
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import java.net.InetAddress

class WbtoonPlatformWebViewFactory(
    private val interceptor: WebViewImageInterceptor,
) : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
    override fun create(context: Context, viewId: Int, args: Any?): PlatformView {
        val params = args as? Map<*, *>
        val initialUrl = params?.get("initialUrl")?.toString()
        return WbtoonPlatformWebView(context, interceptor, initialUrl)
    }
}

class WbtoonPlatformWebView(
    context: Context,
    private val interceptor: WebViewImageInterceptor,
    initialUrl: String?,
) : PlatformView {
    private val webView: WebView = WebView(context).apply {
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
    }

    init {
        interceptor.attachToWebView(webView)
        interceptor.bindActiveWebView(webView)
        val safeUrl = normalizeAndValidateUrl(initialUrl ?: "https://www.google.com")
        if (safeUrl != null) {
            webView.loadUrl(safeUrl)
        }
    }

    override fun getView() = webView

    override fun dispose() {
        interceptor.unbindActiveWebView(webView)
        webView.destroy()
    }

    companion object {
        fun normalizeAndValidateUrl(raw: String): String? {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) return "https://www.google.com"
            val candidate = when {
                trimmed.startsWith("//") -> "https:$trimmed"
                trimmed.contains("://") -> trimmed
                !trimmed.contains(' ') && trimmed.contains('.') -> "https://$trimmed"
                else -> "https://lite.duckduckgo.com/lite/?q=${Uri.encode(trimmed)}"
            }
            var parsed = try {
                Uri.parse(candidate)
            } catch (_: Exception) {
                return null
            }
            if (parsed.scheme != "http" && parsed.scheme != "https") return null

            val hostLower = parsed.host?.lowercase() ?: return null
            if ((hostLower == "duckduckgo.com" || hostLower.endsWith(".duckduckgo.com")) &&
                (parsed.path ?: "").startsWith("/l/")
            ) {
                val unwrapped = parsed.getQueryParameter("uddg")
                if (!unwrapped.isNullOrBlank()) {
                    val inner = Uri.parse(unwrapped)
                    if (inner.scheme == "http" || inner.scheme == "https") {
                        parsed = inner
                    }
                }
            }

            val finalHost = parsed.host?.lowercase() ?: return null
            if (isPrivateOrLocalHost(finalHost)) return null
            return parsed.toString()
        }

        private fun isPrivateOrLocalHost(host: String): Boolean {
            if (host.isBlank() || host == "localhost" || host.endsWith(".local")) return true
            return try {
                val addr = InetAddress.getByName(host)
                addr.isLoopbackAddress || addr.isSiteLocalAddress || addr.isLinkLocalAddress || addr.isAnyLocalAddress
            } catch (_: Exception) {
                false
            }
        }
    }
}
