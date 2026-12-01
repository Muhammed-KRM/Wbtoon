package com.wbtoon.wbtoon_mobile

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import kotlin.math.min

/**
 * Android 14+ compatible MediaProjection screen frame capturer with scroll-debounce luma signature.
 */
class MediaProjectionCapture(private val context: Context) {
    private var resultCode: Int = Activity.RESULT_CANCELED
    private var resultData: Intent? = null
    private var pendingConsentResult: MethodChannel.Result? = null
    private var projection: MediaProjection? = null

    fun hasConsent(): Boolean = resultCode == Activity.RESULT_OK && resultData != null

    fun requestConsent(activity: Activity, result: MethodChannel.Result) {
        if (hasConsent()) {
            result.success(true)
            return
        }
        val mgr = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        pendingConsentResult = result
        @Suppress("DEPRECATION")
        activity.startActivityForResult(mgr.createScreenCaptureIntent(), REQUEST_CODE_CAPTURE)
    }

    fun onActivityResult(requestCode: Int, resCode: Int, data: Intent?): Boolean {
        if (requestCode != REQUEST_CODE_CAPTURE) return false
        resultCode = resCode
        resultData = data
        val granted = hasConsent()
        pendingConsentResult?.success(granted)
        pendingConsentResult = null
        return true
    }

    fun captureLatestPng(width: Int, height: Int, densityDpi: Int, callback: (ByteArray?, Long) -> Unit) {
        val intent = resultData
        if (resultCode != Activity.RESULT_OK || intent == null) {
            callback(null, 0L)
            return
        }

        val mgr = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val activeProjection = projection ?: mgr.getMediaProjection(resultCode, intent).also { projection = it }
        if (activeProjection == null) {
            callback(null, 0L)
            return
        }

        val safeW = width.coerceIn(240, 1440)
        val safeH = height.coerceIn(320, 3200)
        val reader = ImageReader.newInstance(safeW, safeH, PixelFormat.RGBA_8888, 2)
        var virtualDisplay: VirtualDisplay? = null

        val handler = Handler(Looper.getMainLooper())
        reader.setOnImageAvailableListener({ imgReader ->
            val image = imgReader.acquireLatestImage() ?: return@setOnImageAvailableListener
            try {
                val plane = image.planes[0]
                val rowStride = plane.rowStride
                val pixelStride = plane.pixelStride
                val rowPadding = rowStride - pixelStride * safeW
                val rawBmp = Bitmap.createBitmap(
                    safeW + rowPadding / pixelStride,
                    safeH,
                    Bitmap.Config.ARGB_8888
                )
                rawBmp.copyPixelsFromBuffer(plane.buffer)
                val cropped = Bitmap.createBitmap(rawBmp, 0, 0, safeW, safeH)
                rawBmp.recycle()

                val sig = computeLumaSignature(cropped)
                val out = ByteArrayOutputStream()
                cropped.compress(Bitmap.CompressFormat.PNG, 92, out)
                cropped.recycle()
                callback(out.toByteArray(), sig)
            } finally {
                image.close()
                virtualDisplay?.release()
                reader.close()
            }
        }, handler)

        virtualDisplay = activeProjection.createVirtualDisplay(
            "WbtoonScreenCapture",
            safeW,
            safeH,
            densityDpi.coerceAtLeast(160),
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            null,
            handler
        )
    }

    fun stopProjection() {
        projection?.stop()
        projection = null
    }

    companion object {
        const val REQUEST_CODE_CAPTURE = 4106

        fun computeLumaSignature(bitmap: Bitmap): Long {
            val stepX = (bitmap.width / 8).coerceAtLeast(1)
            val stepY = (bitmap.height / 8).coerceAtLeast(1)
            var hash = 1469598103934665603L
            for (y in 0 until min(bitmap.height, stepY * 8) step stepY) {
                for (x in 0 until min(bitmap.width, stepX * 8) step stepX) {
                    val px = bitmap.getPixel(x, y)
                    val luma = (((px shr 16) and 0xFF) * 30 + ((px shr 8) and 0xFF) * 59 + (px and 0xFF) * 11) / 100
                    hash = (hash xor luma.toLong()) * 1099511628211L
                }
            }
            return hash
        }
    }
}
