// Keeps the installed app up to date. When a new version is published on GitHub,
// it downloads in the background and installs the next time you close RecordMee.
// Only runs in the installed app (not when started with npm start).
const { app } = require('electron');

function startUpdater(onStatus) {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (i) => onStatus(`Downloading RecordMee ${i.version}...`));
  autoUpdater.on('update-downloaded', (i) => onStatus(`RecordMee ${i.version} is ready. It installs when you close the app.`));
  autoUpdater.on('error', () => onStatus('')); // no internet or no release yet: stay quiet
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 60 * 60 * 1000); // every 6 hours
}

module.exports = { startUpdater };
