const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const tasksVision = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const runtime = path.join(root, 'src', 'webcam', 'runtime');

if (!fs.existsSync(path.join(tasksVision, 'vision_bundle.mjs'))) {
  throw new Error('MediaPipe Tasks Vision is missing. Run npm ci first.');
}

fs.rmSync(runtime, { recursive: true, force: true });
fs.mkdirSync(path.join(runtime, 'wasm'), { recursive: true });
fs.mkdirSync(path.join(runtime, 'models'), { recursive: true });
fs.copyFileSync(path.join(tasksVision, 'vision_bundle.mjs'), path.join(runtime, 'vision_bundle.mjs'));
fs.cpSync(path.join(tasksVision, 'wasm'), path.join(runtime, 'wasm'), { recursive: true });
fs.copyFileSync(
  path.join(root, 'src', 'webcam', 'models', 'face_landmarker.task'),
  path.join(runtime, 'models', 'face_landmarker.task')
);
fs.copyFileSync(
  path.join(root, 'android', 'app', 'src', 'main', 'assets', 'hand_landmarker.task'),
  path.join(runtime, 'models', 'hand_landmarker.task')
);
