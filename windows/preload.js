// Brug tussen de app en Windows: alleen back-upmap kiezen/schrijven/lezen.
// Geen accounts, geen wachtwoorden: de app schrijft naar een map die de
// gebruiker zelf kiest; OneDrive/Google Drive/Dropbox synchroniseert die map.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("magicWindows", {
  backupMap: () => ipcRenderer.invoke("backup-map"),
  kiesBackupMap: () => ipcRenderer.invoke("kies-backup-map"),
  schrijfBackup: (json, csv) => ipcRenderer.invoke("schrijf-backup", json, csv),
  leesBackup: () => ipcRenderer.invoke("lees-backup"),
});
