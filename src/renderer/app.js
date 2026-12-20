const elements = {
  status: document.getElementById('server-status'),
  statusText: document.getElementById('server-status-text'),
  fps: document.getElementById('fps'),
  pairingCode: document.getElementById('pairing-code'),
  addressList: document.getElementById('address-list'),
  port: document.getElementById('port'),
  restart: document.getElementById('restart-server'),
  deviceStatus: document.getElementById('device-status'),
  deviceList: document.getElementById('device-list'),
  handCanvas: document.getElementById('hand-canvas'),
  handStatus: document.getElementById('hand-status'),
  audioStatus: document.getElementById('audio-status'),
  enableAudio: document.getElementById('enable-audio'),
  steamVrButton: document.getElementById('steamvr-mode'),
  steamVrStatus: document.getElementById('steamvr-status'),
  webcamButton: document.getElementById('webcam-mode'),
  webcamStatus: document.getElementById('webcam-status'),
  error: document.getElementById('error-message')
};

const axes = {
  yaw: {
    bar: document.getElementById('yaw-bar'),
    value: document.getElementById('yaw-value'),
    maximum: 180
  },
  pitch: {
    bar: document.getElementById('pitch-bar'),
    value: document.getElementById('pitch-value'),
    maximum: 90
  },
  roll: {
    bar: document.getElementById('roll-bar'),
    value: document.getElementById('roll-value'),
    maximum: 180
  }
};

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]
];
const handContext = elements.handCanvas.getContext('2d');
let audioContext = null;
let nextAudioTime = 0;

function drawHands(hands) {
  const canvas = elements.handCanvas;
  handContext.clearRect(0, 0, canvas.width, canvas.height);
  handContext.fillStyle = '#080f1d';
  handContext.fillRect(0, 0, canvas.width, canvas.height);
  const colors = ['#a78bfa', '#22d3ee'];
  (hands ?? []).slice(0, 2).forEach((hand, handIndex) => {
    const landmarks = hand.landmarks ?? [];
    const color = colors[handIndex];
    handContext.strokeStyle = color;
    handContext.fillStyle = color;
    handContext.lineWidth = 3;
    for (const [start, end] of HAND_CONNECTIONS) {
      if (!landmarks[start] || !landmarks[end]) continue;
      handContext.beginPath();
      handContext.moveTo(landmarks[start].x * canvas.width, landmarks[start].y * canvas.height);
      handContext.lineTo(landmarks[end].x * canvas.width, landmarks[end].y * canvas.height);
      handContext.stroke();
    }
    for (const landmark of landmarks) {
      handContext.beginPath();
      handContext.arc(landmark.x * canvas.width, landmark.y * canvas.height, 5, 0, Math.PI * 2);
      handContext.fill();
    }
  });
  const count = (hands ?? []).reduce((total, hand) => total + (hand.landmarks?.length ?? 0), 0);
  elements.handStatus.textContent = !hands || hands.length === 0
    ? 'No hands detected'
    : `${hands.length} hand(s) • ${count} landmarks`;
}

function base64ToSamples(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const pcm = new Int16Array(bytes.buffer);
  const samples = new Float32Array(pcm.length);
  for (let index = 0; index < pcm.length; index += 1) {
    samples[index] = pcm[index] / 32768;
  }
  return samples;
}

function playAudio(base64) {
  if (!audioContext || audioContext.state !== 'running') return;
  const samples = base64ToSamples(base64);
  const buffer = audioContext.createBuffer(1, samples.length, 16000);
  buffer.copyToChannel(samples, 0);
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.connect(audioContext.destination);
  const now = audioContext.currentTime;
  if (nextAudioTime < now) nextAudioTime = now;
  source.start(nextAudioTime);
  nextAudioTime += buffer.duration;
  elements.audioStatus.textContent = 'Receiving microphone audio';
}

elements.enableAudio.addEventListener('click', async () => {
  try {
    if (!audioContext) {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    await audioContext.resume();
    nextAudioTime = audioContext.currentTime;
    elements.audioStatus.textContent = 'PC audio ready';
  } catch (error) {
    showError(error.message);
  }
});

function showError(message) {
  elements.error.textContent = message;
}

function renderAddresses(addresses) {
  elements.addressList.replaceChildren();
  if (!addresses || addresses.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent = 'No Wi-Fi address detected';
    elements.addressList.append(empty);
    return;
  }
  for (const item of addresses) {
    const row = document.createElement('div');
    row.className = 'address';
    const name = document.createElement('span');
    name.className = 'address-name';
    name.textContent = item.name;
    const address = document.createElement('span');
    address.className = 'address-value';
    address.textContent = item.address;
    row.append(name, address);
    elements.addressList.append(row);
  }
}

function renderDevices(clients) {
  elements.deviceList.replaceChildren();
  elements.deviceStatus.textContent = clients.length === 0 ? 'No phone' : `${clients.length} connected`;
  if (clients.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No phones connected yet.';
    elements.deviceList.append(empty);
    return;
  }
  for (const client of clients) {
    const row = document.createElement('div');
    row.className = 'device-row';
    const icon = document.createElement('div');
    icon.className = 'device-icon';
    icon.textContent = 'N';
    const details = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'device-name';
    name.textContent = client.deviceName;
    const meta = document.createElement('div');
    meta.className = 'device-meta';
    meta.textContent = `Connected ${new Date(client.connectedAt).toLocaleTimeString()}`;
    details.append(name, meta);
    const online = document.createElement('span');
    online.className = 'device-online';
    online.textContent = '● ONLINE';
    row.append(icon, details, online);
    elements.deviceList.append(row);
  }
}

function renderOrientation(orientation) {
  for (const [name, axis] of Object.entries(axes)) {
    const value = Number(orientation?.[name]) || 0;
    axis.value.textContent = `${Math.round(value)}°`;
    axis.bar.style.width = `${Math.min(100, (Math.abs(value) / axis.maximum) * 100)}%`;
  }
}

function renderState(state) {
  if (!state) {
    return;
  }
  const running = state.status === 'running';
  elements.status.classList.toggle('online', running);
  elements.status.classList.toggle('offline', !running);
  elements.statusText.textContent = running ? 'Server online' : 'Server offline';
  elements.fps.textContent = String(state.fps ?? 0);
  elements.pairingCode.textContent = state.pairingCode ?? '------';
  if (document.activeElement !== elements.port) {
    elements.port.value = String(state.port ?? 8765);
  }
  renderAddresses(state.ipAddresses);
  renderDevices(state.clients ?? []);
  renderOrientation(state.orientation);
  if (running) {
    showError('');
  }
}

elements.restart.addEventListener('click', async () => {
  if (!window.novaAPI) {
    showError('Open Nova VR through the Electron PC app.');
    return;
  }
  elements.restart.disabled = true;
  try {
    const state = await window.novaAPI.restart(elements.port.value);
    renderState(state);
  } catch (error) {
    showError(error.message);
  } finally {
    elements.restart.disabled = false;
  }
});

elements.pairingCode.addEventListener('click', async () => {
  if (!window.novaAPI) {
    showError('Open Nova VR through the Electron PC app.');
    return;
  }
  try {
    await window.novaAPI.regenerate();
  } catch (error) {
    showError(error.message);
  }
});

let steamVrMode = false;

function renderSteamVrMode() {
  elements.steamVrStatus.textContent = steamVrMode ? 'SteamVR mode on' : 'SteamVR mode off';
  elements.steamVrButton.textContent = steamVrMode ? 'Use Nova scene' : 'Use SteamVR display';
  elements.steamVrButton.classList.toggle('active', steamVrMode);
}

elements.steamVrButton.addEventListener('click', async () => {
  if (!window.novaAPI) {
    showError('Open Nova VR through the Electron PC app.');
    return;
  }
  steamVrMode = !steamVrMode;
  try {
    await window.novaAPI.setSteamVrMode(steamVrMode);
    renderSteamVrMode();
  } catch (error) {
    steamVrMode = !steamVrMode;
    showError(error.message);
  }
});

let webcamMode = false;

function renderWebcamMode(enabled, status) {
  webcamMode = enabled;
  elements.webcamButton.textContent = enabled ? 'Disable webcam 6DoF' : 'Enable webcam 6DoF';
  elements.webcamButton.classList.toggle('active', enabled);
  elements.webcamStatus.textContent = status || (enabled ? 'Webcam 6DoF starting' : 'Webcam 6DoF off');
}

elements.webcamButton.addEventListener('click', async () => {
  if (!window.novaAPI) {
    showError('Open Nova VR through the Electron PC app.');
    return;
  }
  try {
    const enabled = await window.novaAPI.setWebcamMode(!webcamMode);
    renderWebcamMode(enabled);
  } catch (error) {
    showError(error.message);
  }
});

drawHands([]);

if (window.novaAPI) {
  window.novaAPI.onState(renderState);
  window.novaAPI.onError(showError);
  window.novaAPI.onAudio(({ data }) => playAudio(data));
  window.novaAPI.onHand(({ hands }) => drawHands(hands));
  window.novaAPI.onWebcamStatus((status) => {
    elements.webcamStatus.textContent = status;
    if (status === 'Webcam 6DoF off') {
      renderWebcamMode(false, status);
    }
  });
  window.novaAPI.getState().then(renderState).catch((error) => showError(error.message));
} else {
  renderState({ status: 'stopped', port: 8765, clients: [] });
  showError('Open Nova VR through the Electron PC app.');
}
