package com.wbtoon.wbtoon_mobile

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private lateinit var safWriter: SafFolderWriter
    private lateinit var inpainter: OnnxMobileInpainter
    private lateinit var browserInterceptor: WebViewImageInterceptor
    private lateinit var mediaProjectionCapture: MediaProjectionCapture
    private var bubbleChannel: MethodChannel? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        safWriter = SafFolderWriter(this)
        inpainter = OnnxMobileInpainter(applicationContext)
        mediaProjectionCapture = MediaProjectionCapture(applicationContext)

        val browserChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.wbtoon.mobile/browser")
        browserInterceptor = WebViewImageInterceptor(applicationContext, browserChannel)
        flutterEngine.platformViewsController.registry.registerViewFactory(
            "com.wbtoon.mobile/native-webview",
            WbtoonPlatformWebViewFactory(browserInterceptor)
        )
        bubbleChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.wbtoon.mobile/bubble").also { ch ->
            ch.setMethodCallHandler { call, result -> handleBubbleCall(call, result) }
        }
        BubbleOverlayService.onBubbleTappedListener = {
            runOnUiThread { bubbleChannel?.invokeMethod("onBubbleTapped", null) }
        }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.wbtoon.mobile/saf")
            .setMethodCallHandler { call, result -> safWriter.handleMethodCall(call, result) }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.wbtoon.mobile/inpainter")
            .setMethodCallHandler { call, result -> inpainter.handleMethodCall(call, result) }

        browserChannel.setMethodCallHandler { call, result -> browserInterceptor.handleMethodCall(call, result) }
    }

    private fun handleBubbleCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "getBubbleStatus" -> {
                val canDraw = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)
                result.success(
                    mapOf(
                        "overlayGranted" to canDraw,
                        "mediaProjectionGranted" to mediaProjectionCapture.hasConsent(),
                        "serviceRunning" to (BubbleOverlayService.activeInstance != null)
                    )
                )
            }
            "requestOverlayPermission" -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
                    val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
                    startActivity(intent)
                }
                result.success(true)
            }
            "requestMediaProjection" -> mediaProjectionCapture.requestConsent(this, result)
            "startBubbleService" -> {
                val svcIntent = Intent(this, BubbleOverlayService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(svcIntent)
                } else {
                    startService(svcIntent)
                }
                result.success(true)
            }
            "stopBubbleService" -> {
                stopService(Intent(this, BubbleOverlayService::class.java))
                mediaProjectionCapture.stopProjection()
                result.success(true)
            }
            "captureFramePng" -> {
                val metrics = resources.displayMetrics
                mediaProjectionCapture.captureLatestPng(metrics.widthPixels, metrics.heightPixels, metrics.densityDpi) { png, sig ->
                    runOnUiThread {
                        if (png == null) {
                            result.success(null)
                        } else {
                            result.success(mapOf("png" to png, "signature" to sig))
                        }
                    }
                }
            }
            "renderOverlayBoxes" -> {
                val rawList = call.argument<List<Map<String, Any?>>>("boxes") ?: emptyList()
                val parsed = rawList.map { item ->
                    OverlayLayerBox(
                        left = (item["left"] as? Number)?.toFloat() ?: 0f,
                        top = (item["top"] as? Number)?.toFloat() ?: 0f,
                        width = (item["width"] as? Number)?.toFloat() ?: 0f,
                        height = (item["height"] as? Number)?.toFloat() ?: 0f,
                        text = item["text"]?.toString() ?: "",
                        bgColorHex = item["bgColorHex"]?.toString() ?: "#F7F4EC",
                        textColorHex = item["textColorHex"]?.toString() ?: "#141413"
                    )
                }
                BubbleOverlayService.activeInstance?.updateBoxes(parsed)
                result.success(true)
            }
            else -> result.notImplemented()
        }
    }

    @Deprecated("Handled by Activity for SAF & MediaProjection result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (::mediaProjectionCapture.isInitialized &&
            mediaProjectionCapture.onActivityResult(requestCode, resultCode, data)
        ) {
            return
        }
        if (::safWriter.isInitialized && safWriter.onActivityResult(requestCode, resultCode, data)) {
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }
}
