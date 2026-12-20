# Nova VR

Nova VR is a separate Android phone app and Windows PC companion for a SteamVR-style, same-Wi-Fi VR prototype. The PC app streams a built-in animated Nova scene to the phone. The phone renders a stereo view and sends device orientation back to the PC.

This is not an official SteamVR driver and does not stream SteamVR games yet. Valve SteamVR does not natively support Android phones as VR headsets; SteamVR phone streaming requires a third-party OpenVR driver or a custom driver.

## Features

- Polished dark PC dashboard with a live scene preview
- Separate Android APK and Windows EXE builds
- Same-Wi-Fi WebSocket streaming
- Six-digit pairing code for each PC server session
- Stereo phone rendering with orientation-based viewing
- Phone recentering and disconnect controls
- PC connection, device, FPS, and orientation readouts
- Camera hand tracking with landmarks streamed to the PC
- Microphone PCM audio streamed to the PC after pairing

## Project structure

- `electron/`: Windows PC application and local streaming server
- `src/renderer/`: PC dashboard
- `src/scene/`: animated scene streamed to the phone
- `android/`: native Kotlin Android client with camera hand tracking, microphone capture, WebSocket streaming, and stereo rendering
- `tests/`: loopback-only server tests
- `.github/workflows/`: APK and EXE build jobs

## Run the PC app

Requirements: Node.js 22 and npm.

```bash
npm ci
npm start
```

The PC dashboard shows the LAN IP addresses, port, pairing code, connected phones, FPS, and phone orientation. Keep the app open while using the phone.

## Run the Android app

Open the `android/` directory in Android Studio with JDK 17 and Android SDK 35 installed, then run the `app` configuration on a phone. You can also build from a configured Android environment:

```bash
cd android
./gradlew assembleDebug
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

## Use Nova VR

1. Connect the PC and Android phone to the same private Wi-Fi network.
2. Start Nova VR on the PC and note its IP address and pairing code.
3. Open Nova VR on the phone.
4. Enter the PC IP address, port `8765`, and the six-digit pairing code.
5. Tap **Connect to PC**. Allow the Windows firewall prompt only for private networks if Windows asks.
6. Move the phone to look around. Use **Recenter** to reset the viewing direction.
7. Allow camera and microphone access when Android asks. Hand landmarks appear in the PC capture panel.
8. Click **Enable PC audio** in the PC dashboard to hear microphone audio from the paired phone.

If the firewall blocks the connection, allow Nova VR on private networks only. Do not expose the PC server to the public internet.

## Build the Windows EXE

On Windows, with Node.js 22 installed:

```bash
npm ci
npm run dist
```

The installer is written to `dist-windows/Nova-VR-Setup-1.0.0.exe`.

## Custom OpenVR driver (experimental)

The `steamvr-driver/` directory contains a Windows OpenVR HMD driver built against Valve's official OpenVR SDK. It receives phone orientation over loopback UDP and exposes a desktop display for Nova VR color capture.

CI builds and packages the driver as `nova-vr-openvr-driver.zip`, embeds it in the Windows app package, and includes it in the Android APK assets. The driver DLL only runs on Windows and must be registered there. To install it manually:

1. Extract the driver ZIP.
2. Open SteamVR's `bin\win64` directory and run `vrpathreg.exe adddriver <extracted-path>\nova_vr`.
3. Restart SteamVR and select the **Nova VR OpenVR HMD**.
4. In the Nova VR PC app, enable **Use SteamVR display**, then connect the phone.

This driver is experimental, is not official Valve software, and must be tested on your SteamVR PC.

## Webcam 6DoF (experimental)

Enable **Use SteamVR display**, then enable **Enable webcam 6DoF** in the PC dashboard. The PC webcam uses MediaPipe face landmarks for an experimental HMD position/rotation and hand landmarks for left/right controller poses. Camera access starts only after you enable the toggle, and pose packets stay on loopback.

Webcam tracking is approximate and depends on lighting, camera placement, and keeping your face and hands visible. It is not a substitute for precision inside-out tracking. The face and hand models are MediaPipe models distributed under Apache-2.0; the PC runtime is packaged locally and does not require a CDN.

## CI artifacts

The GitHub Actions workflow builds both variants:

- `nova-vr-android-apk`: debug Android APK
- `nova-vr-windows-exe`: Windows NSIS installer
- `nova-vr-openvr-driver`: experimental custom OpenVR driver ZIP

For pull requests, download the artifacts from the workflow run's **Artifacts** section. After a push to `main`, the release job creates or updates the versioned GitHub Release—currently `v1.0.0`—and attaches both the APK and EXE.

## Verification

```bash
npm run prepare:webcam
npm run check
npm test
```

The server tests bind only to `127.0.0.1`.
