package com.novavr.app

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.ComponentActivity
import androidx.camera.view.PreviewView
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class MainActivity : ComponentActivity() {
    private lateinit var connectionScreen: ScrollView
    private lateinit var vrScreen: FrameLayout
    private lateinit var vrView: VrView
    private lateinit var pcIpInput: EditText
    private lateinit var pcPortInput: EditText
    private lateinit var pairingCodeInput: EditText
    private lateinit var connectButton: Button
    private lateinit var connectionError: TextView
    private lateinit var connectionStatus: TextView
    private lateinit var motionReadout: TextView
    private lateinit var waitingMessage: TextView
    private lateinit var previewView: PreviewView
    private lateinit var handStatus: TextView
    private lateinit var micStatus: TextView
    private lateinit var novaClient: NovaClient
    private lateinit var sensorManager: SensorManager
    private lateinit var captureController: CaptureController
    @Volatile
    private var paired = false
    private var currentOrientation = Orientation(0f, 0f, 0f)
    private var referenceOrientation: Orientation? = null
    private var lastOrientationSent = 0L
    private var lastHandSent = 0L
    private val preferences by lazy { getSharedPreferences("nova-vr", Context.MODE_PRIVATE) }

    private val sensorListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent) {
            if (event.sensor.type != Sensor.TYPE_ROTATION_VECTOR) return
            val rotationMatrix = FloatArray(9)
            SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
            val angles = FloatArray(3)
            SensorManager.getOrientation(rotationMatrix, angles)
            currentOrientation = Orientation(
                normalizeAngle(Math.toDegrees(angles[0].toDouble()).toFloat()),
                clamp(Math.toDegrees(angles[1].toDouble()).toFloat(), -90f, 90f),
                normalizeAngle(Math.toDegrees(angles[2].toDouble()).toFloat())
            )
            vrView.setOrientation(currentOrientation, referenceOrientation)
            motionReadout.text = "${currentOrientation.yaw.toInt()}° / ${currentOrientation.pitch.toInt()}°"
            if (!paired) return
            val now = System.currentTimeMillis()
            if (now - lastOrientationSent >= 100) {
                novaClient.sendOrientation(
                    currentOrientation.yaw,
                    currentOrientation.pitch,
                    currentOrientation.roll
                )
                lastOrientationSent = now
            }
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemBars()
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        buildInterface()
        novaClient = NovaClient(
            onStatus = { status -> runOnUiThread { connectButton.text = status } },
            onPaired = { runOnUiThread { showVr() } },
            onFrame = { data -> receiveFrame(data) },
            onError = { message -> runOnUiThread { showConnection(message) } },
            onDisconnect = { message -> runOnUiThread { showConnection(message) } }
        )
        pcIpInput.setText(preferences.getString("pcIp", ""))
        pcPortInput.setText(preferences.getString("pcPort", "8765"))
        captureController = CaptureController(
            activity = this,
            previewView = previewView,
            onHandResult = { result -> onHandTrackingResult(result) },
            onHandStatus = { status -> runOnUiThread { handStatus.text = status } },
            onMicStatus = { status -> runOnUiThread { micStatus.text = status } },
            onAudio = { data -> novaClient.sendAudio(data) },
            isPaired = { paired }
        )
        ensurePermissions()
    }

    override fun onResume() {
        super.onResume()
        val rotationSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        if (rotationSensor != null) {
            sensorManager.registerListener(sensorListener, rotationSensor, SensorManager.SENSOR_DELAY_GAME)
        }
        if (::captureController.isInitialized) {
            captureController.startCamera()
            captureController.startMicrophone()
        }
    }

    override fun onPause() {
        if (::captureController.isInitialized) {
            captureController.stopCamera()
            captureController.stopMicrophone()
        }
        sensorManager.unregisterListener(sensorListener)
        super.onPause()
    }

    override fun onDestroy() {
        if (::captureController.isInitialized) {
            captureController.close()
        }
        if (::novaClient.isInitialized) {
            novaClient.close()
        }
        super.onDestroy()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            hideSystemBars()
        }
    }

    private fun connect() {
        val ip = pcIpInput.text.toString().trim()
        val port = pcPortInput.text.toString().toIntOrNull()
        val code = pairingCodeInput.text.toString().trim()
        if (ip.isBlank() || ip.any { it.isWhitespace() } || ip.contains('/')) {
            connectionError.text = "Enter a valid PC IP address."
            return
        }
        if (port == null || port !in 1024..65535) {
            connectionError.text = "Enter a port between 1024 and 65535."
            return
        }
        if (!Regex("^[0-9]{6}$").matches(code)) {
            connectionError.text = "Enter the 6-digit pairing code from your PC."
            return
        }
        preferences.edit()
            .putString("pcIp", ip)
            .putString("pcPort", port.toString())
            .apply()
        connectionError.text = ""
        connectButton.isEnabled = false
        connectButton.text = "Connecting..."
        referenceOrientation = null
        novaClient.connect(ip, port, code)
    }

    private fun disconnect() {
        novaClient.disconnect()
        showConnection("")
    }

    private fun showVr() {
        paired = true
        captureController.startMicrophone()
        connectionScreen.visibility = View.GONE
        vrScreen.visibility = View.VISIBLE
        connectionStatus.text = "Connected"
        waitingMessage.visibility = View.VISIBLE
    }

    private fun showConnection(message: String) {
        paired = false
        captureController.stopMicrophone()
        vrScreen.visibility = View.GONE
        connectionScreen.visibility = View.VISIBLE
        connectionError.text = message
        connectButton.isEnabled = true
        connectButton.text = "Connect to PC"
        vrView.clearFrame()
        waitingMessage.visibility = View.VISIBLE
    }

    private fun receiveFrame(data: ByteArray) {
        val bitmap = BitmapFactory.decodeByteArray(data, 0, data.size)
        if (bitmap == null) {
            runOnUiThread {
                waitingMessage.text = "Invalid video frame"
                waitingMessage.visibility = View.VISIBLE
            }
            return
        }
        runOnUiThread {
            vrView.setFrame(bitmap)
            waitingMessage.visibility = View.GONE
        }
    }

    private fun ensurePermissions() {
        val required = mutableListOf<String>()
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            required.add(Manifest.permission.CAMERA)
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            required.add(Manifest.permission.RECORD_AUDIO)
        }
        if (required.isNotEmpty()) {
            requestPermissions(required.toTypedArray(), REQUEST_CAPTURE_PERMISSIONS)
            return
        }
        captureController.startCamera()
        captureController.startMicrophone()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQUEST_CAPTURE_PERMISSIONS) return
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            captureController.startCamera()
        } else {
            handStatus.text = "Camera permission denied"
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            captureController.startMicrophone()
        } else {
            micStatus.text = "Microphone permission denied"
        }
    }

    private fun onHandTrackingResult(result: HandTrackingResult) {
        runOnUiThread {
            handStatus.text = if (result.hands.isEmpty()) {
                "No hands detected"
            } else {
                "${result.hands.size} hand(s) detected"
            }
        }
        val now = System.currentTimeMillis()
        if (paired && now - lastHandSent >= 100) {
            novaClient.sendHandTracking(result.hands)
            lastHandSent = now
        }
    }

    private fun buildInterface() {
        val root = FrameLayout(this)
        root.setBackgroundColor(Color.rgb(5, 8, 16))

        connectionScreen = ScrollView(this)
        connectionScreen.setBackgroundColor(Color.rgb(7, 11, 20))
        connectionScreen.setFillViewport(true)
        val connectionLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(28), dp(24), dp(24))
        }
        connectionScreen.addView(
            connectionLayout,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        root.addView(
            connectionScreen,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
        buildConnectionContent(connectionLayout)

        vrScreen = FrameLayout(this)
        vrScreen.setBackgroundColor(Color.BLACK)
        vrView = VrView(this)
        vrScreen.addView(
            vrView,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
        buildVrOverlay()
        vrScreen.visibility = View.GONE
        root.addView(
            vrScreen,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
        setContentView(root)
    }

    private fun buildConnectionContent(parent: LinearLayout) {
        val brandRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val brandMark = makeText("N", 24f, Color.WHITE, true).apply {
            background = roundedGradient(Color.rgb(139, 92, 246), Color.rgb(76, 29, 149), 14)
            gravity = Gravity.CENTER
        }
        brandRow.addView(brandMark, LinearLayout.LayoutParams(dp(48), dp(48)))
        val brandText = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        brandText.addView(
            makeText("Nova VR", 20f, Color.WHITE, true),
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        brandText.addView(
            makeText("ANDROID VR CLIENT", 10f, Color.rgb(139, 155, 180), true),
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        brandRow.addView(
            brandText,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { leftMargin = dp(12) }
        )
        parent.addView(
            brandRow,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )

        addText(parent, "SAME-WI-FI VR", 10f, Color.rgb(139, 155, 180), true, 28)
        addText(parent, "Your phone. Your personal Nova world.", 28f, Color.WHITE, true, 8)
        addText(
            parent,
            "Start Nova VR on your PC, then enter its connection details below.",
            14f,
            Color.rgb(148, 163, 184),
            false,
            10
        )

        pcIpInput = makeInput("PC IP address", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        parent.addView(
            pcIpInput,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(24) }
        )

        val inputRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        pcPortInput = makeInput("Port", InputType.TYPE_CLASS_NUMBER)
        pairingCodeInput = makeInput("Pairing code", InputType.TYPE_CLASS_NUMBER)
        inputRow.addView(
            pcPortInput,
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 0.8f)
        )
        inputRow.addView(
            pairingCodeInput,
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.2f)
                .apply { leftMargin = dp(12) }
        )
        parent.addView(
            inputRow,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(14) }
        )

        connectButton = makeButton("Connect to PC")
        connectButton.setOnClickListener { connect() }
        parent.addView(
            connectButton,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(18) }
        )

        connectionError = makeText("", 12f, Color.rgb(251, 113, 133))
        parent.addView(
            connectionError,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(10) }
        )
        addText(
            parent,
            "Keep Nova VR open on your PC. Both devices must use the same Wi-Fi.",
            12f,
            Color.rgb(127, 141, 163),
            false,
            18
        )
        addText(parent, "HAND TRACKING & MICROPHONE", 10f, Color.rgb(139, 155, 180), true, 24)
        previewView = PreviewView(this)
        parent.addView(
            previewView,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(180))
                .apply { topMargin = dp(8) }
        )
        handStatus = makeText("Camera off", 12f, Color.rgb(148, 163, 184))
        parent.addView(
            handStatus,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(8) }
        )
        micStatus = makeText("Microphone off", 12f, Color.rgb(148, 163, 184))
        parent.addView(
            micStatus,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(4) }
        )
    }

    private fun buildVrOverlay() {
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(20), dp(16), dp(20), dp(16))
            setBackgroundColor(Color.argb(140, 0, 0, 0))
        }
        topBar.addView(
            makeText("NOVA VR", 13f, Color.WHITE, true),
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        )
        connectionStatus = makeText("Connecting", 11f, Color.rgb(219, 234, 254)).apply {
            background = roundedSolid(Color.argb(150, 3, 7, 18), Color.argb(60, 255, 255, 255), 20)
            setPadding(dp(12), dp(7), dp(12), dp(7))
        }
        topBar.addView(
            connectionStatus,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        vrScreen.addView(
            topBar,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            )
        )

        val bottomBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(20), dp(24), dp(20), dp(18))
            setBackgroundColor(Color.argb(140, 0, 0, 0))
        }
        motionReadout = makeText("Center", 11f, Color.rgb(203, 213, 225))
        bottomBar.addView(
            motionReadout,
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        )
        val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val recenterButton = makeButton("Recenter", false)
        recenterButton.setOnClickListener {
            referenceOrientation = currentOrientation
            vrView.recenter()
            motionReadout.text = "Center"
        }
        val disconnectButton = makeButton("Exit VR", false)
        disconnectButton.setOnClickListener { disconnect() }
        actions.addView(
            recenterButton,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        actions.addView(
            disconnectButton,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { leftMargin = dp(10) }
        )
        bottomBar.addView(
            actions,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        )
        vrScreen.addView(
            bottomBar,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            )
        )

        waitingMessage = makeText("Waiting for the PC scene...", 12f, Color.rgb(203, 213, 225)).apply {
            background = roundedSolid(Color.argb(180, 3, 7, 18), Color.argb(40, 255, 255, 255), 20)
            setPadding(dp(16), dp(10), dp(16), dp(10))
        }
        vrScreen.addView(
            waitingMessage,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        )
    }

    private fun makeText(value: String, size: Float, color: Int, bold: Boolean = false): TextView {
        return TextView(this).apply {
            text = value
            textSize = size
            setTextColor(color)
            if (bold) setTypeface(Typeface.DEFAULT_BOLD)
        }
    }

    private fun addText(
        parent: LinearLayout,
        value: String,
        size: Float,
        color: Int,
        bold: Boolean = false,
        marginTop: Int = 0
    ) {
        parent.addView(
            makeText(value, size, color, bold),
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(marginTop) }
        )
    }

    private fun makeInput(hintValue: String, inputTypeValue: Int): EditText {
        return EditText(this).apply {
            hint = hintValue
            inputType = inputTypeValue
            setSingleLine(true)
            textSize = 16f
            setTextColor(Color.rgb(241, 245, 249))
            setHintTextColor(Color.rgb(127, 141, 163))
            background = roundedSolid(Color.rgb(8, 15, 29), Color.rgb(42, 56, 82), 11)
            setPadding(dp(14), dp(12), dp(14), dp(12))
        }
    }

    private fun makeButton(label: String, primary: Boolean = true): Button {
        return Button(this).apply {
            text = label
            setAllCaps(false)
            textSize = 15f
            setTextColor(Color.WHITE)
            background = if (primary) {
                roundedGradient(Color.rgb(139, 92, 246), Color.rgb(109, 40, 217), 12)
            } else {
                roundedSolid(Color.argb(180, 8, 15, 29), Color.argb(70, 255, 255, 255), 10)
            }
            setPadding(dp(16), dp(12), dp(16), dp(12))
        }
    }

    private fun roundedGradient(startColor: Int, endColor: Int, radius: Int): GradientDrawable {
        return GradientDrawable().apply {
            orientation = GradientDrawable.Orientation.TL_BR
            setColors(intArrayOf(startColor, endColor))
            cornerRadius = dp(radius).toFloat()
        }
    }

    private fun roundedSolid(fillColor: Int, strokeColor: Int, radius: Int): GradientDrawable {
        return GradientDrawable().apply {
            setColor(fillColor)
            cornerRadius = dp(radius).toFloat()
            setStroke(dp(1), strokeColor)
        }
    }

    private fun dp(value: Int): Int {
        return (value * resources.displayMetrics.density).toInt()
    }

    private fun hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.insetsController?.systemBarsBehavior =
                WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            window.insetsController?.hide(WindowInsets.Type.systemBars())
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                )
        }
    }

    private companion object {
        const val REQUEST_CAPTURE_PERMISSIONS = 1001
    }
}
