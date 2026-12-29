// The UI talks to the embedded engine over HTTP. The only native capabilities exposed here are
// "save this export through a Save dialog", "reveal a file we just saved" and
// "open a LAN device's shared folders / web interface" (local addresses only) — nothing else.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sipDesktop', {
  setupPrefs: ipcRenderer.sendSync('sip:setupPrefs'),
  save: (req) => ipcRenderer.invoke('sip:save', req),
  showInFolder: (path) => ipcRenderer.invoke('sip:show', path),
  openShares: (ip) => ipcRenderer.invoke('sip:openShares', ip),
  probeWeb: (ip) => ipcRenderer.invoke('sip:probeWeb', ip),
  openWeb: (ip, scheme) => ipcRenderer.invoke('sip:openWeb', ip, scheme),
});
