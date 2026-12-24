const { app, BrowserWindow, Menu, dialog, net, protocol, session, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { setupSerial } = require("./serial");

const APP_HOST = "jembatan";
const APP_ORIGIN = `app://${APP_HOST}`;
const DEFAULT_SERVER = "https://jembatan-timbang-eight.vercel.app/api";
const RENDERER = path.join(__dirname, "renderer");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Dua jendela akan berebut port timbangan.
if (!app.requestSingleInstanceLock()) app.quit();

let mainWindow = null;
let serverUrl = DEFAULT_SERVER;

const userFile = (name) => path.join(app.getPath("userData"), name);

function readJson(name) {
  try {
    return JSON.parse(fs.readFileSync(userFile(name), "utf8"));
  } catch {
    return null;
  }
}

function writeJson(name, value) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(userFile(name), JSON.stringify(value, null, 2));
}

function loadServerUrl() {
  if (!fs.existsSync(userFile("pengaturan.json"))) {
    writeJson("pengaturan.json", { serverUrl: DEFAULT_SERVER });
  }
  try {
    const url = new URL(readJson("pengaturan.json").serverUrl);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("protokol");
    return url.href.replace(/\/+$/, "");
  } catch {
    dialog.showErrorBox(
      "Pengaturan server tidak valid",
      `Periksa ${userFile("pengaturan.json")}\nSementara memakai ${DEFAULT_SERVER}`
    );
    return DEFAULT_SERVER;
  }
}

// API diteruskan lewat proses utama: halaman tetap satu asal (tanpa CORS) dan
// alamat server bisa diganti tanpa membangun ulang aplikasi.
async function forwardApi(request, url) {
  const headers = new Headers(request.headers);
  for (const name of ["origin", "referer", "cookie"]) headers.delete(name);
  const hasBody = !["GET", "HEAD"].includes(request.method);
  return net.fetch(serverUrl + url.pathname.slice("/api".length) + url.search, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    credentials: "omit",
  });
}

function resolvePage(pathname) {
  let relative = decodeURIComponent(pathname).replace(/^\/+|\/+$/g, "") || "index";
  if (!path.extname(relative)) relative += ".html";
  const file = path.join(RENDERER, relative);
  if (!file.startsWith(RENDERER + path.sep) || !fs.existsSync(file)) return null;
  return file;
}

async function handleApp(request) {
  const url = new URL(request.url);
  if (url.host !== APP_HOST) return new Response("Not found", { status: 404 });
  if (url.pathname.startsWith("/api/")) return forwardApi(request, url);
  const file = resolvePage(url.pathname);
  return file ? net.fetch(pathToFileURL(file).toString()) : new Response("Not found", { status: 404 });
}

function createMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: "Aplikasi",
      submenu: [
        { label: "Muat ulang", accelerator: "F5", click: () => mainWindow?.reload() },
        { label: "Buka file pengaturan server", click: () => shell.showItemInFolder(userFile("pengaturan.json")) },
        { label: "Mulai ulang aplikasi", click: () => { app.relaunch(); app.quit(); } },
        { type: "separator" },
        { role: "togglefullscreen", label: "Layar penuh" },
        { role: "quit", label: "Keluar" },
      ],
    },
    { label: "Edit", submenu: [{ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "Tampilan", submenu: [{ role: "zoomIn" }, { role: "zoomOut" }, { role: "resetZoom" }] },
  ]));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    title: "Jembatan Timbang",
    // Timbangan tetap dibaca saat jendela tertutup program lain.
    webPreferences: { backgroundThrottling: false },
  });
  mainWindow.once("ready-to-show", () => {
    mainWindow.maximize();
    mainWindow.show();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${APP_ORIGIN}/`)) event.preventDefault();
  });
  mainWindow.loadURL(`${APP_ORIGIN}/`);
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(() => {
  serverUrl = loadServerUrl();
  protocol.handle("app", handleApp);
  setupSerial(session.defaultSession, {
    dialog,
    getWindow: () => mainWindow,
    isAppOrigin: (origin) => String(origin).startsWith(APP_ORIGIN),
    readSaved: () => readJson("port-timbangan.json"),
    writeSaved: (port) => writeJson("port-timbangan.json", port),
  });
  createMenu();
  createWindow();
});

app.on("window-all-closed", () => app.quit());
