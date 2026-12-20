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

if (window.novaAPI) {
  window.novaAPI.onState(renderState);
  window.novaAPI.onError(showError);
  window.novaAPI.getState().then(renderState).catch((error) => showError(error.message));
} else {
  renderState({ status: 'stopped', port: 8765, clients: [] });
  showError('Open Nova VR through the Electron PC app.');
}
