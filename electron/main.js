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
const TV_LABEL_REGEX = /\b(tv|hisense|roku|samsung|lg\s*tv|sony|vizio|tcl|philips|sharp|insignia|toshiba)\b/i;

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

function findMatchingDisplay(displays, savedId, savedLabel, excludeId = null) {
  const candidates = displays.filter((d) => String(d.id) !== String(excludeId));
  if (savedId) {
    const byId = candidates.find((d) => String(d.id) === String(savedId));
    if (byId) return byId;
  }
  const cleanLabel = String(savedLabel || '').trim().toLowerCase();
  if (cleanLabel) {
    const byLabel = candidates.find(
      (d) => String(d.label || '').trim().toLowerCase() === cleanLabel
    );
    if (byLabel) return byLabel;
  }
  return null;
}

function getTargetDisplays() {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const secondary = displays.find((d) => d.id !== primary.id) || primary;
  const cfg = loadRawConfig();
  const hasMultipleDisplays = displays.length > 1;

  if (!hasMultipleDisplays) {
    return {
      touchDisplay: primary,
      tvDisplay: primary,
      hasMultipleDisplays: false,
      resolutionReason: 'single-display',
    };
  }

  // Priority 1: Saved hardware pins (survives app updates & Windows primary/secondary swaps)
  let pinnedTouch = findMatchingDisplay(displays, cfg.touchDisplayId, cfg.touchDisplayLabel);
  let pinnedTv = findMatchingDisplay(
    displays,
    cfg.tvDisplayId,
    cfg.tvDisplayLabel,
    pinnedTouch ? pinnedTouch.id : null
  );

  if (pinnedTouch || pinnedTv) {
    if (!pinnedTouch && pinnedTv) {
      pinnedTouch = displays.find((d) => d.id !== pinnedTv.id) || primary;
    }
    if (!pinnedTv && pinnedTouch) {
      pinnedTv = displays.find((d) => d.id !== pinnedTouch.id) || secondary;
    }
    if (pinnedTouch && pinnedTv && pinnedTouch.id !== pinnedTv.id) {
      return {
        touchDisplay: pinnedTouch,
        tvDisplay: pinnedTv,
        hasMultipleDisplays: true,
        resolutionReason: 'pinned',
      };
    }
  }

  // Priority 2: Windows hardware touch capability detection
  const touchDisplays = displays.filter((d) => d.touchSupport === 'available');
  if (touchDisplays.length === 1) {
    const touchDisplay = touchDisplays[0];
    const tvDisplay = displays.find((d) => d.id !== touchDisplay.id) || secondary;
    return {
      touchDisplay,
      tvDisplay,
      hasMultipleDisplays: true,
      resolutionReason: 'touch-detected',
    };
  }

  // Priority 3: TV monitor model label heuristic (e.g., Hisense, Roku, Samsung TV)
  const tvNamedDisplays = displays.filter((d) => TV_LABEL_REGEX.test(String(d.label || '')));
  if (tvNamedDisplays.length === 1) {
    const tvDisplay = tvNamedDisplays[0];
    const touchDisplay = displays.find((d) => d.id !== tvDisplay.id) || primary;
    return {
      touchDisplay,
      tvDisplay,
      hasMultipleDisplays: true,
      resolutionReason: 'tv-label-detected',
    };
  }

  // Priority 4: Primary / Secondary fallback with swapDisplays flag
  const touchDisplay = cfg.swapDisplays ? secondary : primary;
  const tvDisplay = cfg.swapDisplays ? primary : secondary;
  return {
    touchDisplay,
    tvDisplay,
    hasMultipleDisplays: true,
    resolutionReason: 'default',
  };
}

function formatDisplaySummary(d) {
  if (!d) return 'Unknown Display';
  const label = String(d.label || '').trim() || `Display ${d.id}`;
  const res = d.bounds ? `${d.bounds.width}x${d.bounds.height}` : '';
  const touchTag = d.touchSupport === 'available' ? ' · Touch' : '';
  return res ? `${label} (${res}${touchTag})` : label;
}

function getEnrichedPublicConfig() {
  const pub = getPublicConfig();
  let touchDisplaySummary = 'Primary Display';
  let tvDisplaySummary = 'Secondary Display';
  let displayMatchMode = 'default';

  try {
    if (app.isReady()) {
      const { touchDisplay, tvDisplay, hasMultipleDisplays, resolutionReason } = getTargetDisplays();
      touchDisplaySummary = formatDisplaySummary(touchDisplay);
      tvDisplaySummary = hasMultipleDisplays
        ? formatDisplaySummary(tvDisplay)
        : 'Single Display Mode';
      displayMatchMode = resolutionReason;
    }
  } catch {}

  return {
    ...pub,
    touchDisplaySummary,
    tvDisplaySummary,
    displayMatchMode,
  };
}

function broadcastConfig(pub = getEnrichedPublicConfig()) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(pub.uiZoom);
    mainWindow.webContents.send('onConfigUpdated', pub);
  }
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onConfigUpdated', pub);
  }
  return pub;
}

function applyConfigPatch(patch = {}) {
  saveConfigPatch(patch);
  return broadcastConfig(getEnrichedPublicConfig());
}

function placeWindowOnDisplay(win, display, useKiosk) {
  if (!win || win.isDestroyed() || !display?.bounds) return;
  try {
    if (win.isKiosk()) win.setKiosk(false);
    if (win.isFullScreen()) win.setFullScreen(false);
    if (win.isMaximized()) win.unmaximize();
  } catch {}

  const { x, y, width, height } = display.bounds;
  win.setPosition(x, y);
  win.setBounds({ x, y, width, height });

  if (useKiosk) {
    win.setKiosk(true);
  }
}

function positionWindowsToDisplays() {
  const { touchDisplay, tvDisplay, hasMultipleDisplays } = getTargetDisplays();
  const useKiosk = isPackaged || hasMultipleDisplays;

  placeWindowOnDisplay(mainWindow, touchDisplay, useKiosk);
  placeWindowOnDisplay(tvWindow, tvDisplay, useKiosk);
  broadcastConfig(getEnrichedPublicConfig());
}

registerRecordingIpcHandlers(ipcMain);
const updater = initKioskUpdater({ ipcMain, getMainWindow: () => mainWindow });

// --- IPC HANDLERS: CONFIG, BACKEND & ATTENDANCE ---
ipcMain.handle('get-kiosk-config', () => getEnrichedPublicConfig());

ipcMain.handle('save-kiosk-config', (_event, patch) => {
  const updated = applyConfigPatch(patch);
  if (
    patch?.swapDisplays !== undefined ||
    patch?.touchDisplayId !== undefined ||
    patch?.tvDisplayId !== undefined
  ) {
    positionWindowsToDisplays();
  }
  return updated;
});

ipcMain.handle('swap-displays', () => {
  const current = loadRawConfig();
  const { touchDisplay, tvDisplay, hasMultipleDisplays } = getTargetDisplays();

  const updated = applyConfigPatch(
    hasMultipleDisplays
      ? {
          swapDisplays: !current.swapDisplays,
          touchDisplayId: String(tvDisplay.id),
          touchDisplayLabel: String(tvDisplay.label || ''),
          tvDisplayId: String(touchDisplay.id),
          tvDisplayLabel: String(touchDisplay.label || ''),
        }
      : { swapDisplays: !current.swapDisplays }
  );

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
    x: touchDisplay.bounds.x,
    y: touchDisplay.bounds.y,
    width: useKiosk ? touchDisplay.bounds.width : 1200,
    height: useKiosk ? touchDisplay.bounds.height : 760,
    kiosk: false,
    show: false,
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
  mainWindow.once('ready-to-show', () => {
    const latest = getTargetDisplays();
    placeWindowOnDisplay(mainWindow, latest.touchDisplay, useKiosk);
    mainWindow.webContents.setZoomFactor(cfg.uiZoom || 1.0);
    mainWindow.show();
  });
  attachCrashRecovery(mainWindow, 'Touchscreen');

  tvWindow = new BrowserWindow({
    x: tvDisplay.bounds.x,
    y: tvDisplay.bounds.y,
    width: useKiosk ? tvDisplay.bounds.width : 1120,
    height: useKiosk ? tvDisplay.bounds.height : 680,
    kiosk: false,
    show: false,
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
  tvWindow.once('ready-to-show', () => {
    const latest = getTargetDisplays();
    placeWindowOnDisplay(tvWindow, latest.tvDisplay, useKiosk);
    tvWindow.show();
  });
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
    setTimeout(positionWindowsToDisplays, 1200);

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
