const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('novaAPI', {
  getState: () => ipcRenderer.invoke('nova:get-state'),
  restart: (port) => ipcRenderer.invoke('nova:restart', port),
  regenerate: () => ipcRenderer.invoke('nova:regenerate'),
  setSteamVrMode: (enabled) => ipcRenderer.invoke('nova:steamvr-mode', enabled),
  setWebcamMode: (enabled) => ipcRenderer.invoke('nova:webcam-mode', enabled),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('nova:state', listener);
    return () => ipcRenderer.removeListener('nova:state', listener);
  },
  onError: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('nova:error', listener);
    return () => ipcRenderer.removeListener('nova:error', listener);
  },
  onAudio: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('nova:audio', listener);
    return () => ipcRenderer.removeListener('nova:audio', listener);
  },
  onHand: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('nova:hand', listener);
    return () => ipcRenderer.removeListener('nova:hand', listener);
  },
  onWebcamStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('nova:webcam-status', listener);
    return () => ipcRenderer.removeListener('nova:webcam-status', listener);
  }
});
