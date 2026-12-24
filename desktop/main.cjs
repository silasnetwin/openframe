/**
 * OpenFrame Desktop (Electron)
 *
 * Startet den gebündelten OpenFrame-Server (Fastify, Port 4321) als
 * Kindprozess und lädt die Editor-UI im eigenen Fenster.
 * Projekte/Exporte liegen in `userData` (z.B. %APPDATA%\OpenFrame),
 * im Dev-Modus weiter im Repo unter ./projects.
 */
const { app, BrowserWindow, dialog, ipcMain, shell, Menu } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.OPENFRAME_PORT ?? 4321);
const HOST = "127.0.0.1";
const SERVER_URL = `http://${HOST}:${PORT}`;
const packaged = app.isPackaged;

const serverEntry = packaged
  ? path.join(process.resourcesPath, "server-bundle", "server.mjs")
  : path.join(__dirname, "dist-server", "server.mjs");
const mcpEntry = packaged
  ? path.join(process.resourcesPath, "server-bundle", "mcp.mjs")
  : path.join(__dirname, "dist-server", "mcp.mjs");
const appDist = packaged
  ? path.join(process.resourcesPath, "app-dist")
  : path.join(__dirname, "..", "app", "dist");
const iconPath = packaged
  ? path.join(process.resourcesPath, "icon.png")
  : path.join(__dirname, "..", "app", "public", "logo.png");

let serverChild = null;
let mainWindow = null;

/* ------------------------------------------------------------------ */
/* Logging (#46): Datei unter userData/logs/openframe.log, rotierend  */
/* ------------------------------------------------------------------ */
const LOG_DIR = path.join(app.getPath("userData"), "logs");
const LOG_FILE = path.join(LOG_DIR, "openframe.log");
const LOG_MAX_BYTES = 1024 * 1024;

function appendLog(message) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    try {
      if (fs.statSync(LOG_FILE).size > LOG_MAX_BYTES) fs.renameSync(LOG_FILE, `${LOG_FILE}.old`);
    } catch { /* keine Log-Datei yet */ }
    const line = `[${new Date().toISOString()}] ${message}\n`;
    fs.appendFileSync(LOG_FILE, line, "utf8");
  } catch { /* Logging darf nie die App crashen */ }
  console.error(`[openframe-desktop] ${message}`);
}

process.on("uncaughtException", (error) => {
  appendLog(`uncaughtException: ${error?.stack || error}`);
});
process.on("unhandledRejection", (reason) => {
  appendLog(`unhandledRejection: ${reason?.stack || reason}`);
});

// Lightweight: kein persistentes Sync-/Occlusion-Tracking – Chromium darf
// verdeckte Fenster stärker drosseln. Spart CPU/RAM, wenn die App nicht im Fokus ist.
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-sync");

async function probeHealth(timeoutMs = 1200) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(`${SERVER_URL}/api/health`, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForHealth(timeoutMs = 30_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await probeHealth()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function serverEnv() {
  const env = {
    ...process.env,
    PORT: String(PORT),
    HOST,
    OPENFRAME_URL: SERVER_URL,
    OPENFRAME_UI_URL: SERVER_URL,
    OPENFRAME_DESKTOP: "1",
    OPENFRAME_MCP_ENTRY: mcpEntry,
    OPENFRAME_APP_DIST: appDist,
    ELECTRON_RUN_AS_NODE: "1",
    // Server-Heap deckeln, damit der Kindprozess nicht unbegrenzt wächst.
    NODE_OPTIONS: "--max-old-space-size=384",
  };
  if (packaged) {
    const userData = app.getPath("userData");
    env.OPENFRAME_PROJECTS_DIR = path.join(userData, "projects");
    env.OPENFRAME_EXPORTS_DIR = path.join(userData, "exports");
  }
  return env;
}

async function ensureServer() {
  if (await probeHealth()) {
    // Läuft schon (z.B. zweiter Start / npm run dev) – einfach nutzen.
    return true;
  }
  if (!fs.existsSync(serverEntry)) {
    dialog.showErrorBox(
      "OpenFrame-Server fehlt",
      `Gebündelter Server nicht gefunden:\n${serverEntry}\n\nBitte zuerst bauen:\nnpm run desktop:dev`,
    );
    return false;
  }
  const [command, args] = packaged
    ? [process.execPath, [serverEntry]] // Electron-Binary als Node (ELECTRON_RUN_AS_NODE)
    : [process.execPath, [serverEntry]]; // Dev: echtes Node aus ELECTRON_RUN_AS_NODE-freier Umgebung
  serverChild = spawn(packaged ? command : "node", args, {
    env: serverEnv(),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const forward = (stream) =>
    stream?.on("data", (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) if (line.trim()) appendLog(`server: ${line}`);
    });
  forward(serverChild.stdout);
  forward(serverChild.stderr);
  serverChild.on("error", (error) => appendLog(`Server-Prozess Fehler: ${error.message}`));
  serverChild.on("exit", (code) => {
    appendLog(`Server beendet mit Code ${code}`);
  });
  appendLog(`Server gestartet (Port ${PORT}), Log: ${LOG_FILE}`);
  return waitForHealth();
}

function registerWindowIpc() {
  const win = () => BrowserWindow.getFocusedWindow() ?? mainWindow;
  ipcMain.on("window:minimize", () => win()?.minimize());
  ipcMain.on("window:toggle-maximize", () => {
    const w = win();
    if (!w) return;
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
  });
  ipcMain.on("window:close", () => win()?.close());
  ipcMain.handle("window:is-maximized", () => Boolean(win()?.isMaximized()));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: "#1e1e1e",
    title: "OpenFrame",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    // Custom-Titelleiste in der App statt nativen Windows-Rahmen.
    frame: false,
    titleBarStyle: "hidden",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      enableWebSQL: false,
      backgroundThrottling: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  const notifyMax = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send("window:maximized-changed", mainWindow.isMaximized());
  };
  mainWindow.on("maximize", notifyMax);
  mainWindow.on("unmaximize", notifyMax);
  Menu.setApplicationMenu(null);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(SERVER_URL)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  void mainWindow.loadURL(SERVER_URL);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(async () => {
    registerWindowIpc();
    const ok = await ensureServer();
    if (!ok) {
      dialog.showErrorBox(
        "OpenFrame konnte nicht starten",
        `Der lokale Server antwortet nicht unter ${SERVER_URL}.\nBitte Port ${PORT} freigeben oder einen laufenden OpenFrame-Server beenden und neu starten.`,
      );
      app.quit();
      return;
    }
    createWindow();
  });

  app.on("before-quit", () => {
    if (serverChild && !serverChild.killed) serverChild.kill();
  });
  app.on("window-all-closed", () => app.quit());
}
