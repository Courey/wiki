const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("wiki", {
  getRoot: () => ipcRenderer.invoke("wiki:get-root"),
  chooseRoot: () => ipcRenderer.invoke("wiki:choose-root"),
  list: () => ipcRenderer.invoke("wiki:list"),
  read: (relativePath) => ipcRenderer.invoke("wiki:read", relativePath),
  save: (payload) => ipcRenderer.invoke("wiki:save", payload),
  createFolder: (payload) => ipcRenderer.invoke("wiki:create-folder", payload),
  delete: (relativePath) =>
  ipcRenderer.invoke("wiki:delete", relativePath)
});
