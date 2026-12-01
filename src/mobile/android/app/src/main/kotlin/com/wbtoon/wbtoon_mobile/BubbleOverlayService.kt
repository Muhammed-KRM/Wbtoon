package com.wbtoon.wbtoon_mobile

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.TextView
import androidx.core.app.NotificationCompat

data class OverlayLayerBox(
    val left: Float,
    val top: Float,
    val width: Float,
    val height: Float,
    val text: String,
    val bgColorHex: String = "#F7F4EC",
    val textColorHex: String = "#141413"
)

/**
 * SYSTEM_ALERT_WINDOW floating trigger + click-through transparent Turkish text overlay service.
 */
class BubbleOverlayService : Service() {
    private lateinit var windowManager: WindowManager
    private var bubbleView: TextView? = null
    private var overlayCanvas: TransparentOverlayView? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        startAsForegroundService()
        attachFloatingViews()
        activeInstance = this
    }

    override fun onDestroy() {
        activeInstance = null
        bubbleView?.let { windowManager.removeView(it) }
        overlayCanvas?.let { windowManager.removeView(it) }
        bubbleView = null
        overlayCanvas = null
        super.onDestroy()
    }

    fun updateBoxes(boxes: List<OverlayLayerBox>) {
        overlayCanvas?.setBoxes(boxes)
    }

    private fun startAsForegroundService() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Wbtoon Yüzen Ekran Çevirici",
                NotificationManager.IMPORTANCE_LOW
            )
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            mgr.createNotificationChannel(channel)
        }
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Wbtoon Yüzen Çevirici Aktif")
            .setContentText("Tek dokunuşla aktif ekranı Türkçeye çevirir.")
            .setSmallIcon(android.R.drawable.ic_menu_edit)
            .build()
        startForeground(NOTIFICATION_ID, notification)
    }

    private fun attachFloatingViews() {
        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val canvasParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )
        overlayCanvas = TransparentOverlayView(this).also {
            windowManager.addView(it, canvasParams)
        }

        val bubbleParams = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 24
            y = 280
        }

        val trigger = TextView(this).apply {
            text = " WB "
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#E04328"))
            textSize = 14f
            setPadding(24, 18, 24, 18)
        }

        var initialX = 0
        var initialY = 0
        var touchX = 0f
        var touchY = 0f
        trigger.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = bubbleParams.x
                    initialY = bubbleParams.y
                    touchX = event.rawX
                    touchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    bubbleParams.x = initialX + (event.rawX - touchX).toInt()
                    bubbleParams.y = initialY + (event.rawY - touchY).toInt()
                    windowManager.updateViewLayout(trigger, bubbleParams)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (kotlin.math.abs(event.rawX - touchX) < 12f &&
                        kotlin.math.abs(event.rawY - touchY) < 12f
                    ) {
                        onBubbleTappedListener?.invoke()
                    }
                    true
                }
                else -> false
            }
        }
        bubbleView = trigger
        windowManager.addView(trigger, bubbleParams)
    }

    private class TransparentOverlayView(context: Context) : View(context) {
        private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 3f
            color = Color.parseColor("#141413")
        }
        private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 32f
        }
        private var boxes: List<OverlayLayerBox> = emptyList()

        fun setBoxes(items: List<OverlayLayerBox>) {
            boxes = items
            postInvalidate()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            for (box in boxes) {
                val rect = RectF(box.left, box.top, box.left + box.width, box.top + box.height)
                bgPaint.color = runCatching { Color.parseColor(box.bgColorHex) }.getOrDefault(Color.WHITE)
                textPaint.color = runCatching { Color.parseColor(box.textColorHex) }.getOrDefault(Color.BLACK)
                canvas.drawRect(rect, bgPaint)
                canvas.drawRect(rect, borderPaint)
                canvas.drawText(box.text, rect.left + 8f, rect.centerY() + 10f, textPaint)
            }
        }
    }

    companion object {
        private const val CHANNEL_ID = "wbtoon_bubble_overlay"
        private const val NOTIFICATION_ID = 6101
        @Volatile
        var activeInstance: BubbleOverlayService? = null
        @Volatile
        var onBubbleTappedListener: (() -> Unit)? = null
    }
}
