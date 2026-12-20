const { app, BrowserWindow, ipcMain } = require('electron');
const dgram = require('node:dgram');
const path = require('node:path');
const jpeg = require('jpeg-js');
const { createNovaServer } = require('./server');
const { createDirectModeServer } = require('./direct-mode-server');

let mainWindow = null;
let sceneWindow = null;
let server = null;
let currentPort = 8765;
let steamVrMode = false;
let poseSocket = null;
let directModeServer = null;

function sendState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('nova:state', state);
  }
}

function sendError(message) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('nova:error', message);
  }
}

async function captureScene() {
  if (!sceneWindow || sceneWindow.isDestroyed() || sceneWindow.webContents.isDestroyed()) {
    return null;
  }
  const image = await sceneWindow.webContents.capturePage({ format: 'jpeg', quality: 80 });
  if (image.isEmpty()) {
    return null;
  }
  return image.toJPEG(80);
}

function receiveDirectModeFrame(frame) {
  if (!steamVrMode || !server) {
    return;
  }
  try {
    const encoded = jpeg.encode({
      data: frame.data,
      width: frame.width,
      height: frame.height
    }, 82);
    server.sendFrame(encoded.data, { sideBySide: true });
  } catch (error) {
    sendError(`Could not encode the SteamVR frame: ${error.message}`);
  }
}

async function startDirectModeServer() {
  if (directModeServer) {
    return;
  }
  const nextServer = createDirectModeServer({ host: '127.0.0.1', port: 8767 });
  nextServer.on('frame', receiveDirectModeFrame);
  nextServer.on('server-error', (error) => sendError(error.message));
  directModeServer = nextServer;
  try {
    await nextServer.start();
  } catch (error) {
    if (directModeServer === nextServer) {
      directModeServer = null;
    }
    sendError(`SteamVR video bridge could not start: ${error.message}`);
  }
}

function sendPoseToDriver(orientation) {
  if (!steamVrMode) {
    return;
  }
  if (!poseSocket) {
    poseSocket = dgram.createSocket('udp4');
    poseSocket.on('error', () => {});
  }
  const packet = Buffer.alloc(12);
  packet.writeFloatLE(orientation.yaw, 0);
  packet.writeFloatLE(orientation.pitch, 4);
  packet.writeFloatLE(orientation.roll, 8);
  poseSocket.send(packet, 8766, '127.0.0.1');
}

function setSteamVrMode(enabled) {
  steamVrMode = enabled;
  server?.setVideoLayout({ sideBySide: enabled });
  if (enabled && !directModeServer) {
    startDirectModeServer();
  }
  if (!enabled && poseSocket) {
    poseSocket.close();
    poseSocket = null;
  }
}

async function startServer(port) {
  if (server) {
    await server.stop();
    server = null;
  }
  const nextServer = createNovaServer({ port, host: '0.0.0.0' });
  nextServer.setFrameProvider(() => steamVrMode ? null : captureScene());
  if (steamVrMode) {
    nextServer.setVideoLayout({ sideBySide: true });
  }
  nextServer.on('state', sendState);
  nextServer.on('orientation', sendPoseToDriver);
  nextServer.on('server-error', (error) => sendError(error.message));
  nextServer.on('audio', ({ data }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('nova:audio', { data: data.toString('base64') });
    }
  });
  nextServer.on('hand', (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('nova:hand', payload);
    }
  });
  server = nextServer;
  try {
    const state = await nextServer.start();
    sendState(state);
    return state;
  } catch (error) {
    if (server === nextServer) {
      server = null;
    }
    throw error;
  }
}

function createWindows() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1024,
    minHeight: 720,
    backgroundColor: '#070b14',
    title: 'Nova VR',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  sceneWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    show: false,
    webPreferences: {
      offscreen: true
    }
  });
  sceneWindow.loadFile(path.join(__dirname, '..', 'src', 'scene', 'scene.html'));
  sceneWindow.webContents.on('did-finish-load', () => {
    if (sceneWindow && !sceneWindow.isDestroyed()) {
      sceneWindow.webContents.startPainting();
    }
  });
  sceneWindow.on('closed', () => {
    sceneWindow = null;
  });
}

app.whenReady().then(async () => {
  createWindows();
  try {
    await startServer(currentPort);
  } catch (error) {
    sendError(error.message);
  }
  await startDirectModeServer();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindows();
    }
  });
});

ipcMain.handle('nova:get-state', () => server?.getState() ?? { status: 'stopped' });

ipcMain.handle('nova:restart', async (_event, port) => {
  const parsedPort = Number(port);
  if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
    throw new Error('Port must be between 1024 and 65535');
  }
  currentPort = parsedPort;
  return startServer(parsedPort);
});

ipcMain.handle('nova:regenerate', () => server?.regeneratePairingCode());

ipcMain.handle('nova:steamvr-mode', (_event, enabled) => {
  setSteamVrMode(Boolean(enabled));
  return steamVrMode;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  if (poseSocket) {
    poseSocket.close();
  }
  if (server) {
    server.stop();
  }
  if (directModeServer) {
    directModeServer.stop();
  }
});
