const elements = {
  connectionScreen: document.getElementById('connection-screen'),
  vrScreen: document.getElementById('vr-screen'),
  form: document.getElementById('connection-form'),
  pcIp: document.getElementById('pc-ip'),
  pcPort: document.getElementById('pc-port'),
  pairingCode: document.getElementById('pairing-code'),
  connectButton: document.getElementById('connect-button'),
  connectionError: document.getElementById('connection-error'),
  canvas: document.getElementById('vr-canvas'),
  connectionStatus: document.getElementById('connection-status'),
  fps: document.getElementById('fps'),
  orientation: document.getElementById('orientation'),
  recenter: document.getElementById('recenter-button'),
  disconnect: document.getElementById('disconnect-button'),
  waiting: document.getElementById('waiting-message')
};

const context = elements.canvas.getContext('2d');
let socket = null;
let paired = false;
let manuallyDisconnected = false;
let currentBitmap = null;
let frameQueue = Promise.resolve();
let orientation = { yaw: 0, pitch: 0, roll: 0 };
let referenceOrientation = null;
let lastOrientationSent = 0;
let framesSinceSample = 0;
let lastFpsSample = performance.now();
let viewWidth = 1;
let viewHeight = 1;

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeAngle(value) {
  return ((value + 180) % 360 + 360) % 360 - 180;
}

function setConnectionStatus(text, connected = false) {
  elements.connectionStatus.textContent = text;
  elements.connectionStatus.classList.toggle('connected', connected);
}

function showConnection(message = '') {
  paired = false;
  elements.vrScreen.hidden = true;
  elements.connectionScreen.hidden = false;
  elements.connectionError.textContent = message;
  elements.connectButton.disabled = false;
  elements.connectButton.textContent = 'Connect to PC';
}

function showVr() {
  elements.connectionScreen.hidden = true;
  elements.vrScreen.hidden = false;
  setConnectionStatus('Connected', true);
  resizeCanvas();
}

function resizeCanvas() {
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
  viewWidth = Math.max(1, window.innerWidth);
  viewHeight = Math.max(1, window.innerHeight);
  elements.canvas.width = Math.round(viewWidth * ratio);
  elements.canvas.height = Math.round(viewHeight * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawFrame();
}

function drawEye(bitmap, eye, halfWidth, yawOffset, pitchOffset) {
  const zoom = 1.18;
  const scale = Math.max(
    (halfWidth * zoom) / bitmap.width,
    (viewHeight * zoom) / bitmap.height
  );
  const drawWidth = bitmap.width * scale;
  const drawHeight = bitmap.height * scale;
  const parallax = eye === 0 ? -4 : 4;
  const x = eye * halfWidth + (halfWidth - drawWidth) / 2 - yawOffset + parallax;
  const y = (viewHeight - drawHeight) / 2 - pitchOffset;

  context.save();
  context.beginPath();
  context.rect(eye * halfWidth, 0, halfWidth, viewHeight);
  context.clip();
  context.drawImage(bitmap, x, y, drawWidth, drawHeight);
  context.restore();
}

function drawFrame() {
  context.fillStyle = '#000000';
  context.fillRect(0, 0, viewWidth, viewHeight);
  if (!currentBitmap) {
    return;
  }

  const halfWidth = viewWidth / 2;
  const reference = referenceOrientation ?? orientation;
  const yawDelta = normalizeAngle(orientation.yaw - reference.yaw);
  const pitchDelta = clamp(orientation.pitch - reference.pitch, -90, 90);
  const yawOffset = (yawDelta / 180) * viewWidth * 0.35;
  const pitchOffset = (pitchDelta / 90) * viewHeight * 0.35;

  drawEye(currentBitmap, 0, halfWidth, yawOffset, pitchOffset);
  drawEye(currentBitmap, 1, halfWidth, yawOffset, pitchOffset);

  context.fillStyle = 'rgba(255, 255, 255, 0.08)';
  context.fillRect(halfWidth - 1, 0, 2, viewHeight);
}

async function receiveFrame(data) {
  const blob = new Blob([data], { type: 'image/jpeg' });
  const bitmap = await createImageBitmap(blob);
  if (currentBitmap) {
    currentBitmap.close();
  }
  currentBitmap = bitmap;
  elements.waiting.hidden = true;
  framesSinceSample += 1;

  const now = performance.now();
  const elapsed = now - lastFpsSample;
  if (elapsed >= 1000) {
    const fps = Math.round((framesSinceSample * 1000) / elapsed);
    elements.fps.textContent = `${fps} FPS`;
    framesSinceSample = 0;
    lastFpsSample = now;
  }
  drawFrame();
}

function handleMessage(event) {
  if (typeof event.data === 'string') {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message.type === 'paired') {
      paired = true;
      showVr();
    } else if (message.type === 'error') {
      showConnection(message.message || 'The PC rejected the connection.');
    }
    return;
  }

  if (!paired) {
    return;
  }
  frameQueue = frameQueue
    .then(() => receiveFrame(event.data))
    .catch(() => {});
}

function connect(event) {
  event.preventDefault();
  const ip = elements.pcIp.value.trim();
  const port = Number(elements.pcPort.value);
  const code = elements.pairingCode.value.trim();

  if (!ip || /\s/.test(ip) || ip.includes('/')) {
    elements.connectionError.textContent = 'Enter a valid PC IP address.';
    return;
  }
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    elements.connectionError.textContent = 'Enter a port between 1024 and 65535.';
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    elements.connectionError.textContent = 'Enter the 6-digit pairing code from your PC.';
    return;
  }

  if (socket) {
    manuallyDisconnected = true;
    socket.close();
  }
  manuallyDisconnected = false;
  paired = false;
  referenceOrientation = null;
  elements.connectionError.textContent = '';
  elements.connectButton.disabled = true;
  elements.connectButton.textContent = 'Connecting...';
  localStorage.setItem('nova-vr-pc-ip', ip);
  localStorage.setItem('nova-vr-pc-port', String(port));

  const webSocket = new WebSocket(`ws://${ip}:${port}/ws`);
  socket = webSocket;
  webSocket.binaryType = 'arraybuffer';
  webSocket.onopen = () => {
    if (socket !== webSocket) {
      return;
    }
    setConnectionStatus('Pairing');
    webSocket.send(JSON.stringify({ type: 'pair', code, deviceName: 'Android Phone' }));
  };
  webSocket.onmessage = (event) => {
    if (socket === webSocket) {
      handleMessage(event);
    }
  };
  webSocket.onerror = () => {
    if (socket === webSocket && !elements.connectionScreen.hidden) {
      elements.connectionError.textContent = 'Could not reach the PC. Check the IP, port, and Wi-Fi.';
    }
  };
  webSocket.onclose = (event) => {
    if (socket === webSocket && !manuallyDisconnected) {
      showConnection(event.reason ? `Disconnected: ${event.reason}` : 'Disconnected from the PC.');
    }
  };
}

function disconnect() {
  manuallyDisconnected = true;
  paired = false;
  if (socket) {
    socket.close();
  }
  if (currentBitmap) {
    currentBitmap.close();
    currentBitmap = null;
  }
  elements.waiting.hidden = false;
  showConnection();
}

elements.form.addEventListener('submit', connect);
elements.disconnect.addEventListener('click', disconnect);
elements.recenter.addEventListener('click', () => {
  referenceOrientation = { ...orientation };
  elements.orientation.textContent = 'Center';
  drawFrame();
});

window.addEventListener('resize', resizeCanvas);
window.addEventListener('deviceorientation', (event) => {
  if (event.alpha === null || event.beta === null || event.gamma === null) {
    return;
  }
  orientation = {
    yaw: normalizeAngle(event.alpha),
    pitch: clamp(event.beta, -90, 90),
    roll: normalizeAngle(event.gamma)
  };
  if (!referenceOrientation) {
    referenceOrientation = { ...orientation };
  }
  elements.orientation.textContent = `${Math.round(orientation.yaw)}° / ${Math.round(orientation.pitch)}°`;
  drawFrame();
});

setInterval(() => {
  const now = Date.now();
  if (paired && socket?.readyState === WebSocket.OPEN && now - lastOrientationSent >= 100) {
    socket.send(JSON.stringify({ type: 'orientation', ...orientation }));
    lastOrientationSent = now;
  }
}, 100);

const savedIp = localStorage.getItem('nova-vr-pc-ip');
const savedPort = localStorage.getItem('nova-vr-pc-port');
if (savedIp) {
  elements.pcIp.value = savedIp;
}
if (savedPort) {
  elements.pcPort.value = savedPort;
}
