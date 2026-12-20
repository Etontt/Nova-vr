package com.novavr.app

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.activity.ComponentActivity
import androidx.camera.core.CameraSelector
import androidx.camera.lifecycle.ProcessCameraProvider
import java.util.concurrent.Executor
import kotlin.concurrent.thread

class CaptureController(
    private val activity: ComponentActivity,
    private val onHandResult: (HandTrackingResult) -> Unit,
    private val onHandStatus: (String) -> Unit,
    private val onMicStatus: (String) -> Unit,
    private val onAudio: (ByteArray) -> Unit,
    private val isPaired: () -> Boolean
) {
    private var handTracker: HandTracker? = null
    private var cameraProvider: ProcessCameraProvider? = null
    private var audioRecord: AudioRecord? = null
    private var audioThread: Thread? = null
    private var cameraGeneration = 0
    private var cameraStarting = false

    @Volatile
    private var recording = false

    private val mainExecutor = Executor { command -> activity.runOnUiThread(command) }

    fun startCamera() {
        if (activity.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            onHandStatus("Camera permission required")
            return
        }
        if (cameraProvider != null || cameraStarting) return
        cameraStarting = true
        val generation = ++cameraGeneration
        try {
            val tracker = HandTracker(activity, onHandResult)
            handTracker = tracker
            tracker.start()
            val future = ProcessCameraProvider.getInstance(activity)
            future.addListener({
                if (generation != cameraGeneration) {
                    runCatching { tracker.close() }
                    cameraStarting = false
                    return@addListener
                }
                try {
                    val provider = future.get()
                    cameraProvider = provider
                    val analysis = tracker.createImageAnalysis()
                    provider.unbindAll()
                    provider.bindToLifecycle(activity, CameraSelector.DEFAULT_BACK_CAMERA, analysis)
                    onHandStatus("Camera ready")
                } catch (error: Throwable) {
                    onHandStatus(error.localizedMessage ?: "Camera initialization failed")
                } finally {
                    cameraStarting = false
                }
            }, mainExecutor)
        } catch (error: Throwable) {
            cameraStarting = false
            runCatching { handTracker?.close() }
            handTracker = null
            onHandStatus(error.localizedMessage ?: "Camera initialization failed")
        }
    }

    fun stopCamera() {
        cameraGeneration += 1
        cameraStarting = false
        try {
            cameraProvider?.unbindAll()
        } catch (_: Throwable) {
        }
        cameraProvider = null
        try {
            handTracker?.close()
        } catch (_: Throwable) {
        }
        handTracker = null
        onHandStatus("Camera off")
    }

    fun startMicrophone() {
        if (!isPaired() || audioRecord != null) return
        if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            onMicStatus("Microphone permission required")
            return
        }
        val sampleRate = 16000
        val minimumBuffer = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        val record = AudioRecord(
            MediaRecorder.AudioSource.MIC,
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            maxOf(minimumBuffer, 3200)
        )
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            onMicStatus("Microphone initialization failed")
            return
        }
        try {
            record.startRecording()
            audioRecord = record
            recording = true
            onMicStatus("Microphone live")
            audioThread = thread {
                val buffer = ByteArray(1600)
                while (recording) {
                    val read = record.read(buffer, 0, buffer.size)
                    if (read > 0 && isPaired()) {
                        onAudio(buffer.copyOf(read))
                    }
                }
            }
        } catch (error: Throwable) {
            recording = false
            record.release()
            audioRecord = null
            onMicStatus(error.localizedMessage ?: "Microphone failed to start")
        }
    }

    fun stopMicrophone() {
        recording = false
        val record = audioRecord
        audioRecord = null
        try {
            record?.stop()
        } catch (_: Throwable) {
        }
        try {
            record?.release()
        } catch (_: Throwable) {
        }
        try {
            audioThread?.join(200)
        } catch (_: Throwable) {
        }
        audioThread = null
        onMicStatus("Microphone off")
    }

    fun close() {
        stopCamera()
        stopMicrophone()
    }
}
