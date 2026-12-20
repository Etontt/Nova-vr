import { FaceLandmarker, FilesetResolver, HandLandmarker } from './runtime/vision_bundle.mjs';

const video = document.getElementById('webcam');
const statusElement = document.getElementById('status');
let faceLandmarker = null;
let handLandmarker = null;
let stream = null;
let timer = null;
let running = false;
let processing = false;
let timestamp = 0;
let generation = 0;

function sendStatus(message) {
  statusElement.textContent = message;
  window.novaWebcamAPI?.sendStatus(message);
}

async function createLandmarkers() {
  const fileset = await FilesetResolver.forVisionTasks('./runtime/wasm');
  faceLandmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: './runtime/models/face_landmarker.task',
      delegate: 'CPU'
    },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFacialTransformationMatrixes: true
  });
  handLandmarker = await HandLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: './runtime/models/hand_landmarker.task',
      delegate: 'CPU'
    },
    runningMode: 'VIDEO',
    numHands: 2
  });
}

async function processFrame() {
  if (!running || processing || video.readyState < 2 || !faceLandmarker || !handLandmarker) {
    return;
  }
  processing = true;
  timestamp += 100;
  try {
    const faceResult = faceLandmarker.detectForVideo(video, timestamp);
    const facePose = window.NovaTracking.faceToPose(faceResult);
    if (facePose) {
      window.novaWebcamAPI?.sendPose({ kind: 'hmd', ...facePose });
    }

    const handResult = handLandmarker.detectForVideo(video, timestamp);
    const assigned = new Set();
    handResult.hands.forEach((landmarks, index) => {
      const category = handResult.handedness?.[index]?.[0]?.categoryName;
      const kind = category === 'Left' ? 'left' : category === 'Right' ? 'right' : index === 0 ? 'left' : 'right';
      if (assigned.has(kind)) {
        return;
      }
      assigned.add(kind);
      const pose = window.NovaTracking.handToPose(landmarks, handResult.worldLandmarks?.[index]);
      if (pose) {
        window.novaWebcamAPI?.sendPose({ kind, ...pose });
      }
    });
  } catch (error) {
    sendStatus(`Tracking error: ${error.message}`);
  } finally {
    processing = false;
  }
}

async function start() {
  if (running) {
    return;
  }
  const current = ++generation;
  running = true;
  sendStatus('Requesting webcam access');
  try {
    const mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        facingMode: 'user'
      }
    });
    if (current !== generation || !running) {
      mediaStream.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = mediaStream;
    video.srcObject = stream;
    await video.play();
    if (current !== generation || !running) {
      return;
    }
    sendStatus('Loading webcam tracking models');
    if (!faceLandmarker || !handLandmarker) {
      await createLandmarkers();
    }
    if (current !== generation || !running) {
      return;
    }
    sendStatus('Webcam 6DoF active');
    timer = setInterval(processFrame, 100);
  } catch (error) {
    if (current === generation) {
      running = false;
      sendStatus(`Webcam unavailable: ${error.message}`);
    }
  }
}

function stop() {
  generation += 1;
  running = false;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  sendStatus('Webcam idle');
}

window.novaWebcamAPI?.onCommand((command) => {
  if (command.action === 'start') {
    start();
  } else if (command.action === 'stop') {
    stop();
  }
});

window.addEventListener('beforeunload', stop);
sendStatus('Webcam idle');
