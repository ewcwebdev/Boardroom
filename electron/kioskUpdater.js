const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

function initKioskUpdater({ ipcMain, getMainWindow }) {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  let isMeetingActive = false;
  let pendingInstall = false;
  let installTimer = null;

  let updateState = {
    status: 'idle',
    currentVersion: app.getVersion(),
    availableVersion: '',
    percent: 0,
    message: '',
    checkedAt: '',
  };

  function emitStatus(patch) {
    updateState = { ...updateState, ...patch };
    const win = getMainWindow?.();
    if (win && !win.isDestroyed()) {
      win.webContents.send('onUpdateStatus', updateState);
    }
  }

  function scheduleSilentInstall(delayMs = 5000) {
    if (installTimer) clearTimeout(installTimer);
    installTimer = setTimeout(() => {
      autoUpdater.quitAndInstall(true, true);
    }, delayMs);
  }

  autoUpdater.on('checking-for-update', () => {
    emitStatus({
      status: 'checking',
      message: 'Checking GitHub Releases for updates...',
      checkedAt: new Date().toLocaleTimeString(),
    });
  });

  autoUpdater.on('update-available', (info) => {
    emitStatus({
      status: 'available',
      availableVersion: info?.version || '',
      percent: 0,
      message: `Downloading v${info?.version || 'new'} in background...`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    emitStatus({
      status: 'up-to-date',
      availableVersion: '',
      percent: 0,
      message: `Up to date (v${app.getVersion()})`,
      checkedAt: new Date().toLocaleTimeString(),
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const pct = Math.max(0, Math.min(100, Math.round(progress?.percent || 0)));
    emitStatus({
      status: 'downloading',
      percent: pct,
      message: `Downloading v${updateState.availableVersion || 'update'} (${pct}%)...`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const nextVer = info?.version || updateState.availableVersion || 'update';
    if (!isMeetingActive) {
      pendingInstall = false;
      emitStatus({
        status: 'downloaded',
        availableVersion: nextVer,
        percent: 100,
        message: `Update v${nextVer} ready — installing and restarting in 5s...`,
      });
      scheduleSilentInstall(5000);
    } else {
      pendingInstall = true;
      emitStatus({
        status: 'downloaded',
        availableVersion: nextVer,
        percent: 100,
        message: `Update v${nextVer} ready — will install automatically when meeting ends`,
      });
    }
  });

  autoUpdater.on('error', (err) => {
    emitStatus({
      status: 'error',
      message: err?.message || 'Unable to check for updates.',
      checkedAt: new Date().toLocaleTimeString(),
    });
  });

  async function runCheck() {
    if (!app.isPackaged) {
      const devState = {
        ...updateState,
        status: 'dev',
        message: 'Auto-updates only run in the packaged Windows app.',
        checkedAt: new Date().toLocaleTimeString(),
      };
      emitStatus(devState);
      return devState;
    }

    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      emitStatus({
        status: 'error',
        message: err?.message || 'Update check failed.',
        checkedAt: new Date().toLocaleTimeString(),
      });
    }
    return updateState;
  }

  ipcMain.handle('get-update-status', () => updateState);
  ipcMain.handle('check-for-updates', () => runCheck());
  ipcMain.handle('install-update-now', () => {
    if (updateState.status === 'downloaded') {
      scheduleSilentInstall(300);
      return { ok: true };
    }
    return { ok: false };
  });

  if (app.isPackaged) {
    setTimeout(() => {
      runCheck();
    }, 20000);

    setInterval(() => {
      runCheck();
    }, 30 * 60 * 1000);
  }

  return {
    setMeetingActive(active) {
      const next = Boolean(active);
      isMeetingActive = next;
      if (!next && pendingInstall) {
        pendingInstall = false;
        emitStatus({
          status: 'downloaded',
          message: `Installing v${updateState.availableVersion || 'update'} and restarting...`,
        });
        scheduleSilentInstall(3000);
      }
    },
  };
}

module.exports = { initKioskUpdater };
