// The only things the page can ask the Windows app to do.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("bewbotDesktop", {
  light: process.argv.includes("--bewbot-light"),
  start: (shell, columns, rows) => ipcRenderer.invoke("terminal:start", shell, columns, rows),
  write: (shell, text) => ipcRenderer.send("terminal:write", shell, text),
  resize: (shell, columns, rows) => ipcRenderer.send("terminal:resize", shell, columns, rows),
  onData: (listener) => { ipcRenderer.on("terminal:data", (event, shell, data) => listener(shell, data)); },
  openOutside: (url) => ipcRenderer.send("site:outside", url),
  onOpenSite: (listener) => { ipcRenderer.on("site:open", (event, url) => listener(url)); },
  onExit: (listener) => { ipcRenderer.on("terminal:exit", (event, shell) => listener(shell)); },
});
