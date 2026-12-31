// Preload-Bridge für die Custom-Titelleiste (nur Fenster-Steuerung, sonst nichts).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("openframeDesktop", {
  isDesktop: true,
  minimize: () => ipcRenderer.send("window:minimize"),
  toggleMaximize: () => ipcRenderer.send("window:toggle-maximize"),
  close: () => ipcRenderer.send("window:close"),
  isMaximized: () => ipcRenderer.invoke("window:is-maximized"),
  onMaximizedChange: (callback) => {
    const listener = (_event, maximized) => callback(Boolean(maximized));
    ipcRenderer.on("window:maximized-changed", listener);
    return () => ipcRenderer.removeListener("window:maximized-changed", listener);
  },
  // Auto-Updater (#45)
  checkForUpdates: () => ipcRenderer.invoke("update:check"),
  getUpdateState: () => ipcRenderer.invoke("update:get-state"),
  installUpdate: () => ipcRenderer.send("update:install"),
  onUpdateState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("update:state", listener);
    return () => ipcRenderer.removeListener("update:state", listener);
  },
});
