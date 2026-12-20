package com.novavr.app

import android.content.Context
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

data class HandLandmark(val x: Float, val y: Float, val z: Float)
data class Hand(val landmarks: List<HandLandmark>)
data class HandTrackingResult(val hands: List<Hand>)

class HandTracker(
    private val context: Context,
    private val onResult: (HandTrackingResult) -> Unit
) {
    private val executor: ExecutorService = Executors.newSingleThreadExecutor()
    private var landmarker: HandLandmarker? = null

    fun start() {
        if (landmarker != null) return
        val options = HandLandmarker.HandLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath("hand_landmarker.task").build())
            .setRunningMode(RunningMode.IMAGE)
            .setNumHands(2)
            .setMinHandDetectionConfidence(0.5f)
            .setMinHandPresenceConfidence(0.5f)
            .setMinTrackingConfidence(0.5f)
            .build()
        landmarker = HandLandmarker.createFromOptions(context, options)
    }

    fun createImageAnalysis(): ImageAnalysis {
        return ImageAnalysis.Builder()
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .build()
            .also { analysis ->
                analysis.setAnalyzer(executor) { imageProxy -> analyze(imageProxy) }
            }
    }

    private fun analyze(imageProxy: ImageProxy) {
        try {
            val tracker = landmarker ?: return
            val bitmap = imageProxy.toBitmap()
            try {
                val image = BitmapImageBuilder(bitmap)
                    .setRotation(imageProxy.imageInfo.rotationDegrees)
                    .build()
                try {
                    val result = tracker.detect(image)
                    val hands = result.landmarks().map { hand ->
                        Hand(
                            hand.map { landmark ->
                                HandLandmark(landmark.x(), landmark.y(), landmark.z())
                            }
                        )
                    }
                    onResult(HandTrackingResult(hands))
                } finally {
                    image.close()
                }
            } finally {
                bitmap.recycle()
            }
        } finally {
            imageProxy.close()
        }
    }

    fun close() {
        landmarker?.close()
        landmarker = null
        executor.shutdown()
    }
}
