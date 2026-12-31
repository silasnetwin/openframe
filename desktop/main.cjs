/**
 * OpenFrame Desktop (Electron)
 *
 * Startet den gebündelten OpenFrame-Server (Fastify, Port 4321) als
 * Kindprozess und lädt die Editor-UI im eigenen Fenster.
 * Projekte/Exporte liegen in `userData` (z.B. %APPDATA%\OpenFrame),
 * im Dev-Modus weiter im Repo unter ./projects.
 */
const { app, BrowserWindow, dialog, ipcMain, shell, Menu, screen } = require("electron");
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

/* ------------------------------------------------------------------ */
/* Fenstergeometrie persistieren (#98/#178): Position, Größe, Maximiert */
/* ------------------------------------------------------------------ */
const WINDOW_STATE_FILE = path.join(app.getPath("userData"), "window-state.json");

function loadWindowState() {
  try {
    const raw = JSON.parse(fs.readFileSync(WINDOW_STATE_FILE, "utf8"));
    if (!raw || typeof raw !== "object") return null;
    const width = Number(raw.width);
    const height = Number(raw.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 800 || height < 600) return null;
    // Sicherstellen, dass das Fenster auf einem angeschlossenen Monitor liegt
    // (z. B. externer Monitor abgezogen): mindestens 120 px sichtbar.
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const visible = screen.getAllDisplays().some((d) => {
        const b = d.bounds;
        return x + width - 120 > b.x && x + 120 < b.x + b.width && y + height - 120 > b.y && y + 120 < b.y + b.height;
      });
      if (!visible) return { width, height, maximized: Boolean(raw.maximized) };
      return { x, y, width, height, maximized: Boolean(raw.maximized) };
    }
    return { width, height, maximized: Boolean(raw.maximized) };
  } catch {
    return null;
  }
}

let saveStateTimer = null;
function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  clearTimeout(saveStateTimer);
  saveStateTimer = setTimeout(() => {
    try {
      const maximized = win.isMaximized();
      // Im maximierten Zustand die normalen Bounds speichern, nicht die Bildschirmgröße.
      const bounds = maximized ? win.getNormalBounds() : win.getBounds();
      fs.writeFileSync(WINDOW_STATE_FILE, JSON.stringify({ ...bounds, maximized }, null, 2), "utf8");
    } catch (error) {
      appendLog(`Fensterstatus konnte nicht gespeichert werden: ${error.message}`);
    }
  }, 250);
}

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

/* ------------------------------------------------------------------ */
/* Auto-Updater (#45): prüft GitHub Releases auf neue Versionen.      */
/* Funktioniert für signierte NSIS-Installationen; ohne Signatur      */
/* (siehe #17) zeigt Windows ggf. SmartScreen.                        */
/* ------------------------------------------------------------------ */
let updaterState = { status: "idle", version: null, message: null };

function sendUpdaterState() {
  const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send("update:state", updaterState);
}

function isPortableBuild() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE);
}

function setupAutoUpdater() {
  if (!packaged) {
    appendLog("Auto-Updater: übersprungen (Dev-Modus).");
    return;
  }
  if (isPortableBuild()) {
    appendLog("Auto-Updater: übersprungen (portable Build). Bitte Release manuell herunterladen.");
    updaterState = { status: "portable", version: app.getVersion(), message: "Portable Build: Updates bitte manuell herunterladen." };
    return;
  }
  let autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch (error) {
    appendLog(`Auto-Updater nicht verfügbar: ${error?.message || error}`);
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on("checking-for-update", () => {
    updaterState = { status: "checking", version: null, message: "Suche nach Updates…" };
    sendUpdaterState();
  });
  autoUpdater.on("update-available", (info) => {
    updaterState = { status: "available", version: info?.version ?? null, message: `Update ${info?.version ?? ""} wird geladen…` };
    appendLog(`Update verfügbar: ${info?.version ?? "?"}`);
    sendUpdaterState();
  });
  autoUpdater.on("update-not-available", (info) => {
    updaterState = { status: "up-to-date", version: info?.version ?? app.getVersion(), message: "OpenFrame ist aktuell." };
    sendUpdaterState();
  });
  autoUpdater.on("download-progress", (p) => {
    updaterState = { status: "downloading", version: updaterState.version, message: `Download: ${Math.round(p?.percent ?? 0)}%` };
    sendUpdaterState();
  });
  autoUpdater.on("update-downloaded", (info) => {
    updaterState = { status: "downloaded", version: info?.version ?? null, message: `Update ${info?.version ?? ""} bereit.` };
    appendLog(`Update heruntergeladen: ${info?.version ?? "?"}`);
    sendUpdaterState();
    const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
    if (!win || win.isDestroyed()) return;
    dialog.showMessageBox(win, {
      type: "info",
      title: "Update bereit",
      message: `OpenFrame ${info?.version ?? ""} wurde heruntergeladen.`,
      detail: "Jetzt neu starten, um das Update zu installieren?",
      buttons: ["Jetzt neu starten", "Später"],
      defaultId: 0,
      cancelId: 1,
    }).then(({ response }) => {
      if (response === 0) autoUpdater.quitAndInstall();
    }).catch(() => {});
  });
  autoUpdater.on("error", (error) => {
    const msg = error?.message || String(error);
    updaterState = { status: "error", version: null, message: msg };
    appendLog(`Auto-Updater Fehler: ${msg}`);
    sendUpdaterState();
  });

  ipcMain.handle("update:check", async () => {
    try {
      const result = await autoUpdater.checkForUpdates();
      return { ok: true, version: result?.updateInfo?.version ?? null };
    } catch (error) {
      const msg = error?.message || String(error);
      updaterState = { status: "error", version: null, message: msg };
      sendUpdaterState();
      return { ok: false, error: msg };
    }
  });
  ipcMain.handle("update:get-state", () => updaterState);
  ipcMain.on("update:install", () => {
    if (updaterState.status === "downloaded") autoUpdater.quitAndInstall();
  });

  // Initialer Check kurz nach Start (nicht blockierend).
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((error) => {
      appendLog(`Auto-Updater initialer Check fehlgeschlagen: ${error?.message || error}`);
    });
  }, 5000);
}

function createWindow() {
  const savedState = loadWindowState();
  mainWindow = new BrowserWindow({
    width: savedState?.width ?? 1440,
    height: savedState?.height ?? 900,
    ...(Number.isFinite(savedState?.x) ? { x: savedState.x } : {}),
    ...(Number.isFinite(savedState?.y) ? { y: savedState.y } : {}),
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
  // Geometrie persistieren (#98/#178)
  mainWindow.on("resize", () => saveWindowState(mainWindow));
  mainWindow.on("move", () => saveWindowState(mainWindow));
  mainWindow.on("close", () => saveWindowState(mainWindow));
  if (savedState?.maximized) mainWindow.maximize();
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
    setupAutoUpdater();
    const template = [
      {
        label: "OpenFrame",
        submenu: [
          {
            label: "Nach Updates suchen…",
            click: async () => {
              if (!packaged) {
                dialog.showMessageBox({ type: "info", title: "Updates", message: "Auto-Updates sind nur in der installierten App aktiv." });
                return;
              }
              if (isPortableBuild()) {
                dialog.showMessageBox({ type: "info", title: "Updates", message: "Portable Build: Auto-Update ist nicht verfügbar.", detail: "Bitte lade die neue Version manuell von GitHub Releases herunter." });
                return;
              }
              try {
                const { autoUpdater } = require("electron-updater");
                const res = await autoUpdater.checkForUpdates();
                const latest = res?.updateInfo?.version;
                if (!latest || latest === app.getVersion()) {
                  dialog.showMessageBox({ type: "info", title: "Updates", message: "OpenFrame ist aktuell.", detail: `Version ${app.getVersion()}` });
                }
                // Wenn ein Update verfügbar ist, kümmern sich die autoUpdater-Events um Download/Prompt.
              } catch (error) {
                dialog.showErrorBox("Update-Prüfung fehlgeschlagen", error?.message || String(error));
              }
            },
          },
          { type: "separator" },
          { role: "reload" },
          { role: "forceReload" },
          { role: "toggleDevTools" },
          { type: "separator" },
          { role: "quit", label: "Beenden" },
        ],
      },
      { role: "editMenu", label: "Bearbeiten" },
      { role: "viewMenu", label: "Ansicht" },
      { role: "windowMenu", label: "Fenster" },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));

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
