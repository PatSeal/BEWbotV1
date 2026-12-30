// The Windows app: shows the same page as the website, and adds a command window.
"use strict";

const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session, shell } = require("electron");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const pty = require("node-pty");

const ROOT = path.join(__dirname, "..");
const HOME = "app://bewbot";

// ---------- Light mode, for slow PCs ----------
// It uses less memory: no graphics acceleration, no spare processes, and only one open website at a time.
// It turns itself on for PCs with little memory or few processor cores, unless the person chose otherwise.
const lightFile = () => path.join(app.getPath("userData"), "light-mode.json");

function readLightChoice() {
  try {
    const choice = JSON.parse(fs.readFileSync(lightFile(), "utf8"));
    if (typeof choice === "boolean") return choice;
  } catch { /* not chosen yet */ }
  return os.totalmem() < 6 * 1024 ** 3 || os.cpus().length <= 2;
}

const light = readLightChoice();
if (light) {
  app.commandLine.appendSwitch("disable-gpu");
  app.commandLine.appendSwitch("disable-features", "SpareRendererForSitePerProcess");
  app.commandLine.appendSwitch("renderer-process-limit", "2");
}

async function chooseLight(item) {
  try {
    fs.writeFileSync(lightFile(), JSON.stringify(item.checked));
  } catch {
    item.checked = !item.checked;
    dialog.showErrorBox("BEWbot", "Your choice could not be saved.");
    return;
  }
  if (item.checked === light) return;
  const { response } = await dialog.showMessageBox({
    type: "question",
    message: "Restart BEWbot to change light mode?",
    detail: "Restarting stops any reply or command that is still running.",
    buttons: ["Restart now", "Later"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return;
  app.relaunch();
  app.quit();
}

// Only these files can be loaded by the page.
const FILES = {
  "/": "index.html",
  "/style.css": "style.css",
  "/app.js": "app.js",
  "/chats.js": "chats.js",
  "/markdown.js": "markdown.js",
  "/providers.js": "providers.js",
  "/desktop/side.js": "desktop/side.js",
  "/desktop/icon.ico": "desktop/icon.ico",
  "/desktop/terminal.js": "desktop/terminal.js",
  "/desktop/terminal.css": "desktop/terminal.css",
  "/vendor/xterm.js": "node_modules/@xterm/xterm/lib/xterm.js",
  "/vendor/xterm.css": "node_modules/@xterm/xterm/css/xterm.css",
  "/vendor/fit.js": "node_modules/@xterm/addon-fit/lib/addon-fit.js",
};

// Once installed, the app's own folder is read-only, so setting.js lives in the person's app data.
const settingFolder = () => path.join(app.isPackaged ? app.getPath("userData") : ROOT, "setting");

function prepareSettingFolder() {
  if (!app.isPackaged) return;
  fs.mkdirSync(settingFolder(), { recursive: true });
  const example = fs.readFileSync(path.join(ROOT, "setting", "setting.example.js"));
  fs.writeFileSync(path.join(settingFolder(), "setting.example.js"), example);
}

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// Only BEWbot's own scripts may run, even if a reply somehow managed to add one to the page.
function contentPolicy() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(/\r\n/g, "\n");
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((match) => `'sha256-${createHash("sha256").update(match[1]).digest("base64")}'`);
  return [
    "default-src 'none'",
    `script-src 'self' ${hashes.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src blob:",
    "font-src 'self' data:",
    "connect-src https: http://localhost:* http://127.0.0.1:* data: blob:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

function servePage() {
  const policy = contentPolicy();
  protocol.handle("app", async (request) => {
    const { host, pathname } = new URL(request.url);
    const file = pathname === "/setting/setting.js"
      ? path.join(settingFolder(), "setting.js")
      : Object.hasOwn(FILES, pathname) && path.join(ROOT, FILES[pathname]);
    if (host !== "bewbot" || !file || !fs.existsSync(file)) return new Response("Not found", { status: 404 });
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", policy);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { headers });
  });
}

// ---------- Command window ----------
const SHELLS = {
  cmd: { file: path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe"), args: [] },
  powershell: {
    file: path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    args: ["-NoLogo"],
  },
};
const running = new Map(); // shell name -> its process

// Only BEWbot's own page may use the command window.
const isOurPage = (event) => event.senderFrame?.url.startsWith(HOME + "/") && event.senderFrame.parent === null;
const size = (value, most) => Math.min(Math.max(Math.trunc(Number(value)) || 80, 2), most);

ipcMain.handle("terminal:start", (event, name, columns, rows) => {
  if (!isOurPage(event) || !Object.hasOwn(SHELLS, name) || running.has(name)) return;
  const page = event.sender;
  const child = pty.spawn(SHELLS[name].file, SHELLS[name].args, {
    name: "xterm-256color",
    cols: size(columns, 500),
    rows: size(rows, 200),
    cwd: os.homedir(),
    env: process.env,
    useConptyDll: true, // the bundled terminal closes more cleanly than the one in Windows
  });
  running.set(name, child);
  child.onData((data) => { if (!page.isDestroyed()) page.send("terminal:data", name, data); });
  child.onExit(() => {
    if (running.get(name) === child) running.delete(name);
    if (!page.isDestroyed()) page.send("terminal:exit", name);
  });
});
ipcMain.on("terminal:write", (event, name, text) => {
  if (isOurPage(event) && typeof text === "string") running.get(name)?.write(text);
});
ipcMain.on("terminal:resize", (event, name, columns, rows) => {
  if (isOurPage(event)) running.get(name)?.resize(size(columns, 500), size(rows, 200));
});

function closeShells() {
  for (const child of running.values()) child.kill();
  running.clear();
}

// ---------- Window ----------
const SITES = "persist:sites"; // Websites keep their sign-ins here, apart from BEWbot's own data.
const isWebsite = (url) => /^https?:\/\//i.test(url);

ipcMain.on("site:outside", (event, url) => {
  if (isOurPage(event) && typeof url === "string" && isWebsite(url)) shell.openExternal(url);
});

let window = null;

function openWindow() {
  window = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 400,
    minHeight: 500,
    show: false,
    backgroundColor: "#1b1c1f",
    icon: path.join(__dirname, "icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: true, // websites in the side panel
      additionalArguments: light ? ["--bewbot-light"] : [],
    },
  });
  window.once("ready-to-show", () => window.show());

  // Links open in the side panel. The app never leaves its own page.
  const page = window.webContents;
  const openAtSide = ({ url }) => {
    if (isWebsite(url) && !page.isDestroyed()) page.send("site:open", url);
    return { action: "deny" };
  };
  page.setWindowOpenHandler(openAtSide);

  // Websites get no access to BEWbot, the command window or the computer.
  page.on("will-attach-webview", (event, preferences, params) => {
    delete preferences.preload;
    preferences.nodeIntegration = false;
    preferences.nodeIntegrationInSubFrames = false;
    preferences.contextIsolation = true;
    preferences.sandbox = true;
    preferences.webSecurity = true;
    if (params.partition !== SITES || !isWebsite(params.src)) event.preventDefault();
  });
  page.on("did-attach-webview", (event, site) => {
    site.setWindowOpenHandler(openAtSide);
    const onlyWebsites = (details) => { if (!isWebsite(details.url)) details.preventDefault(); };
    site.on("will-frame-navigate", onlyWebsites);
    site.on("will-redirect", onlyWebsites);
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (url !== HOME + "/") event.preventDefault();
  });
  // A reload starts with fresh command windows.
  window.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) closeShells();
  });
  window.on("closed", () => {
    closeShells();
    window = null;
  });
  window.loadURL(HOME + "/");
}

const menu = Menu.buildFromTemplate([
  {
    label: "File",
    submenu: [
      { label: "Open setting folder", click: () => shell.openPath(settingFolder()) },
      { type: "separator" },
      { role: "quit" },
    ],
  },
  { role: "editMenu" },
  {
    label: "View",
    submenu: [
      { label: "Light mode (for slow PCs)", type: "checkbox", checked: light, click: chooseLight },
      { type: "separator" },
      { role: "reload" },
      { type: "separator" },
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
      { type: "separator" },
      { role: "togglefullscreen" }, { role: "toggleDevTools" },
    ],
  },
]);

// Two copies at once would fight over the saved conversations.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((page, permission, answer) =>
      answer(["clipboard-sanitized-write", "fullscreen"].includes(permission)));
    // Websites cannot use the camera, microphone, location or notifications.
    const sites = session.fromPartition(SITES);
    sites.setPermissionRequestHandler((site, permission, answer) => answer(permission === "fullscreen"));
    sites.setPermissionCheckHandler(() => false);
    prepareSettingFolder();
    Menu.setApplicationMenu(menu);
    servePage();
    openWindow();
  });
  app.on("window-all-closed", () => app.quit());
}
