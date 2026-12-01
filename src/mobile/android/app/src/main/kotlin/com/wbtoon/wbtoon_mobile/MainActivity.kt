package com.wbtoon.wbtoon_mobile

import android.content.Intent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private lateinit var safWriter: SafFolderWriter
    private lateinit var inpainter: OnnxMobileInpainter
    private lateinit var browserInterceptor: WebViewImageInterceptor

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        safWriter = SafFolderWriter(this)
        inpainter = OnnxMobileInpainter(applicationContext)
        val browserChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.wbtoon.mobile/browser")
        browserInterceptor = WebViewImageInterceptor(applicationContext, browserChannel)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.wbtoon.mobile/saf")
            .setMethodCallHandler { call, result -> safWriter.handleMethodCall(call, result) }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.wbtoon.mobile/inpainter")
            .setMethodCallHandler { call, result -> inpainter.handleMethodCall(call, result) }

        browserChannel.setMethodCallHandler { call, result -> browserInterceptor.handleMethodCall(call, result) }
    }

    @Deprecated("Handled by Activity for SAF document tree URI result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (::safWriter.isInitialized && safWriter.onActivityResult(requestCode, resultCode, data)) {
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }
}
