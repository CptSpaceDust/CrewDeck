const {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  net,
  nativeImage,
  Notification,
  powerMonitor,
  protocol,
  screen,
  session,
  shell,
  Tray,
  globalShortcut,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { pathToFileURL } = require("node:url");
const { AppLockStore } = require("./app-lock-store");
const { AccessKeyStore } = require("./access-key-store");
const { AppGuardStore, allowedExe } = require("./app-guard-store");
const { autoUpdater } = require("electron-updater");

const execFileAsync = promisify(execFile);

const APP_HOST = "app.cptspacedust.local";
const APP_ORIGIN = `https://${APP_HOST}`;
const DEEP_LINK_SCHEMES = ["crewdeck", "cptspacedust"];
const PRIMARY_DEEP_LINK_SCHEME = DEEP_LINK_SCHEMES[0];
const APP_USER_MODEL_ID = "com.crewdeck.app";
const RENDERER_ROOT = path.join(__dirname, "..", "dist-renderer");
const ICON_PATH = path.join(__dirname, "..", "assets", "crewdeck-icon-v3.png");
const isDevelopment = process.argv.includes("--dev");

// Carry sessions, drafts, and PIN settings into the rebranded user-data folder.
const crewDeckUserData =
  !app.isPackaged && process.env.CREWDECK_DEBUG_USER_DATA
    ? path.resolve(process.env.CREWDECK_DEBUG_USER_DATA)
    : path.join(app.getPath("appData"), "CrewDeck");
const legacyUserData = path.join(
  app.getPath("appData"),
  "CptSpaceDust Community",
);
if (
  !fs.existsSync(crewDeckUserData) &&
  fs.existsSync(legacyUserData) &&
  path.resolve(crewDeckUserData) !== path.resolve(legacyUserData)
)
  fs.cpSync(legacyUserData, crewDeckUserData, { recursive: true });
app.setPath("userData", crewDeckUserData);
const installerPreferencesPath = path.join(
  crewDeckUserData,
  "installer-preferences.json",
);
let installerPreferences = {
  background: 1,
  startup: 0,
  startMinimized: 0,
  appLockSetup: 0,
  applied: true,
};
try {
  installerPreferences = {
    ...installerPreferences,
    ...JSON.parse(fs.readFileSync(installerPreferencesPath, "utf8")),
  };
} catch {}

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
if (process.platform === "win32") app.setAppUserModelId(APP_USER_MODEL_ID);

let mainWindow;
let tray;
let isQuitting = false;
let lockStore;
let accessKeyStore;
let appGuardStore;
let accessKeyPresence = null;
let accessKeyMonitor;
let accessKeyRefreshActive = false;
let locked = false;
let blurTimer;
let failedAttempts = [];
let pendingDeepLink = "";
let pendingNotificationRoute = "";
let pendingDisplaySourceId = "";
let pendingShareTarget = "";
let trayUnread = 0;
const messageWindows = new Set();
const activeNotifications = new Set();
let updateState = {
  status: "idle",
  currentVersion: app.getVersion(),
  availableVersion: null,
  percent: 0,
  message: "",
};

const REMOVABLE_DRIVE_SCRIPT = [
  "$ErrorActionPreference='SilentlyContinue'",
  "$items=@()",
  "Get-Disk | Where-Object { $_.BusType -in @('USB','SD','MMC') } | ForEach-Object { $disk=$_; Get-Partition -DiskNumber $disk.Number | Where-Object { $_.DriveLetter } | ForEach-Object { $volume=Get-Volume -DriveLetter $_.DriveLetter; $items += [PSCustomObject]@{ root=\"$($_.DriveLetter):\\\"; label=[string]$volume.FileSystemLabel; serial=[string]$volume.UniqueId; size=[int64]$volume.Size; free=[int64]$volume.SizeRemaining; bus=[string]$disk.BusType } } }",
  'if(-not $items){ Get-CimInstance Win32_LogicalDisk -Filter "DriveType=2" | ForEach-Object { $items += [PSCustomObject]@{ root="$($_.DeviceID)\\"; label=[string]$_.VolumeName; serial=[string]$_.VolumeSerialNumber; size=[int64]$_.Size; free=[int64]$_.FreeSpace; bus=\'Removable\' } } }',
  "$items | Sort-Object root -Unique | ConvertTo-Json -Compress",
].join("; ");

async function listRemovableDrives() {
  if (process.platform !== "win32") return [];
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", REMOVABLE_DRIVE_SCRIPT],
      { windowsHide: true, timeout: 10_000, maxBuffer: 512 * 1024 },
    );
    const parsed = stdout.trim() ? JSON.parse(stdout.trim()) : [];
    return (Array.isArray(parsed) ? parsed : [parsed])
      .map((drive) => ({
        root: String(drive.root || "").toUpperCase(),
        label: String(drive.label || "Removable drive"),
        serial: String(drive.serial || ""),
        size: Number(drive.size || 0),
        free: Number(drive.free || 0),
        bus: String(drive.bus || "Removable"),
      }))
      .filter((drive) => /^[A-Z]:\\$/.test(drive.root) && drive.serial);
  } catch {
    return [];
  }
}

function sendUpdateState(patch = {}) {
  updateState = { ...updateState, ...patch, currentVersion: app.getVersion() };
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (updateState.status === "downloading")
      mainWindow.setProgressBar(
        Math.max(0, Math.min(1, updateState.percent / 100)),
      );
    else mainWindow.setProgressBar(-1);
  }
  mainWindow?.webContents.send("updater:state", updateState);
  return updateState;
}

function configureUpdater() {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) {
    sendUpdateState({
      status: "unavailable",
      message: process.env.PORTABLE_EXECUTABLE_FILE
        ? "Install the Setup edition to receive automatic updates."
        : "Update checks are available in packaged builds.",
    });
    return;
  }
  autoUpdater.autoDownload = true;
  // Installation is always an explicit choice in the renderer. Merely closing
  // CrewDeck must never restart the app into an update without consent.
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on("checking-for-update", () =>
    sendUpdateState({ status: "checking", message: "Checking for updates…" }),
  );
  autoUpdater.on("update-available", (info) =>
    sendUpdateState({
      status: "downloading",
      availableVersion: info.version,
      message: `Downloading version ${info.version}…`,
    }),
  );
  autoUpdater.on("download-progress", (progress) =>
    sendUpdateState({
      status: "downloading",
      percent: Math.round(progress.percent || 0),
      message: `Downloading update… ${Math.round(progress.percent || 0)}%`,
    }),
  );
  autoUpdater.on("update-not-available", () =>
    sendUpdateState({
      status: "current",
      availableVersion: null,
      percent: 0,
      message: "You have the latest version.",
    }),
  );
  autoUpdater.on("update-downloaded", (info) =>
    sendUpdateState({
      status: "ready",
      availableVersion: info.version,
      percent: 100,
      message: `Version ${info.version} is ready to install.`,
    }),
  );
  autoUpdater.on("error", (error) =>
    sendUpdateState({
      status: "error",
      message: error?.message || "The update check failed.",
    }),
  );
  setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 10_000);
  setInterval(
    () => autoUpdater.checkForUpdates().catch(() => {}),
    4 * 60 * 60 * 1000,
  );
}

function safeRendererFile(requestUrl) {
  const url = new URL(requestUrl);
  const requested =
    decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
  const candidate = path.resolve(RENDERER_ROOT, requested);
  const relative = path.relative(RENDERER_ROOT, candidate);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
    return null;
  return candidate;
}

function registerAppOrigin() {
  protocol.handle("https", (request) => {
    const url = new URL(request.url);
    if (url.hostname !== APP_HOST)
      return net.fetch(request, { bypassCustomProtocolHandlers: true });
    const filePath = safeRendererFile(request.url);
    if (!filePath) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(filePath).toString());
  });
}

function sendLockState() {
  const keyState = accessKeyStore
    ? accessKeyStore.publicSettings(accessKeyPresence)
    : { enabled: false, present: false };
  mainWindow?.webContents.send("app-lock:state", {
    locked,
    ...lockStore.publicSettings(),
    accessKey: keyState,
  });
  if (mainWindow && !mainWindow.isDestroyed())
    mainWindow.setTitle(
      keyState.enabled && !keyState.present ? "Daily Focus" : "CrewDeck",
    );
  updateTrayMenu();
}

function closePrivateAuxiliaryWindows() {
  for (const child of [...messageWindows]) {
    if (!child.isDestroyed()) child.close();
  }
}

async function refreshAccessKeyPresence({ notify = true } = {}) {
  if (!accessKeyStore || accessKeyRefreshActive) return accessKeyPresence;
  accessKeyRefreshActive = true;
  try {
    const drives = await listRemovableDrives();
    const nextPresence = accessKeyStore.findMatchingDrive(drives);
    const changed =
      String(nextPresence?.serial || "") !==
      String(accessKeyPresence?.serial || "");
    accessKeyPresence = nextPresence;
    appGuardStore?.ensure(accessKeyStore.settings.enabled);
    if (accessKeyStore.settings.enabled) {
      if (nextPresence) {
        if (locked) {
          locked = false;
          failedAttempts = [];
        }
      } else if (!locked) {
        locked = true;
        closePrivateAuxiliaryWindows();
      }
    }
    if (notify && changed) {
      sendLockState();
      if (!locked) {
        if (pendingDeepLink) deliverDeepLink(pendingDeepLink);
        deliverPendingNotificationRoute();
      }
    }
    return accessKeyPresence;
  } finally {
    accessKeyRefreshActive = false;
  }
}

function startAccessKeyMonitor() {
  clearInterval(accessKeyMonitor);
  accessKeyMonitor = setInterval(
    () => refreshAccessKeyPresence().catch(() => {}),
    750,
  );
}

function lockApp() {
  if (accessKeyStore?.settings.enabled && accessKeyPresence) return false;
  if (!lockStore?.settings.enabled || locked) return false;
  locked = true;
  closePrivateAuxiliaryWindows();
  sendLockState();
  return true;
}

function scheduleLock() {
  clearTimeout(blurTimer);
  if (accessKeyStore?.settings.enabled) return;
  if (locked || !lockStore?.settings.enabled) return;
  blurTimer = setTimeout(lockApp, lockStore.settings.timeoutMinutes * 60_000);
}

function showMainWindow() {
  clearTimeout(blurTimer);
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  tray.setImage(buildTrayIcon(trayUnread));
  tray.setToolTip(
    trayUnread > 0
      ? `CrewDeck · ${trayUnread > 99 ? "99+" : trayUnread} unread`
      : "CrewDeck",
  );
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: "Open CrewDeck",
        click: showMainWindow,
      },
      {
        label:
          trayUnread > 0
            ? `Notifications (${trayUnread > 99 ? "99+" : trayUnread})`
            : "Notifications",
        click: () => {
          showMainWindow();
          mainWindow?.webContents.send(
            "desktop:navigate",
            "Notifications.html",
          );
        },
      },
      {
        label: "Set status",
        submenu: [
          ["Free now", 60],
          ["Free later", 240],
          ["Busy", 240],
          ["Do not disturb", 480],
        ]
          .map(([label, minutes]) => ({
            label,
            click: () =>
              mainWindow?.webContents.send("desktop:tray-presence", {
                message: label,
                expiresAt: new Date(
                  Date.now() + minutes * 60_000,
                ).toISOString(),
              }),
          }))
          .concat([
            { type: "separator" },
            {
              label: "Clear status",
              click: () =>
                mainWindow?.webContents.send("desktop:tray-presence", {
                  message: null,
                  expiresAt: null,
                }),
            },
          ]),
      },
      {
        label: accessKeyStore?.settings.enabled
          ? accessKeyPresence
            ? "Access key connected"
            : "Privacy cover active"
          : locked
            ? "App locked"
            : "Lock app",
        enabled: Boolean(
          !accessKeyStore?.settings.enabled &&
            lockStore?.settings.enabled &&
            !locked,
        ),
        click: lockApp,
      },
      { type: "separator" },
      {
        label: "Quit CrewDeck",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function buildTrayIcon(unread = 0) {
  const icon = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16, quality: "best" });
  if (!unread) return icon;
  const bitmap = Buffer.from(icon.toBitmap());
  const width = 16;
  const centerX = 12;
  const centerY = 4;
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      const distance = Math.hypot(x - centerX, y - centerY);
      if (distance > 4.1) continue;
      const offset = (y * width + x) * 4;
      const edge = distance > 3.1;
      bitmap[offset] = edge ? 245 : 255;
      bitmap[offset + 1] = edge ? 247 : 92;
      bitmap[offset + 2] = edge ? 255 : 74;
      bitmap[offset + 3] = 255;
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width: 16, height: 16, scaleFactor: 1 });
}

function createTray() {
  if (tray && !tray.isDestroyed()) return;
  tray = new Tray(buildTrayIcon(trayUnread));
  tray.setToolTip("CrewDeck");
  tray.on("click", showMainWindow);
  tray.on("double-click", showMainWindow);
  updateTrayMenu();
}

function parseDeepLink(value) {
  try {
    const url = new URL(value);
    return DEEP_LINK_SCHEMES.includes(url.protocol.replace(/:$/, ""))
      ? value
      : "";
  } catch {
    return "";
  }
}

function deliverDeepLink(value) {
  const link = parseDeepLink(value);
  if (!link) return;
  pendingDeepLink = link;
  if (!locked && mainWindow && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send("auth:deep-link", pendingDeepLink);
    pendingDeepLink = "";
  }
  showMainWindow();
}

function deliverPendingNotificationRoute() {
  if (
    locked ||
    !pendingNotificationRoute ||
    !mainWindow ||
    mainWindow.webContents.isLoading()
  )
    return;
  mainWindow.webContents.send("desktop:navigate", pendingNotificationRoute);
  pendingNotificationRoute = "";
}

function isTrustedRendererOrigin(value) {
  try {
    const origin = new URL(value).origin;
    return (
      origin === APP_ORIGIN ||
      (isDevelopment && origin === "http://127.0.0.1:5173")
    );
  } catch {
    return false;
  }
}

function configurePermissions() {
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      const origin = new URL(webContents.getURL()).origin;
      callback(
        isTrustedRendererOrigin(origin) &&
          ["media", "display-capture", "notifications"].includes(permission),
      );
    },
  );
  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission, requestingOrigin) => {
      return (
        isTrustedRendererOrigin(requestingOrigin) &&
        ["media", "display-capture", "notifications"].includes(permission)
      );
    },
  );
  session.defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      try {
        if (!isTrustedRendererOrigin(request.securityOrigin)) {
          callback({});
          return;
        }
        const sourceId = pendingDisplaySourceId;
        pendingDisplaySourceId = "";
        if (!sourceId) {
          callback({});
          return;
        }
        const sources = await desktopCapturer.getSources({
          types: ["screen", "window"],
          thumbnailSize: { width: 0, height: 0 },
        });
        const source = sources.find((item) => item.id === sourceId);
        if (!source) {
          callback({});
          return;
        }
        callback({
          video: source,
          ...(request.audioRequested && process.platform === "win32"
            ? { audio: "loopback" }
            : {}),
        });
      } catch {
        callback({});
      }
    },
    { useSystemPicker: false },
  );
}

function createWindow() {
  const launchedHidden = process.argv.includes("--hidden");
  let recoveryAttempted = false;
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1040,
    minHeight: 680,
    title: "CrewDeck",
    icon: ICON_PATH,
    backgroundColor: "#070b16",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#07101f",
      symbolColor: "#d9ebff",
      height: 42,
    },
    show: !launchedHidden,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.removeMenu();
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) && !url.startsWith(APP_ORIGIN))
      shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const allowed = isDevelopment
      ? url.startsWith("http://127.0.0.1:5173")
      : url.startsWith(APP_ORIGIN);
    if (!allowed) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
  mainWindow.webContents.on("did-finish-load", () => {
    sendLockState();
    if (pendingDeepLink && !locked) {
      mainWindow.webContents.send("auth:deep-link", pendingDeepLink);
      pendingDeepLink = "";
    }
    deliverPendingNotificationRoute();
  });
  mainWindow.webContents.on(
    "did-fail-load",
    async (_event, code, description, failedUrl, isMainFrame) => {
      if (!isMainFrame || recoveryAttempted) return;
      recoveryAttempted = true;
      try {
        await session.defaultSession.clearCache();
        await mainWindow.loadURL(
          isDevelopment
            ? "http://127.0.0.1:5173"
            : `${APP_ORIGIN}/index.html?recovered=1`,
        );
      } catch {
        const detail = `${description || "Renderer failed to load"} (${code})`;
        await mainWindow.loadURL(
          `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>CrewDeck startup</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#050914;color:#eef8ff;font:16px/1.6 system-ui}.card{width:min(560px,calc(100% - 48px));padding:30px;border:1px solid #4b91c7;border-radius:24px;background:#0b1c36;text-align:center}button{padding:11px 18px;border:1px solid #72c7ff;border-radius:11px;color:#fff;background:#174677}</style><main class="card"><h1>CrewDeck could not start</h1><p>${detail}</p><button onclick="location.href='${APP_ORIGIN}/index.html?retry=1'">Try again</button></main>`)}`,
        );
      }
    },
  );
  mainWindow.webContents.on("render-process-gone", () => {
    if (!mainWindow?.isDestroyed()) mainWindow.reload();
  });
  mainWindow.on("blur", scheduleLock);
  mainWindow.on("focus", () => clearTimeout(blurTimer));
  mainWindow.on("minimize", lockApp);
  mainWindow.on("close", (event) => {
    if (isQuitting) return;
    if (!Boolean(Number(installerPreferences.background))) {
      isQuitting = true;
      app.quit();
      return;
    }
    event.preventDefault();
    lockApp();
    mainWindow.hide();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  const rendererUrl = isDevelopment
    ? "http://127.0.0.1:5173"
    : `${APP_ORIGIN}/index.html`;
  mainWindow.loadURL(rendererUrl);
  if (isDevelopment) mainWindow.webContents.openDevTools({ mode: "detach" });
}

function createMessageWindow(route = "Messages.html") {
  const child = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    title: "CrewDeck Messages",
    icon: ICON_PATH,
    backgroundColor: "#070b16",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false,
    },
  });
  child.removeMenu();
  child.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) && !url.startsWith(APP_ORIGIN))
      shell.openExternal(url);
    return { action: "deny" };
  });
  messageWindows.add(child);
  child.on("closed", () => messageWindows.delete(child));
  child.webContents.on("did-finish-load", () =>
    child.webContents.send("desktop:navigate", route),
  );
  child.loadURL(
    isDevelopment ? "http://127.0.0.1:5173" : `${APP_ORIGIN}/index.html`,
  );
  return child;
}

function extractShareTarget(argv = []) {
  const candidate = argv.find((value) => {
    try {
      return fs.statSync(value).isFile();
    } catch {
      return false;
    }
  });
  if (candidate && fs.statSync(candidate).size <= 10 * 1024 * 1024)
    pendingShareTarget = candidate;
}

function setupIpc() {
  const {createLibrary}=require("./software-library");
  const library=createLibrary(path.join(app.getPath("userData"),"SoftwareLibrary"),{
    origin:APP_ORIGIN,
    allow:()=>!locked,
    externalRoots:process.platform==="win32"?["D:\\Other Apps",path.join(app.getPath("home"),"Other Apps")]:[],
    launch:async file=>{const error=await shell.openPath(file);if(error)throw Error("Unable to launch the installed software.");},
    openFolder:async dir=>{const error=await shell.openPath(dir);if(error)throw Error("Unable to open the software folder.");}
  });
  function canManageSoftware(event){
    return process.platform==="win32"&&!locked&&mainWindow&&event.sender===mainWindow.webContents&&event.senderFrame===mainWindow.webContents.mainFrame&&isTrustedRendererOrigin(event.sender.getURL());
  }
  for(const [action,method] of [["state","state"],["install","install"],["run","run"],["folder","folder"]]){
    ipcMain.handle("software:"+action,async(event,id,token)=>{
      if(!canManageSoftware(event))return {ok:false,error:"Unlock the main CrewDeck window first."};
      try{const result=await library[method](id,token);return action==="state"?result:{ok:true,result};}
      catch(error){return {ok:false,error:["No eligible purchase found.","Your session expired. Sign in again.","This version already exists; no files were overwritten.","CrewDeck is locked.","CrewDeck was locked; installation canceled.","No known installation is available.","No installation folder available.","Installation already in progress."].includes(error.message)?error.message:"Software operation failed safely. No existing files were replaced."};}
    });
  }
  function showDesktopNotification(payload = {}) {
    if (!Notification.isSupported())
      return {
        ok: false,
        error: "Windows notifications are not supported on this system.",
      };
    try {
      const hideContent = locked && Boolean(payload.hideWhenLocked);
      const notification = new Notification({
        title: hideContent
          ? "CrewDeck"
          : String(payload.title || "CrewDeck").slice(0, 120),
        body: hideContent
          ? "Unlock CrewDeck to view this notification."
          : String(payload.body || "").slice(0, 500),
        silent: true,
        icon: ICON_PATH,
      });
      activeNotifications.add(notification);
      notification.on("close", () => activeNotifications.delete(notification));
      notification.on("failed", () => activeNotifications.delete(notification));
      notification.on("click", () => {
        activeNotifications.delete(notification);
        showMainWindow();
        if (payload.route) {
          pendingNotificationRoute = String(payload.route);
          deliverPendingNotificationRoute();
        }
      });
      notification.show();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error?.message || "Windows could not show the notification.",
      };
    }
  }
  ipcMain.handle("screen-share:list-sources", async (event) => {
    if (!isTrustedRendererOrigin(event.sender.getURL())) return [];
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 360, height: 203 },
      fetchWindowIcons: true,
    });
    const displays = screen.getAllDisplays();
    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      thumbnail: source.thumbnail.toDataURL(),
      icon: source.appIcon?.toDataURL() || "",
      kind: source.id.startsWith("screen:") ? "screen" : "window",
      display: source.display_id ? displays.find((display) => String(display.id) === String(source.display_id))?.size || null : null,
    }));
  });
  ipcMain.handle("screen-share:select-source", (event, sourceId) => {
    if (!isTrustedRendererOrigin(event.sender.getURL())) return { ok: false };
    if (!/^(screen|window):\d+:/i.test(String(sourceId))) return { ok: false };
    pendingDisplaySourceId = String(sourceId);
    return { ok: true };
  });
  ipcMain.handle("app-lock:get-state", () => ({
    locked,
    ...lockStore.publicSettings(),
    accessKey: accessKeyStore.publicSettings(accessKeyPresence),
  }));
  ipcMain.handle("app-lock:set-pin", (_event, payload = {}) =>
    lockStore.setPin(payload.pin, payload.currentPin),
  );
  ipcMain.handle("app-lock:disable", (_event, payload = {}) => {
    if (accessKeyStore.settings.enabled)
      return {
        ok: false,
        error:
          "Disable the physical access key before removing its recovery PIN.",
      };
    const result = lockStore.disable(payload.pin);
    if (result.ok) {
      locked = false;
      sendLockState();
    }
    return result;
  });
  ipcMain.handle("app-lock:set-timeout", (_event, payload = {}) =>
    lockStore.setTimeoutMinutes(payload.timeoutMinutes),
  );
  ipcMain.handle("app-lock:lock-now", () => ({ ok: lockApp() }));
  ipcMain.handle("app-lock:verify", (_event, payload = {}) => {
    const now = Date.now();
    failedAttempts = failedAttempts.filter((time) => now - time < 60_000);
    if (failedAttempts.length >= 5)
      return { ok: false, error: "Too many attempts. Please wait one minute." };
    if (accessKeyStore.settings.enabled && !accessKeyPresence)
      return {
        ok: false,
        error: "The configured access key is not connected.",
      };
    if (!locked || lockStore.verify(payload.pin)) {
      locked = false;
      failedAttempts = [];
      sendLockState();
      if (pendingDeepLink) deliverDeepLink(pendingDeepLink);
      deliverPendingNotificationRoute();
      return { ok: true };
    }
    failedAttempts.push(now);
    return { ok: false, error: "That PIN is incorrect." };
  });
  // Only this trusted, unlocked main window may configure selected executable paths.
  async function canManageAppGuard(event) {
    if(!appGuardStore || !mainWindow || event.sender!==mainWindow.webContents ||
       !isTrustedRendererOrigin(event.sender.getURL()) || locked || !accessKeyStore.settings.enabled || appGuardStore.publicState().migrating) return false;
    const connected=accessKeyStore.findMatchingDrive(await listRemovableDrives());
    return Boolean(connected);
  }
  ipcMain.handle("app-guard:get-state", (event) => {
    if(!mainWindow || event.sender!==mainWindow.webContents || !isTrustedRendererOrigin(event.sender.getURL())) return {available:false,apps:[],enabled:false};
    return appGuardStore.publicState();
  });
  ipcMain.handle("app-guard:add", async (event) => {
    if(!await canManageAppGuard(event))return {ok:false,error:"Connect your physical access key to edit protected apps."};
    const result=await dialog.showOpenDialog(mainWindow,{title:"Choose apps protected by your access key",properties:["openFile","multiSelections"],filters:[{name:"Windows applications and shortcuts",extensions:["exe","lnk"]}]});
    if(result.canceled)return {ok:true};
    if(!await canManageAppGuard(event))return {ok:false,error:"The key was removed; no apps were added."};
        const targets=[];
    for(const file of result.filePaths){try{targets.push(path.extname(file).toLowerCase()===".lnk"?shell.readShortcutLink(file).target:file);}catch{}}
    return appGuardStore.add(targets);
  });
  async function listGuardRunningApps(){
    try{
      const command="$sid=(Get-Process -Id "+Number(process.pid)+").SessionId; Get-Process | Where-Object { $_.SessionId -eq $sid -and $_.MainWindowHandle -ne 0 -and $_.Path } | Select-Object Id,ProcessName,Path | ConvertTo-Json -Compress";
      const {stdout}=await execFileAsync("powershell.exe",["-NoProfile","-NonInteractive","-Command",command],{windowsHide:true,timeout:6000,maxBuffer:256*1024});
      const raw=stdout.trim()?JSON.parse(stdout.trim()):[];const unique=new Map();
      for(const item of (Array.isArray(raw)?raw:[raw])){
        const exe=allowedExe(item.Path);if(exe&&!unique.has(exe.toLowerCase()))unique.set(exe.toLowerCase(),{pid:Number(item.Id),label:path.win32.basename(exe,".exe"),path:exe});
      }
      return [...unique.values()].sort((a,b)=>a.label.localeCompare(b.label)).slice(0,80);
    }catch{return [];}
  }
  ipcMain.handle("app-guard:list-running", async (event)=>{
    if(!await canManageAppGuard(event))return [];
    return listGuardRunningApps();
  });
  ipcMain.handle("app-guard:add-running", async (event,payload={})=>{
    if(!await canManageAppGuard(event))return {ok:false,error:"Connect your physical key first."};
    const pid=Number(payload.pid);if(!Number.isSafeInteger(pid)||pid<=0)return {ok:false,error:"Choose an open application."};
    const match=(await listGuardRunningApps()).find(item=>item.pid===pid&&item.path===payload.path);
    if(!match||!await canManageAppGuard(event))return {ok:false,error:"The open app or USB key changed. Refresh the list."};
    return appGuardStore.add([match.path]);
  });
  ipcMain.handle("app-guard:remove", async (event, payload={}) => {
    if(!await canManageAppGuard(event))return {ok:false,error:"Connect your physical access key to edit protected apps."};
    return appGuardStore.remove(payload.path);
  });
  ipcMain.handle("app-guard:set-enabled", async (event, payload={}) => {
    if(!await canManageAppGuard(event))return {ok:false,error:"Connect your physical access key to edit protected apps."};
    if(typeof payload.enabled!=="boolean")return {ok:false,error:"Invalid setting."};
    const result=appGuardStore.setEnabled(payload.enabled);appGuardStore.ensure(accessKeyStore.settings.enabled);return result;
  });
  ipcMain.handle("access-key:get-state", () =>
    accessKeyStore.publicSettings(accessKeyPresence),
  );
  ipcMain.handle("access-key:list-drives", async (event) => {
    if (!isTrustedRendererOrigin(event.sender.getURL())) return [];
    return listRemovableDrives();
  });
  ipcMain.handle("access-key:provision", async (event, payload = {}) => {
    if (!isTrustedRendererOrigin(event.sender.getURL()))
      return { ok: false, error: "Access denied." };
    if (!lockStore.settings.enabled)
      return {
        ok: false,
        error: "Enable a local recovery PIN before creating an access key.",
      };
    const drives = await listRemovableDrives();
    const selected = drives.find(
      (drive) => drive.root === String(payload.root || "").toUpperCase(),
    );
    if (!selected)
      return {
        ok: false,
        error: "That removable drive is no longer connected.",
      };
    const result = accessKeyStore.provision(selected);
    if (!result.ok) return result;
    accessKeyPresence = selected;
    locked = false;
    execFile(
      "attrib.exe",
      ["+h", "+s", result.keyPath],
      {
        windowsHide: true,
      },
      () => {},
    );
    sendLockState();
    return {
      ok: true,
      settings: accessKeyStore.publicSettings(accessKeyPresence),
    };
  });
  ipcMain.handle("access-key:disable", async (event) => {
    if (!isTrustedRendererOrigin(event.sender.getURL()))
      return { ok: false, error: "Access denied." };
    const drives = await listRemovableDrives();
    const result = accessKeyStore.disable(drives);
    if (!result.ok) return result;
    accessKeyPresence = null;
    appGuardStore?.setEnabled(false);appGuardStore?.ensure(false);
    locked = false;
    sendLockState();
    return result;
  });
  ipcMain.handle("access-key:recover", async (event, payload = {}) => {
    if (!isTrustedRendererOrigin(event.sender.getURL()))
      return { ok: false, error: "Access denied." };
    const now = Date.now();
    failedAttempts = failedAttempts.filter((time) => now - time < 60_000);
    if (failedAttempts.length >= 5)
      return { ok: false, error: "Too many attempts. Please wait one minute." };
    if (!lockStore.verify(payload.pin)) {
      failedAttempts.push(now);
      return { ok: false, error: "That recovery PIN is incorrect." };
    }
    accessKeyStore.disable([]);
    accessKeyPresence = null;
    appGuardStore?.setEnabled(false);appGuardStore?.ensure(false);
    locked = false;
    failedAttempts = [];
    sendLockState();
    return { ok: true };
  });
  ipcMain.handle("desktop:notify", (_event, payload = {}) =>
    showDesktopNotification(payload),
  );
  ipcMain.handle("desktop:notification-status", () => ({
    supported: Notification.isSupported(),
    platform: process.platform,
    appUserModelId: APP_USER_MODEL_ID,
  }));
  ipcMain.on("desktop:set-unread", (_event, value) => {
    trayUnread = Math.max(0, Math.floor(Number(value) || 0));
    updateTrayMenu();
  });
  ipcMain.on("desktop:set-taskbar-progress", (_event, value) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const progress = Number(value);
    mainWindow.setProgressBar(
      Number.isFinite(progress) && progress >= 0
        ? Math.max(0, Math.min(1, progress))
        : -1,
    );
  });
  ipcMain.handle("desktop:test-notification", () =>
    showDesktopNotification({
      title: "Notifications are working",
      body: "CrewDeck can send Windows notifications from this computer.",
      route: "AppSettings.html",
    }),
  );
  ipcMain.handle("system:get-startup", () => ({
    enabled: app.getLoginItemSettings().openAtLogin,
  }));
  ipcMain.handle("system:get-install-info", () => ({
    version: app.getVersion(),
    edition: process.env.PORTABLE_EXECUTABLE_FILE ? "Portable" : "Setup",
    executablePath: app.getPath("exe"),
    uninstallHelp:
      "Windows Settings → Apps → Installed apps → CrewDeck → Uninstall",
  }));
  ipcMain.handle("system:get-power-state", () => ({
    onBattery: powerMonitor.isOnBatteryPower(),
  }));
  ipcMain.handle("system:set-startup", (_event, enabled) => {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
    });
    return { ok: true, enabled: app.getLoginItemSettings().openAtLogin };
  });
  ipcMain.handle("installer:get-preferences", () => installerPreferences);
  ipcMain.handle("installer:acknowledge-preferences", () => {
    installerPreferences.applied = true;
    try {
      fs.writeFileSync(
        installerPreferencesPath,
        JSON.stringify(installerPreferences, null, 2),
      );
    } catch {}
    return { ok: true };
  });
  ipcMain.handle("desktop:open-message-window", (_event, route) => {
    createMessageWindow(String(route || "Messages.html"));
    return { ok: true };
  });
  ipcMain.handle("desktop:get-share-target", () => {
    if (!pendingShareTarget) return null;
    const target = pendingShareTarget;
    pendingShareTarget = "";
    try {
      const extension = path.extname(target).toLowerCase();
      const types = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".pdf": "application/pdf",
        ".txt": "text/plain",
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".ogg": "audio/ogg",
        ".webm": "audio/webm",
      };
      const mimeType = types[extension];
      if (!mimeType)
        return { error: "CrewDeck cannot safely share this file type." };
      return {
        name: path.basename(target),
        mimeType,
        base64: fs.readFileSync(target).toString("base64"),
      };
    } catch {
      return { error: "The shared file could not be opened." };
    }
  });
  ipcMain.handle("desktop:repair", async () => {
    await session.defaultSession.clearCache();
    await session.defaultSession.clearStorageData({
      storages: ["serviceworkers", "cachestorage"],
    });
    return { ok: true };
  });
  ipcMain.handle("desktop:set-global-ptt", (_event, accelerator) => {
    globalShortcut.unregister("Control+Shift+Space");
    const value = String(accelerator || "Control+Shift+Space");
    try {
      return {
        ok: globalShortcut.register(value, () => {
          mainWindow?.webContents.send("desktop:global-ptt");
          for (const window of messageWindows)
            window.webContents.send("desktop:global-ptt");
        }),
      };
    } catch {
      return { ok: false };
    }
  });
  ipcMain.on("desktop:open-external", (_event, value) => {
    try {
      const url = new URL(String(value));
      if (["https:", "http:"].includes(url.protocol))
        shell.openExternal(url.toString());
    } catch {
      /* Ignore malformed links. */
    }
  });
  ipcMain.handle("updater:get-state", () => updateState);
  ipcMain.handle("updater:check", async () => {
    if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE)
      return sendUpdateState({
        status: "unavailable",
        message: "Install the Setup edition to receive automatic updates.",
      });
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      sendUpdateState({
        status: "error",
        message: error?.message || "The update check failed.",
      });
    }
    return updateState;
  });
  ipcMain.handle("updater:install", () => {
    if (updateState.status !== "ready")
      return { ok: false, error: "No downloaded update is ready." };
    sendUpdateState({
      status: "installing",
      message: "Restarting to install your update…",
    });
    setTimeout(() => {
      try {
        autoUpdater.quitAndInstall(true, true);
      } catch (error) {
        sendUpdateState({
          status: "error",
          message: error.message || "The update could not start.",
        });
      }
    }, 650);
    return { ok: true };
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    extractShareTarget(argv);
    const link = argv.find((value) => parseDeepLink(value));
    if (link) deliverDeepLink(link);
    else showMainWindow();
  });
  app.on("open-url", (event, url) => {
    event.preventDefault();
    deliverDeepLink(url);
  });
  app.whenReady().then(async () => {
    DEEP_LINK_SCHEMES.forEach((scheme) =>
      app.setAsDefaultProtocolClient(scheme),
    );
    lockStore = new AppLockStore(
      path.join(app.getPath("userData"), "app-lock.json"),
    );
    accessKeyStore = new AccessKeyStore(
      path.join(app.getPath("userData"), "access-key.json"),
    );
    appGuardStore=new AppGuardStore(
      app.getPath("userData"),
      app.isPackaged?path.join(process.resourcesPath,"CrewDeckAppGuard.exe"):path.join(__dirname,"..","native","CrewDeckAppGuard.exe"),
      process.execPath,
    );
    appGuardStore.ensure(accessKeyStore.settings.enabled);
    if (!installerPreferences.applied) {
      app.setLoginItemSettings({
        openAtLogin: Boolean(Number(installerPreferences.startup)),
        path: process.execPath,
        args: Boolean(Number(installerPreferences.startMinimized))
          ? ["--hidden"]
          : [],
      });
    }
    await refreshAccessKeyPresence({ notify: false });
    locked = accessKeyStore.settings.enabled
      ? !accessKeyPresence
      : lockStore.settings.enabled;
    extractShareTarget(process.argv.slice(1));
    const startupLink = process.argv.find((value) => parseDeepLink(value));
    if (startupLink) pendingDeepLink = startupLink;
    registerAppOrigin();
    configurePermissions();
    setupIpc();
    createWindow();
    const publishPowerState = () =>
      mainWindow?.webContents.send("system:power-state", {
        onBattery: powerMonitor.isOnBatteryPower(),
      });
    powerMonitor.on("on-battery", publishPowerState);
    powerMonitor.on("on-ac", publishPowerState);
    createTray();
    startAccessKeyMonitor();
    configureUpdater();
  });
}

app.on("before-quit", () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
});
app.on("activate", showMainWindow);
app.on("window-all-closed", () => {
  // Keep the process and notification-area icon alive after closing the window.
});
app.on("will-quit", () => {
  clearInterval(accessKeyMonitor);
  tray?.destroy();
  tray = null;
});
