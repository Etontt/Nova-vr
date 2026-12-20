package com.novavr.app

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.activity.ComponentActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import java.util.concurrent.Executor
import kotlin.concurrent.thread

class CaptureController(
    private val activity: ComponentActivity,
    private val previewView: PreviewView,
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

    @Volatile
    private var recording = false

    private val mainExecutor = Executor { command -> activity.runOnUiThread(command) }

    fun startCamera() {
        if (activity.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            onHandStatus("Camera permission required")
            return
        }
        if (cameraProvider != null) return
        try {
            val tracker = HandTracker(activity, onHandResult)
            tracker.start()
            handTracker = tracker
            val future = ProcessCameraProvider.getInstance(activity)
            future.addListener({
                try {
                    val provider = future.get()
                    cameraProvider = provider
                    val preview = Preview.Builder().build()
                    preview.setSurfaceProvider(previewView.surfaceProvider)
                    val analysis = tracker.createImageAnalysis()
                    provider.unbindAll()
                    provider.bindToLifecycle(activity, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                    onHandStatus("Camera ready")
                } catch (error: Exception) {
                    onHandStatus(error.localizedMessage ?: "Camera initialization failed")
                }
            }, mainExecutor)
        } catch (error: Exception) {
            onHandStatus(error.localizedMessage ?: "Camera initialization failed")
        }
    }

    fun stopCamera() {
        cameraProvider?.unbindAll()
        cameraProvider = null
        handTracker?.close()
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
        } catch (error: Exception) {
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
        } catch (_: IllegalStateException) {
        }
        record?.release()
        audioThread?.join(200)
        audioThread = null
        onMicStatus("Microphone off")
    }

    fun close() {
        stopCamera()
        stopMicrophone()
    }
}
