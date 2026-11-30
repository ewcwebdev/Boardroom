const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  globalShortcut,
  session,
  powerSaveBlocker,
  safeStorage,
  desktopCapturer,
} = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const isPackaged = app.isPackaged;
let mainWindow = null;
let tvWindow = null;
let powerBlockerId = null;

const activeRecordings = new Map();

const DEFAULT_CONFIG = {
  apiBaseUrl: isPackaged
    ? 'https://ewc-api-backend-btecd5gtajbhevfx.canadaeast-01.azurewebsites.net/api'
    : 'http://127.0.0.1:7071/api',
  kioskApiKeyEnc: '',
  kioskApiKeyPlain: '',
  adminPin: '9999',
  swapDisplays: false,
  uiZoom: 1.0,
  volume: 85,
  preferredMicLabel: '',
  preferredSpeakerLabel: '',
  preferredCameraLabel: '',
};

function getConfigPath() {
  return path.join(app.getPath('userData'), 'kiosk-config.json');
}

function getRecordingsDir() {
  const dir = path.join(app.getPath('userData'), 'recordings');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function loadRawConfig() {
  try {
    const filePath = getConfigPath();
    if (!fs.existsSync(filePath)) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { ...DEFAULT_CONFIG, ...parsed };
  } catch (err) {
    console.warn('[KioskConfig] Could not read config, using defaults:', err.message);
    return { ...DEFAULT_CONFIG };
  }
}

function getDecryptedKioskKey(rawCfg) {
  if (process.env.EWC_KIOSK_API_KEY) {
    return process.env.EWC_KIOSK_API_KEY.trim();
  }
  if (rawCfg.kioskApiKeyEnc && safeStorage.isEncryptionAvailable()) {
    try {
      return safeStorage.decryptString(Buffer.from(rawCfg.kioskApiKeyEnc, 'base64')).trim();
    } catch (err) {
      console.warn('[KioskConfig] Failed to decrypt kiosk key:', err.message);
    }
  }
  return String(rawCfg.kioskApiKeyPlain || '').trim();
}

function getPublicConfig(rawCfg = loadRawConfig()) {
  const hasKioskApiKey = Boolean(getDecryptedKioskKey(rawCfg));
  return {
    apiBaseUrl: rawCfg.apiBaseUrl,
    hasKioskApiKey,
    adminPin: rawCfg.adminPin || '9999',
    swapDisplays: Boolean(rawCfg.swapDisplays),
    uiZoom: Number(rawCfg.uiZoom || 1.0),
    volume: Number(rawCfg.volume ?? 85),
    preferredMicLabel: String(rawCfg.preferredMicLabel || ''),
    preferredSpeakerLabel: String(rawCfg.preferredSpeakerLabel || ''),
    preferredCameraLabel: String(rawCfg.preferredCameraLabel || ''),
    appVersion: app.getVersion(),
  };
}

function saveConfigPatch(patch = {}) {
  const current = loadRawConfig();
  const next = { ...current };

  if (patch.apiBaseUrl !== undefined) {
    next.apiBaseUrl = String(patch.apiBaseUrl).trim().replace(/\/+$/, '');
  }
  if (patch.kioskApiKey !== undefined && String(patch.kioskApiKey).trim() !== '') {
    const cleanKey = String(patch.kioskApiKey).trim();
    if (safeStorage.isEncryptionAvailable()) {
      next.kioskApiKeyEnc = safeStorage.encryptString(cleanKey).toString('base64');
      next.kioskApiKeyPlain = '';
    } else {
      next.kioskApiKeyPlain = cleanKey;
      next.kioskApiKeyEnc = '';
    }
  }
  if (patch.adminPin !== undefined && /^\d{4}$/.test(String(patch.adminPin).trim())) {
    next.adminPin = String(patch.adminPin).trim();
  }
  if (patch.swapDisplays !== undefined) {
    next.swapDisplays = Boolean(patch.swapDisplays);
  }
  if (patch.uiZoom !== undefined) {
    next.uiZoom = Math.max(0.75, Math.min(1.25, Number(patch.uiZoom) || 1.0));
  }
  if (patch.volume !== undefined) {
    next.volume = Math.max(0, Math.min(100, Number(patch.volume)));
  }
  if (patch.preferredMicLabel !== undefined) {
    next.preferredMicLabel = String(patch.preferredMicLabel);
  }
  if (patch.preferredSpeakerLabel !== undefined) {
    next.preferredSpeakerLabel = String(patch.preferredSpeakerLabel);
  }
  if (patch.preferredCameraLabel !== undefined) {
    next.preferredCameraLabel = String(patch.preferredCameraLabel);
  }

  fs.writeFileSync(getConfigPath(), JSON.stringify(next, null, 2), 'utf8');

  const pub = getPublicConfig(next);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(pub.uiZoom);
    mainWindow.webContents.send('onConfigUpdated', pub);
  }
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onConfigUpdated', pub);
  }
  return pub;
}

function resolveApiBase(rawCfg) {
  return rawCfg.apiBaseUrl
    .replace(/\/+$/, '')
    .replace(/^http:\/\/localhost(?=[:/]|$)/i, 'http://127.0.0.1');
}

async function callToolboxBackend(method, queryOrAction, bodyObj = null) {
  const rawCfg = loadRawConfig();
  const key = getDecryptedKioskKey(rawCfg);

  if (!key) {
    const err = new Error(
      'KIOSK_UNCONFIGURED: Kiosk API Key is not set yet. Open System Admin Center (5-tap logo) to configure.'
    );
    err.code = 'KIOSK_UNCONFIGURED';
    throw err;
  }

  const base = resolveApiBase(rawCfg);
  const url =
    method === 'GET'
      ? `${base}/boardroomKiosk?action=${encodeURIComponent(queryOrAction)}`
      : `${base}/boardroomKiosk`;

  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Kiosk-Key': key,
      },
      ...(method === 'POST'
        ? { body: JSON.stringify({ action: queryOrAction, ...(bodyObj || {}) }) }
        : {}),
    });
  } catch (netErr) {
    const causeMsg = netErr?.cause?.message || netErr?.message || 'Network error';
    console.error(`[Backend] Fetch failed for ${url}:`, causeMsg);
    throw new Error(`Cannot reach ${url} (${causeMsg})`);
  }

  const rawText = await res.text();
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    const detail = data.error || rawText || `HTTP ${res.status}`;
    console.error(`[Backend] ${method} ${url} returned ${res.status}:`, detail);
    throw new Error(`HTTP ${res.status}: ${detail}`);
  }
  return data;
}

// --- LOCAL CRASH-PROOF RECORDING & GEMINI AI MINUTES UPLOAD ---
ipcMain.handle('recording-start', (_event, { committeeName }) => {
  const recId = `rec_${Date.now()}`;
  const safeName = String(committeeName || 'meeting')
    .replace(/[^a-z0-9]+/gi, '_')
    .toLowerCase();
  const filePath = path.join(getRecordingsDir(), `${recId}_${safeName}.webm`);
  fs.writeFileSync(filePath, Buffer.alloc(0));
  activeRecordings.set(recId, { filePath, bytes: 0, committeeName: committeeName || '' });
  return { recordingId: recId, filePath };
});

ipcMain.handle('recording-chunk', (_event, { recordingId, chunk }) => {
  const rec = activeRecordings.get(recordingId);
  if (!rec || !chunk) return { ok: false };
  const buf = Buffer.from(chunk);
  fs.appendFileSync(rec.filePath, buf);
  rec.bytes += buf.length;
  return { ok: true, bytes: rec.bytes };
});

ipcMain.handle('recording-discard', (_event, { recordingId }) => {
  const rec = activeRecordings.get(recordingId);
  if (rec) {
    try {
      if (fs.existsSync(rec.filePath)) fs.unlinkSync(rec.filePath);
    } catch {}
    activeRecordings.delete(recordingId);
  }
  return { discarded: true };
});

ipcMain.handle('recording-generate-minutes', async (_event, payload) => {
  const { recordingId, committeeName, meetingId, speakerLog, remoteAttendees } = payload || {};
  const rec = activeRecordings.get(recordingId);
  if (!rec || !fs.existsSync(rec.filePath)) {
    throw new Error('Recording file not found on disk.');
  }

  const rawCfg = loadRawConfig();
  const key = getDecryptedKioskKey(rawCfg);
  if (!key) {
    throw new Error('Kiosk API Key is not configured.');
  }

  const audioBuffer = fs.readFileSync(rec.filePath);
  if (audioBuffer.length < 1024) {
    throw new Error('Recording is too short or empty to generate minutes.');
  }

  const formData = new FormData();
  formData.append('committeeName', String(committeeName || rec.committeeName || 'Committee'));
  if (meetingId) formData.append('meetingId', String(meetingId));
  formData.append('speakerLog', JSON.stringify(Array.isArray(speakerLog) ? speakerLog : []));
  formData.append(
    'remoteAttendees',
    JSON.stringify(Array.isArray(remoteAttendees) ? remoteAttendees : [])
  );
  const blob = new Blob([audioBuffer], { type: 'audio/webm' });
  formData.append('file', blob, path.basename(rec.filePath));

  const url = `${resolveApiBase(rawCfg)}/generateMinutes`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'X-Kiosk-Key': key,
    },
    body: formData,
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {}

  if (!res.ok) {
    throw new Error(data.error || rawText || `AI Minutes generation failed (HTTP ${res.status})`);
  }

  try {
    fs.unlinkSync(rec.filePath);
  } catch {}
  activeRecordings.delete(recordingId);

  return data;
});

// --- IPC HANDLERS: CONFIG, BACKEND & ATTENDANCE ---
ipcMain.handle('get-kiosk-config', () => getPublicConfig());

ipcMain.handle('save-kiosk-config', (_event, patch) => {
  const updated = saveConfigPatch(patch);
  if (patch?.swapDisplays !== undefined) {
    positionWindowsToDisplays();
  }
  return updated;
});

ipcMain.handle('swap-displays', () => {
  const current = loadRawConfig();
  const updated = saveConfigPatch({ swapDisplays: !current.swapDisplays });
  positionWindowsToDisplays();
  return updated;
});

ipcMain.on('set-ui-zoom', (_event, zoomFactor) => {
  saveConfigPatch({ uiZoom: zoomFactor });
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

ipcMain.handle('kiosk-get-roster', async (_event, { committeeName }) => {
  return await callToolboxBackend('POST', 'get_roster', { committeeName });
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

ipcMain.on('start-meeting', (_event, data) => {
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onMeetingStarted', data.committee || data);
  }
});

ipcMain.on('end-meeting', () => {
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('onMeetingEnded');
  }
});

ipcMain.on('call-ended-remotely', (_event, reason) => {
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
  saveConfigPatch({ volume: level });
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