// Magic Collectie — Windows-app (Electron-schil om de web-app in web/).
// De collectie start leeg en staat lokaal op deze pc (IndexedDB in de
// gebruikersmap van de app). Er wordt niets naar een account gestuurd;
// alleen kaart-art en prijzen komen van Scryfall.
const { app, BrowserWindow, shell, dialog, ipcMain } = require("electron");
const fs = require("fs");
const path = require("path");

let venster = null;

function maakVenster() {
  venster = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: "#14101d",
    title: "Magic Collectie",
    icon: path.join(__dirname, "build", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  venster.loadFile(path.join(__dirname, "web", "index.html"));

  // Externe links (EDHREC, Scryfall) openen in de standaardbrowser.
  venster.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  venster.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) {
      event.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });

  // Exports (Excel/CSV/decklijsten) netjes als download met opslaan-dialoog.
  venster.webContents.session.on("will-download", (event, item) => {
    const doel = dialog.showSaveDialogSync(venster, {
      title: "Bestand opslaan",
      defaultPath: path.join(app.getPath("downloads"), item.getFilename()),
    });
    if (doel) item.setSavePath(doel);
    else item.cancel();
  });

  venster.on("closed", () => { venster = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (venster) { if (venster.isMinimized()) venster.restore(); venster.focus(); }
  });
  app.whenReady().then(maakVenster);
  app.on("window-all-closed", () => app.quit());
  app.on("activate", () => { if (!venster) maakVenster(); });
}

/* ---------- Back-upmap (cloud naar keuze) ----------
   De gebruiker kiest zelf een map, bijvoorbeeld in OneDrive, Google Drive
   of Dropbox. De app schrijft daar alleen twee back-upbestanden; het
   cloudprogramma van de gebruiker synchroniseert de map zelf. */
function configPad() { return path.join(app.getPath("userData"), "instellingen.json"); }
function leesConfig() {
  try { return JSON.parse(fs.readFileSync(configPad(), "utf8")); } catch (e) { return {}; }
}
function schrijfConfig(cfg) {
  fs.mkdirSync(path.dirname(configPad()), { recursive: true });
  fs.writeFileSync(configPad(), JSON.stringify(cfg, null, 2));
}
ipcMain.handle("backup-map", () => leesConfig().backupMap || null);
ipcMain.handle("kies-backup-map", async () => {
  const res = await dialog.showOpenDialog(venster, {
    title: "Kies je back-upmap (bijv. in OneDrive, Google Drive of Dropbox)",
    properties: ["openDirectory", "createDirectory"],
  });
  if (res.canceled || !res.filePaths.length) return leesConfig().backupMap || null;
  const map = res.filePaths[0];
  const cfg = leesConfig(); cfg.backupMap = map; schrijfConfig(cfg);
  return map;
});
ipcMain.handle("schrijf-backup", (event, json, csv) => {
  const map = leesConfig().backupMap;
  if (!map) return { ok: false, reden: "geen-map" };
  try {
    fs.mkdirSync(map, { recursive: true });
    fs.writeFileSync(path.join(map, "magic-collectie-backup.json"), json);
    fs.writeFileSync(path.join(map, "magic-collectie-backup.csv"), csv);
    return { ok: true, map };
  } catch (e) { return { ok: false, reden: String(e.message || e) }; }
});
ipcMain.handle("lees-backup", () => {
  const map = leesConfig().backupMap;
  if (!map) return { ok: false, reden: "geen-map" };
  try {
    const json = fs.readFileSync(path.join(map, "magic-collectie-backup.json"), "utf8");
    return { ok: true, map, json };
  } catch (e) { return { ok: false, reden: "niet-gevonden" }; }
});
