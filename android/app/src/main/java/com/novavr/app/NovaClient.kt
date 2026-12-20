package com.novavr.app

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class NovaClient(
    private val onStatus: (String) -> Unit,
    private val onPaired: () -> Unit,
    private val onFrame: (ByteArray) -> Unit,
    private val onLayout: (Boolean) -> Unit,
    private val onError: (String) -> Unit,
    private val onDisconnect: (String) -> Unit
) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .pingInterval(30, TimeUnit.SECONDS)
        .build()
    private var socket: WebSocket? = null
    private var generation = 0
    private var failed = false

    fun connect(ip: String, port: Int, code: String) {
        val current = ++generation
        failed = false
        socket?.cancel()
        val request = Request.Builder().url("ws://$ip:$port/ws").build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (current != generation) return
                onStatus("Pairing")
                val message = JSONObject()
                    .put("type", "pair")
                    .put("code", code)
                    .put("deviceName", "Android Phone")
                webSocket.send(message.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (current != generation) return
                try {
                    val message = JSONObject(text)
                    when (message.optString("type")) {
                        "paired" -> onPaired()
                        "video-layout" -> onLayout(message.optBoolean("sideBySide", false))
                        "error" -> {
                            failed = true
                            onError(message.optString("message", "The PC rejected the connection."))
                        }
                    }
                } catch (_: Exception) {
                }
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                if (current == generation && !failed) {
                    onFrame(bytes.toByteArray())
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (current == generation && !failed) {
                    onDisconnect(reason.ifBlank { "Disconnected from the PC." })
                }
            }

            override fun onFailure(webSocket: WebSocket, error: Throwable, response: Response?) {
                if (current == generation && !failed) {
                    failed = true
                    onError(error.localizedMessage ?: "Could not reach the PC. Check the IP, port, and Wi-Fi.")
                }
            }
        })
    }

    fun sendOrientation(yaw: Float, pitch: Float, roll: Float) {
        socket?.send(
            JSONObject()
                .put("type", "orientation")
                .put("yaw", yaw.toDouble())
                .put("pitch", pitch.toDouble())
                .put("roll", roll.toDouble())
                .toString()
        )
    }

    fun sendAudio(data: ByteArray) {
        socket?.send(ByteString.of(*data))
    }

    fun sendHandTracking(hands: List<Hand>) {
        val handsJson = JSONArray()
        for (hand in hands) {
            val landmarksJson = JSONArray()
            for (landmark in hand.landmarks) {
                landmarksJson.put(
                    JSONObject()
                        .put("x", landmark.x.toDouble())
                        .put("y", landmark.y.toDouble())
                        .put("z", landmark.z.toDouble())
                )
            }
            handsJson.put(JSONObject().put("landmarks", landmarksJson))
        }
        socket?.send(
            JSONObject()
                .put("type", "hand")
                .put("hands", handsJson)
                .toString()
        )
    }

    fun disconnect() {
        generation += 1
        socket?.cancel()
        socket = null
    }

    fun close() {
        disconnect()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }
}
