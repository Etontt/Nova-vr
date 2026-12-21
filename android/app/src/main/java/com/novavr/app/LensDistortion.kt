package com.novavr.app

data class LensPoint(val x: Float, val y: Float)

internal object LensDistortion {
    fun distort(
        point: LensPoint,
        center: LensPoint,
        radiusX: Float,
        radiusY: Float,
        strength: Float
    ): LensPoint {
        val safeRadiusX = maxOf(radiusX, 0.0001f)
        val safeRadiusY = maxOf(radiusY, 0.0001f)
        val normalizedX = (point.x - center.x) / safeRadiusX
        val normalizedY = (point.y - center.y) / safeRadiusY
        val radiusSquared = normalizedX * normalizedX + normalizedY * normalizedY
        val scale = 1f + maxOf(strength, 0f) * radiusSquared
        return LensPoint(
            center.x + (point.x - center.x) * scale,
            center.y + (point.y - center.y) * scale
        )
    }
}
