package com.novavr.app

import org.junit.Assert.assertEquals
import org.junit.Test

class LensDistortionTest {
    @Test
    fun centerRemainsFixed() {
        val center = LensPoint(100f, 200f)
        val result = LensDistortion.distort(center, center, 50f, 100f, 0.22f)
        assertEquals(center.x, result.x, 0.0001f)
        assertEquals(center.y, result.y, 0.0001f)
    }

    @Test
    fun edgesExpandWithRadialDistance() {
        val result = LensDistortion.distort(
            LensPoint(150f, 200f),
            LensPoint(100f, 200f),
            50f,
            100f,
            0.5f
        )
        assertEquals(175f, result.x, 0.0001f)
        assertEquals(200f, result.y, 0.0001f)
    }

    @Test
    fun distortionIsSymmetric() {
        val center = LensPoint(100f, 200f)
        val left = LensDistortion.distort(LensPoint(50f, 200f), center, 50f, 100f, 0.22f)
        val right = LensDistortion.distort(LensPoint(150f, 200f), center, 50f, 100f, 0.22f)
        assertEquals(left.x, 200f - right.x, 0.0001f)
        assertEquals(left.y, right.y, 0.0001f)
    }

    @Test
    fun zeroStrengthPreservesPoints() {
        val point = LensPoint(175f, 250f)
        val result = LensDistortion.distort(point, LensPoint(100f, 200f), 50f, 100f, 0f)
        assertEquals(point.x, result.x, 0.0001f)
        assertEquals(point.y, result.y, 0.0001f)
    }
}
