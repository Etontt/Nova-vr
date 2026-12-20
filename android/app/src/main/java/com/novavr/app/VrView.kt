package com.novavr.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.view.View

data class Orientation(val yaw: Float, val pitch: Float, val roll: Float)

fun normalizeAngle(value: Float): Float {
    return ((value + 180f) % 360f + 360f) % 360f - 180f
}

fun clamp(value: Float, minimum: Float, maximum: Float): Float {
    return minOf(maximum, maxOf(minimum, value))
}

class VrView(context: Context) : View(context) {
    private var frame: Bitmap? = null
    private var sideBySide = false
    private var orientation = Orientation(0f, 0f, 0f)
    private var referenceOrientation = Orientation(0f, 0f, 0f)
    private val bitmapPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val dividerPaint = Paint().apply {
        color = Color.argb(30, 255, 255, 255)
        strokeWidth = 2f
    }

    fun setFrame(bitmap: Bitmap) {
        val previous = frame
        frame = bitmap
        previous?.recycle()
        invalidate()
    }

    fun clearFrame() {
        frame?.recycle()
        frame = null
        invalidate()
    }

    fun setSideBySide(enabled: Boolean) {
        if (sideBySide == enabled) return
        sideBySide = enabled
        invalidate()
    }

    fun setOrientation(current: Orientation, reference: Orientation?) {
        orientation = current
        referenceOrientation = reference ?: current
        invalidate()
    }

    fun recenter() {
        referenceOrientation = orientation
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        canvas.drawColor(Color.BLACK)
        val bitmap = frame ?: return
        val halfWidth = width / 2f
        val yawDelta = normalizeAngle(orientation.yaw - referenceOrientation.yaw)
        val pitchDelta = clamp(orientation.pitch - referenceOrientation.pitch, -90f, 90f)
        val yawOffset = (yawDelta / 180f) * width * 0.35f
        val pitchOffset = (pitchDelta / 90f) * height * 0.35f

        drawEye(canvas, bitmap, 0, halfWidth, yawOffset, pitchOffset)
        drawEye(canvas, bitmap, 1, halfWidth, yawOffset, pitchOffset)
        canvas.drawLine(halfWidth, 0f, halfWidth, height.toFloat(), dividerPaint)
    }

    private fun drawEye(
        canvas: Canvas,
        bitmap: Bitmap,
        eye: Int,
        halfWidth: Float,
        yawOffset: Float,
        pitchOffset: Float
    ) {
        val source = if (sideBySide && bitmap.width >= 2) {
            val eyeWidth = bitmap.width / 2
            Rect(eye * eyeWidth, 0, (eye + 1) * eyeWidth, bitmap.height)
        } else {
            null
        }
        val sourceWidth = source?.width() ?: bitmap.width
        val sourceHeight = source?.height() ?: bitmap.height
        val zoom = 1.18f
        val scale = maxOf(
            (halfWidth * zoom) / sourceWidth,
            (height * zoom) / sourceHeight
        )
        val drawWidth = sourceWidth * scale
        val drawHeight = sourceHeight * scale
        val parallax = if (eye == 0) -4f else 4f
        val left = eye * halfWidth + (halfWidth - drawWidth) / 2f - yawOffset + parallax
        val top = (height - drawHeight) / 2f - pitchOffset
        val save = canvas.save()
        canvas.clipRect(eye * halfWidth, 0f, (eye + 1) * halfWidth, height.toFloat())
        canvas.drawBitmap(bitmap, source, RectF(left, top, left + drawWidth, top + drawHeight), bitmapPaint)
        canvas.restoreToCount(save)
    }

    override fun onDetachedFromWindow() {
        clearFrame()
        super.onDetachedFromWindow()
    }
}
