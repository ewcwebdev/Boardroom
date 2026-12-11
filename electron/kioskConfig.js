const { app, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const DEFAULT_CONFIG = {
  apiBaseUrl: app.isPackaged
    ? 'https://ewc-api-backend-btecd5gtajbhevfx.canadaeast-01.azurewebsites.net/api'
    : 'http://127.0.0.1:7071/api',
  kioskApiKeyEnc: '',
  kioskApiKeyPlain: '',
  adminPin: '9999',
  swapDisplays: false,
  touchDisplayId: '',
  touchDisplayLabel: '',
  tvDisplayId: '',
  tvDisplayLabel: '',
  uiZoom: 1.0,
  volume: 85,
  preferredMicLabel: '',
  preferredSpeakerLabel: '',
  preferredCameraLabel: '',
};

function getConfigPath() {
  return path.join(app.getPath('userData'), 'kiosk-config.json');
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
    touchDisplayId: String(rawCfg.touchDisplayId || ''),
    touchDisplayLabel: String(rawCfg.touchDisplayLabel || ''),
    tvDisplayId: String(rawCfg.tvDisplayId || ''),
    tvDisplayLabel: String(rawCfg.tvDisplayLabel || ''),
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
  if (patch.touchDisplayId !== undefined) {
    next.touchDisplayId = String(patch.touchDisplayId || '');
  }
  if (patch.touchDisplayLabel !== undefined) {
    next.touchDisplayLabel = String(patch.touchDisplayLabel || '');
  }
  if (patch.tvDisplayId !== undefined) {
    next.tvDisplayId = String(patch.tvDisplayId || '');
  }
  if (patch.tvDisplayLabel !== undefined) {
    next.tvDisplayLabel = String(patch.tvDisplayLabel || '');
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

  return getPublicConfig(next);
}

function resolveApiBase(rawCfg) {
  return rawCfg.apiBaseUrl
    .replace(/\/+$/, '')
    .replace(/^http:\/\/localhost(?=[:/]|$)/i, 'http://127.0.0.1');
}

module.exports = {
  DEFAULT_CONFIG,
  getConfigPath,
  loadRawConfig,
  getDecryptedKioskKey,
  getPublicConfig,
  saveConfigPatch,
  resolveApiBase,
};
