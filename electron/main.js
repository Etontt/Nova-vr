const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { createNovaServer } = require('./server');

let mainWindow = null;
let sceneWindow = null;
let server = null;
let currentPort = 8765;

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

async function startServer(port) {
  if (server) {
    await server.stop();
    server = null;
  }
  const nextServer = createNovaServer({ port, host: '0.0.0.0' });
  nextServer.setFrameProvider(captureScene);
  nextServer.on('state', sendState);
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

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  if (server) {
    server.stop();
  }
});
