const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  globalShortcut,
  session,
  powerSaveBlocker,
  desktopCapturer,
} = require('electron');
const path = require('path');
const { loadRawConfig, getPublicConfig, saveConfigPatch } = require('./kioskConfig');
const { callToolboxBackend, registerRecordingIpcHandlers } = require('./kioskApi');
const { initKioskUpdater } = require('./kioskUpdater');

app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const isPackaged = app.isPackaged;
let mainWindow = null;
let tvWindow = null;
let powerBlockerId = null;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function applyConfigPatch(patch = {}) {
  const pub = saveConfigPatch(patch);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(pub.uiZoom);
    mainWindow.webContents.send('onConfigUpdated', pub);
  }
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onConfigUpdated', pub);
  }
  return pub;
}

registerRecordingIpcHandlers(ipcMain);
const updater = initKioskUpdater({ ipcMain, getMainWindow: () => mainWindow });

// --- IPC HANDLERS: CONFIG, BACKEND & ATTENDANCE ---
ipcMain.handle('get-kiosk-config', () => getPublicConfig());

ipcMain.handle('save-kiosk-config', (_event, patch) => {
  const updated = applyConfigPatch(patch);
  if (patch?.swapDisplays !== undefined) {
    positionWindowsToDisplays();
  }
  return updated;
});

ipcMain.handle('swap-displays', () => {
  const current = loadRawConfig();
  const updated = applyConfigPatch({ swapDisplays: !current.swapDisplays });
  positionWindowsToDisplays();
  return updated;
});

ipcMain.on('set-ui-zoom', (_event, zoomFactor) => {
  applyConfigPatch({ uiZoom: zoomFactor });
});

ipcMain.handle('kiosk-bootstrap', async () => {
  return await callToolboxBackend('GET', 'bootstrap');
});

ipcMain.handle('kiosk-check-room', async (_event, { committeeId }) => {
  return await callToolboxBackend('POST', 'check_room', { committeeId });
});

ipcMain.handle('kiosk-verify-pin', async (_event, { committeeId, pin }) => {
  return await callToolboxBackend('POST', 'verify_pin', { committeeId, pin });
});

ipcMain.handle('get-teams-token', async () => {
  return await callToolboxBackend('POST', 'get_acs_token');
});

ipcMain.handle('kiosk-notify-chat', async (_event, payload) => {
  return await callToolboxBackend('POST', 'notify_chat', payload);
});

ipcMain.handle('kiosk-get-roster', async (_event, payload) => {
  const body = typeof payload === 'string' ? { committeeName: payload } : payload || {};
  return await callToolboxBackend('POST', 'get_roster', body);
});

ipcMain.handle('kiosk-save-attendance', async (_event, payload) => {
  return await callToolboxBackend('POST', 'save_attendance', payload);
});

ipcMain.handle('kiosk-heartbeat', async (_event, payload) => {
  try {
    return await callToolboxBackend('POST', 'heartbeat', {
      ...payload,
      appVersion: app.getVersion(),
    });
  } catch {
    return { skipped: true };
  }
});

ipcMain.on('exit-kiosk', () => {
  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
    powerSaveBlocker.stop(powerBlockerId);
  }
  app.quit();
});

ipcMain.on('relaunch-kiosk', () => {
  app.relaunch();
  app.exit(0);
});

function getTargetDisplays() {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const secondary = displays.find((d) => d.id !== primary.id) || primary;
  const cfg = loadRawConfig();
  const hasMultipleDisplays = displays.length > 1;

  const touchDisplay = cfg.swapDisplays && hasMultipleDisplays ? secondary : primary;
  const tvDisplay = cfg.swapDisplays && hasMultipleDisplays ? primary : secondary;
  return { touchDisplay, tvDisplay, hasMultipleDisplays };
}

function positionWindowsToDisplays() {
  const { touchDisplay, tvDisplay, hasMultipleDisplays } = getTargetDisplays();
  const useKiosk = isPackaged || hasMultipleDisplays;

  if (mainWindow && !mainWindow.isDestroyed() && useKiosk) {
    mainWindow.setKiosk(false);
    mainWindow.setBounds(touchDisplay.bounds);
    mainWindow.setKiosk(true);
  }
  if (tvWindow && !tvWindow.isDestroyed() && useKiosk) {
    tvWindow.setKiosk(false);
    tvWindow.setBounds(tvDisplay.bounds);
    tvWindow.setKiosk(true);
  }
}

function attachCrashRecovery(win, roleName) {
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[Kiosk] ${roleName} renderer crashed (${details.reason}). Reloading...`);
    setTimeout(() => {
      if (win && !win.isDestroyed()) win.reload();
    }, 1500);
  });
}

function createDualWindows() {
  const { touchDisplay, tvDisplay, hasMultipleDisplays } = getTargetDisplays();
  const cfg = getPublicConfig();
  const useKiosk = isPackaged || hasMultipleDisplays;

  mainWindow = new BrowserWindow({
    x: useKiosk ? touchDisplay.bounds.x : 40,
    y: useKiosk ? touchDisplay.bounds.y : 40,
    width: useKiosk ? touchDisplay.bounds.width : 1200,
    height: useKiosk ? touchDisplay.bounds.height : 760,
    kiosk: useKiosk,
    frame: !useKiosk,
    autoHideMenuBar: true,
    title: 'EWC Boardroom — Touchscreen Controller',
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });

  if (isPackaged) {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  } else {
    mainWindow.loadURL('http://localhost:5173');
  }
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.webContents.setZoomFactor(cfg.uiZoom || 1.0);
  });
  attachCrashRecovery(mainWindow, 'Touchscreen');

  tvWindow = new BrowserWindow({
    x: useKiosk ? tvDisplay.bounds.x : 120,
    y: useKiosk ? tvDisplay.bounds.y : 90,
    width: useKiosk ? tvDisplay.bounds.width : 1120,
    height: useKiosk ? tvDisplay.bounds.height : 680,
    kiosk: useKiosk,
    frame: !useKiosk,
    autoHideMenuBar: true,
    title: 'EWC Boardroom — Wall TV Display',
    backgroundColor: '#020617',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });

  if (isPackaged) {
    tvWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
      query: { screen: 'tv' },
    });
  } else {
    tvWindow.loadURL('http://localhost:5173/?screen=tv');
  }
  attachCrashRecovery(tvWindow, 'Wall TV');
}

if (gotTheLock) {
  app.whenReady().then(() => {
    powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');

    const ALLOWED_PERMISSIONS = new Set([
      'media',
      'mediaKeySystem',
      'audioCapture',
      'videoCapture',
      'display-capture',
    ]);

    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
      return ALLOWED_PERMISSIONS.has(permission);
    });

    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(ALLOWED_PERMISSIONS.has(permission));
    });

    session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => {
          if (sources && sources.length > 0) {
            callback({ video: sources[0], audio: 'loopback' });
          } else {
            callback({});
          }
        })
        .catch(() => callback({}));
    });

    createDualWindows();

    screen.on('display-added', () => setTimeout(positionWindowsToDisplays, 1000));
    screen.on('display-removed', () => setTimeout(positionWindowsToDisplays, 1000));
    screen.on('display-metrics-changed', () => setTimeout(positionWindowsToDisplays, 500));

    if (isPackaged) {
      globalShortcut.register('CommandOrControl+W', () => {});
      globalShortcut.register('CommandOrControl+R', () => {});
      globalShortcut.register('F5', () => {});
    }
  });
}

ipcMain.on('start-meeting', (_event, data) => {
  updater.setMeetingActive(true);
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onMeetingStarted', data.committee || data);
  }
});

ipcMain.on('end-meeting', () => {
  updater.setMeetingActive(false);
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onMeetingEnded');
  }
});

ipcMain.on('call-ended-remotely', (_event, reason) => {
  updater.setMeetingActive(false);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('onCallEndedRemotely', reason);
  }
});

ipcMain.on('toggle-pip', (_event, isVisible) => {
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onPipToggled', isVisible);
  }
});

ipcMain.on('set-volume', (_event, level) => {
  applyConfigPatch({ volume: level });
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onVolumeChanged', level);
  }
});

ipcMain.on('broadcast-roster', (_event, data) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('onRosterReceived', data);
  }
});

ipcMain.on('trigger-call-action', (_event, payload) => {
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onCallActionTriggered', payload);
  }
});

ipcMain.on('request-diagnostics', () => {
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onDiagnosticsRequested');
  }
});

ipcMain.on('broadcast-diagnostics', (_event, data) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('onDiagnosticsReceived', data);
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
    powerSaveBlocker.stop(powerBlockerId);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
