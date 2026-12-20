const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { WebSocketServer, WebSocket } = require('ws');

const PROTOCOL_VERSION = 1;
const FRAME_INTERVAL_MS = 80;

function generatePairingCode() {
  return crypto.randomInt(0, 1000000).toString().padStart(6, '0');
}

function getIpAddresses() {
  const addresses = [];
  for (const [name, interfaces] of Object.entries(os.networkInterfaces())) {
    for (const network of interfaces ?? []) {
      if (network.family === 'IPv4' && !network.internal) {
        addresses.push({ name, address: network.address });
      }
    }
  }
  return addresses;
}

function codesEqual(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function validOrientation(value) {
  return value
    && Number.isFinite(value.yaw)
    && Number.isFinite(value.pitch)
    && Number.isFinite(value.roll)
    && Math.abs(value.yaw) <= 180
    && Math.abs(value.pitch) <= 90
    && Math.abs(value.roll) <= 180;
}

function sanitizeHands(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.slice(0, 2).map((hand) => ({
    landmarks: Array.isArray(hand?.landmarks)
      ? hand.landmarks.slice(0, 21).map((landmark) => ({
          x: Number.isFinite(landmark?.x) ? landmark.x : 0,
          y: Number.isFinite(landmark?.y) ? landmark.y : 0,
          z: Number.isFinite(landmark?.z) ? landmark.z : 0
        }))
      : []
  }));
}

function createNovaServer(options = {}) {
  const events = new EventEmitter();
  const clients = new Set();
  const host = options.host ?? '0.0.0.0';
  let port = options.port ?? 8765;
  let pairingCode = options.pairingCode ?? generatePairingCode();
  let frameProvider = options.frameProvider ?? null;
  let videoLayout = null;
  let orientation = { yaw: 0, pitch: 0, roll: 0 };
  let started = false;
  let capturing = false;
  let captureTimer = null;
  let fpsTimer = null;
  let fps = 0;
  let framesSinceSample = 0;
  let lastFpsSample = Date.now();

  const httpServer = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://nova.local');
    if (request.method === 'GET' && url.pathname === '/health') {
      response.writeHead(200, {
        'content-type': 'application/json',
        'cache-control': 'no-store'
      });
      response.end(JSON.stringify({
        app: 'Nova VR',
        protocol: PROTOCOL_VERSION,
        status: started ? 'running' : 'stopped',
        clients: authenticatedClients().length
      }));
      return;
    }
    response.writeHead(404, { 'content-type': 'text/plain' });
    response.end('Not found');
  });

  const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  function authenticatedClients() {
    return [...clients].filter((client) => client.authenticated);
  }

  function layoutMessage() {
    return JSON.stringify({
      type: 'video-layout',
      sideBySide: videoLayout?.sideBySide ?? false
    });
  }

  function setVideoLayout(layout) {
    const next = layout ? { sideBySide: Boolean(layout.sideBySide) } : null;
    const changed = JSON.stringify(videoLayout) !== JSON.stringify(next);
    videoLayout = next;
    if (changed && (videoLayout || layout === null)) {
      for (const client of authenticatedClients()) {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(layoutMessage());
        }
      }
    }
  }

  function sendFrame(frame, layout) {
    if (!Buffer.isBuffer(frame) || frame.length === 0) {
      return false;
    }
    if (arguments.length > 1) {
      setVideoLayout(layout);
    }
    let sent = false;
    for (const client of authenticatedClients()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(frame, { binary: true });
        sent = true;
      }
    }
    if (sent) {
      framesSinceSample += 1;
    }
    return sent;
  }

  function getState() {
    return {
      status: started ? 'running' : 'stopped',
      port,
      pairingCode,
      ipAddresses: getIpAddresses(),
      clients: authenticatedClients().map((client) => ({
        deviceName: client.deviceName,
        connectedAt: client.connectedAt
      })),
      orientation: { ...orientation },
      fps
    };
  }

  function emitState() {
    events.emit('state', getState());
  }

  function authenticate(client, message) {
    if (typeof message.code !== 'string' || !codesEqual(message.code, pairingCode)) {
      client.ws.send(JSON.stringify({ type: 'error', message: 'Invalid pairing code' }));
      client.ws.close(4001, 'Invalid pairing code');
      return;
    }
    client.authenticated = true;
    client.deviceName = typeof message.deviceName === 'string' && message.deviceName.trim()
      ? message.deviceName.trim().slice(0, 40)
      : 'Android Phone';
    client.ws.send(JSON.stringify({ type: 'paired', protocol: PROTOCOL_VERSION }));
    if (videoLayout) {
      client.ws.send(layoutMessage());
    }
    emitState();
  }

  httpServer.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://nova.local');
    if (url.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      webSocketServer.emit('connection', webSocket, request);
    });
  });

  webSocketServer.on('connection', (webSocket) => {
    const client = {
      ws: webSocket,
      authenticated: false,
      deviceName: 'Phone',
      connectedAt: Date.now()
    };
    clients.add(client);

    webSocket.on('message', (raw, isBinary) => {
      if (isBinary) {
        if (client.authenticated && raw.length > 0 && raw.length <= 8192) {
          events.emit('audio', { deviceName: client.deviceName, data: raw });
        }
        return;
      }

      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (!client.authenticated) {
        if (message.type === 'pair') {
          authenticate(client, message);
        }
        return;
      }

      if (message.type === 'orientation' && validOrientation(message)) {
        orientation = {
          yaw: message.yaw,
          pitch: message.pitch,
          roll: message.roll
        };
        events.emit('orientation', { ...orientation });
      }

      if (message.type === 'hand') {
        events.emit('hand', {
          deviceName: client.deviceName,
          hands: sanitizeHands(message.hands)
        });
      }
    });

    webSocket.on('close', () => {
      clients.delete(client);
      emitState();
    });
    webSocket.on('error', () => {});
    emitState();
  });

  httpServer.on('error', (error) => {
    events.emit('server-error', error);
  });

  async function captureFrame() {
    if (!started || capturing || authenticatedClients().length === 0 || !frameProvider) {
      return;
    }
    capturing = true;
    try {
      const frame = await frameProvider();
      if (authenticatedClients().length > 0) {
        sendFrame(frame);
      }
    } catch (error) {
      events.emit('server-error', error);
    } finally {
      capturing = false;
    }
  }

  function sampleFps() {
    const now = Date.now();
    const elapsed = now - lastFpsSample;
    if (elapsed >= 1000) {
      fps = Math.round((framesSinceSample * 1000) / elapsed);
      framesSinceSample = 0;
      lastFpsSample = now;
      emitState();
    }
  }

  async function start() {
    if (started) {
      return getState();
    }
    await new Promise((resolve, reject) => {
      const onError = (error) => reject(error);
      httpServer.once('error', onError);
      httpServer.listen(port, host, () => {
        httpServer.off('error', onError);
        resolve();
      });
    });
    const address = httpServer.address();
    if (address && typeof address === 'object') {
      port = address.port;
    }
    started = true;
    lastFpsSample = Date.now();
    captureTimer = setInterval(captureFrame, FRAME_INTERVAL_MS);
    fpsTimer = setInterval(sampleFps, 1000);
    emitState();
    return getState();
  }

  async function stop() {
    if (!started) {
      return;
    }
    started = false;
    clearInterval(captureTimer);
    clearInterval(fpsTimer);
    captureTimer = null;
    fpsTimer = null;
    for (const client of clients) {
      client.ws.terminate();
    }
    clients.clear();
    await new Promise((resolve) => {
      httpServer.close(() => {
        webSocketServer.close(() => resolve());
      });
    });
    emitState();
  }

  function setFrameProvider(provider) {
    frameProvider = provider;
  }

  function regeneratePairingCode() {
    pairingCode = generatePairingCode();
    for (const client of clients) {
      client.ws.close(4002, 'Pairing code changed');
    }
    emitState();
    return pairingCode;
  }

  return Object.assign(events, {
    start,
    stop,
    getState,
    setFrameProvider,
    setVideoLayout,
    sendFrame,
    regeneratePairingCode
  });
}

module.exports = {
  PROTOCOL_VERSION,
  createNovaServer,
  generatePairingCode,
  getIpAddresses,
  validOrientation
};
