const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('novaWebcamAPI', {
  sendPose: (pose) => ipcRenderer.send('nova:webcam-pose', pose),
  sendStatus: (status) => ipcRenderer.send('nova:webcam-status', status),
  onCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('nova:webcam-command', listener);
    return () => ipcRenderer.removeListener('nova:webcam-command', listener);
  }
});
