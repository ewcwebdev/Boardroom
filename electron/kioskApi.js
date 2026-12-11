const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { loadRawConfig, getDecryptedKioskKey, resolveApiBase } = require('./kioskConfig');

const activeRecordings = new Map();

const LOCAL_RETENTION_DAYS = 7;
const LOCAL_RETENTION_MS = LOCAL_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const LOCAL_PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;
let localPurgeTimerStarted = false;

function getRecordingsDir() {
  const dir = path.join(app.getPath('userData'), 'recordings');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getMetaPath(webmPath) {
  return `${webmPath}.meta.json`;
}

function writeSidecarMeta(webmPath, metaObj) {
  try {
    fs.writeFileSync(getMetaPath(webmPath), JSON.stringify(metaObj, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Recordings] Could not write sidecar meta:', err.message);
  }
}

function readSidecarMeta(webmPath) {
  try {
    const metaPath = getMetaPath(webmPath);
    if (!fs.existsSync(metaPath)) return {};
    return JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
  } catch {
    return {};
  }
}

function deleteRecordingFiles(webmPath) {
  if (!webmPath) return;
  try {
    if (fs.existsSync(webmPath)) fs.unlinkSync(webmPath);
  } catch {}
  try {
    const metaPath = getMetaPath(webmPath);
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
  } catch {}
}

function isActiveRecordingPath(filePath) {
  for (const rec of activeRecordings.values()) {
    if (rec?.filePath === filePath) return true;
  }
  return false;
}

function parseCommitteeFromFileName(fileName) {
  const match = /^rec_\d+_(.+)\.webm$/i.exec(String(fileName || ''));
  if (!match) return 'Committee Meeting';
  return match[1]
    .replace(/_+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function purgeExpiredLocalRecordings() {
  try {
    const dir = getRecordingsDir();
    const entries = fs.readdirSync(dir);
    const now = Date.now();

    for (const entry of entries) {
      const fullPath = path.join(dir, entry);

      if (entry.endsWith('.meta.json')) {
        const pairedWebm = fullPath.slice(0, -'.meta.json'.length);
        if (!fs.existsSync(pairedWebm)) {
          try {
            fs.unlinkSync(fullPath);
          } catch {}
        }
        continue;
      }

      if (!entry.endsWith('.webm')) continue;
      if (isActiveRecordingPath(fullPath)) continue;

      const meta = readSidecarMeta(fullPath);
      let expiresAtMs = null;
      if (meta.expiresAt) {
        const parsed = Date.parse(meta.expiresAt);
        if (!Number.isNaN(parsed)) expiresAtMs = parsed;
      }
      if (expiresAtMs === null) {
        try {
          const stat = fs.statSync(fullPath);
          expiresAtMs = stat.mtimeMs + LOCAL_RETENTION_MS;
        } catch {
          expiresAtMs = null;
        }
      }

      if (expiresAtMs !== null && expiresAtMs <= now) {
        deleteRecordingFiles(fullPath);
      }
    }
  } catch (err) {
    console.warn('[Recordings] Failed during local retention purge:', err.message);
  }
}

function resolveManagedRecordingTarget({ recordingId, fileName }) {
  if (recordingId && activeRecordings.has(recordingId)) {
    const rec = activeRecordings.get(recordingId);
    return {
      filePath: rec.filePath,
      committeeName: rec.committeeName || '',
      fromActiveMap: true,
      recordingId,
    };
  }
  if (fileName) {
    const base = path.basename(String(fileName));
    if (base === String(fileName) && base.endsWith('.webm')) {
      const fullPath = path.join(getRecordingsDir(), base);
      const meta = readSidecarMeta(fullPath);
      return {
        filePath: fullPath,
        committeeName: meta.committeeName || parseCommitteeFromFileName(base),
        fromActiveMap: isActiveRecordingPath(fullPath),
        recordingId: meta.recordingId || '',
      };
    }
  }
  return null;
}

async function uploadFileToSharePointVault({
  filePath,
  committeeName,
  meetingId,
  createNew,
  meetingTitle,
  speakerLog,
  remoteAttendees,
}) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('Recording file not found on disk.');
  }

  const rawCfg = loadRawConfig();
  const key = getDecryptedKioskKey(rawCfg);
  if (!key) {
    throw new Error('Kiosk API Key is not configured.');
  }

  const audioBuffer = fs.readFileSync(filePath);
  if (audioBuffer.length < 1024) {
    throw new Error('Recording is too short or empty to upload.');
  }

  const formData = new FormData();
  formData.append('committeeName', String(committeeName || 'Committee'));
  if (meetingId && !createNew) formData.append('meetingId', String(meetingId));
  if (createNew) formData.append('createNew', 'true');
  if (meetingTitle) formData.append('meetingTitle', String(meetingTitle));
  formData.append('saveOnly', 'true');
  formData.append('speakerLog', JSON.stringify(Array.isArray(speakerLog) ? speakerLog : []));
  formData.append(
    'remoteAttendees',
    JSON.stringify(Array.isArray(remoteAttendees) ? remoteAttendees : [])
  );
  const blob = new Blob([audioBuffer], { type: 'audio/webm' });
  formData.append('file', blob, path.basename(filePath));

  const base = resolveApiBase(rawCfg);
  const url = `${base}/generateMinutes`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'X-Kiosk-Key': key,
      },
      body: formData,
    });
  } catch (netErr) {
    const causeMsg = netErr?.cause?.message || netErr?.message || 'Network error';
    throw new Error(`Could not reach SharePoint Vault (${causeMsg})`);
  }

  const rawText = await res.text();
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {}

  if (!res.ok || !data?.recordingId) {
    throw new Error(
      data.error || rawText || `SharePoint Vault upload failed (HTTP ${res.status})`
    );
  }

  return {
    recordingId: data.recordingId,
    recordingExpiresAt: data.recordingExpiresAt,
    committee: data.committee || committeeName,
    meetingTitle: data.meetingTitle || meetingTitle || '',
    sizeBytes: data.sizeBytes || audioBuffer.length,
  };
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

// --- LOCAL CRASH-PROOF RECORDING & 2-STEP SHAREPOINT VAULT / GEMINI AI UPLOAD ---
function registerRecordingIpcHandlers(ipcMain) {
  purgeExpiredLocalRecordings();
  if (!localPurgeTimerStarted) {
    localPurgeTimerStarted = true;
    const timer = setInterval(purgeExpiredLocalRecordings, LOCAL_PURGE_INTERVAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
  }

  ipcMain.handle('recording-start', (_event, { committeeName }) => {
    const nowMs = Date.now();
    const recId = `rec_${nowMs}`;
    const safeName = String(committeeName || 'meeting')
      .replace(/[^a-z0-9]+/gi, '_')
      .toLowerCase();
    const filePath = path.join(getRecordingsDir(), `${recId}_${safeName}.webm`);
    fs.writeFileSync(filePath, Buffer.alloc(0));

    writeSidecarMeta(filePath, {
      recordingId: recId,
      committeeName: committeeName || 'Committee',
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + LOCAL_RETENTION_MS).toISOString(),
      lastError: '',
    });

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
      deleteRecordingFiles(rec.filePath);
      activeRecordings.delete(recordingId);
    }
    return { discarded: true };
  });

  ipcMain.handle('recording-keep-local', (_event, { recordingId } = {}) => {
    if (recordingId) {
      activeRecordings.delete(recordingId);
    }
    return { kept: true };
  });

  ipcMain.handle('recording-save-vault-only', async (_event, payload) => {
    const {
      recordingId,
      fileName,
      committeeName,
      meetingId,
      createNew,
      meetingTitle,
      speakerLog,
      remoteAttendees,
    } = payload || {};

    const target = resolveManagedRecordingTarget({ recordingId, fileName });
    if (!target || !fs.existsSync(target.filePath)) {
      throw new Error('Recording file not found on disk.');
    }

    const resolvedCommittee = committeeName || target.committeeName || 'Committee';
    try {
      const vaultRes = await uploadFileToSharePointVault({
        filePath: target.filePath,
        committeeName: resolvedCommittee,
        meetingId,
        createNew,
        meetingTitle,
        speakerLog,
        remoteAttendees,
      });

      deleteRecordingFiles(target.filePath);
      if (target.recordingId) activeRecordings.delete(target.recordingId);
      if (recordingId) activeRecordings.delete(recordingId);

      return {
        success: true,
        saveOnly: true,
        recordingSaved: true,
        recordingId: vaultRes.recordingId,
        recordingExpiresAt: vaultRes.recordingExpiresAt,
        committee: resolvedCommittee,
        meetingTitle: vaultRes.meetingTitle,
      };
    } catch (err) {
      const existingMeta = readSidecarMeta(target.filePath);
      writeSidecarMeta(target.filePath, {
        ...existingMeta,
        recordingId: existingMeta.recordingId || target.recordingId || '',
        committeeName: existingMeta.committeeName || resolvedCommittee,
        createdAt: existingMeta.createdAt || new Date().toISOString(),
        expiresAt:
          existingMeta.expiresAt || new Date(Date.now() + LOCAL_RETENTION_MS).toISOString(),
        lastError: err?.message || 'Upload failed.',
      });
      throw err;
    }
  });

  ipcMain.handle('recording-generate-minutes', async (_event, payload) => {
    const {
      recordingId,
      committeeName,
      meetingId,
      createNew,
      meetingTitle,
      speakerLog,
      remoteAttendees,
    } = payload || {};
    const rec = activeRecordings.get(recordingId);
    if (!rec || !fs.existsSync(rec.filePath)) {
      throw new Error('Recording file not found on disk.');
    }

    const resolvedCommittee = String(committeeName || rec.committeeName || 'Committee');

    // STEP 1: Fast upload to private SharePoint Vault (returns immediately after saving)
    let vaultRes;
    try {
      vaultRes = await uploadFileToSharePointVault({
        filePath: rec.filePath,
        committeeName: resolvedCommittee,
        meetingId,
        createNew,
        meetingTitle,
        speakerLog,
        remoteAttendees,
      });
    } catch (step1Err) {
      const existingMeta = readSidecarMeta(rec.filePath);
      writeSidecarMeta(rec.filePath, {
        ...existingMeta,
        recordingId,
        committeeName: resolvedCommittee,
        lastError: step1Err?.message || 'Vault upload failed.',
      });
      throw step1Err;
    }

    // Step 1 succeeded — audio is safe in SharePoint (60-day vault); remove kiosk SSD copy now
    deleteRecordingFiles(rec.filePath);
    activeRecordings.delete(recordingId);

    // STEP 2: Trigger AI minutes generation from the saved SharePoint Vault recording
    try {
      const rawCfg = loadRawConfig();
      const key = getDecryptedKioskKey(rawCfg);
      const base = resolveApiBase(rawCfg);
      const url = `${base}/generateMinutes`;

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kiosk-Key': key,
        },
        body: JSON.stringify({
          action: 'retry_recording',
          recordingId: vaultRes.recordingId,
          meetingId: createNew ? '' : meetingId || '',
          createNew: Boolean(createNew),
          meetingTitle: meetingTitle || '',
        }),
      });

      const rawText = await res.text();
      let aiData = {};
      try {
        aiData = rawText ? JSON.parse(rawText) : {};
      } catch {}

      if (!res.ok) {
        return {
          success: false,
          vaultSaved: true,
          recordingSaved: true,
          recordingId: vaultRes.recordingId,
          recordingExpiresAt: vaultRes.recordingExpiresAt,
          committee: resolvedCommittee,
          meetingTitle: meetingTitle || vaultRes.meetingTitle,
          error: aiData.error || rawText || `AI Minutes generation failed (HTTP ${res.status})`,
        };
      }

      return {
        ...aiData,
        success: true,
        recordingSaved: true,
        recordingId: vaultRes.recordingId,
        recordingExpiresAt: vaultRes.recordingExpiresAt,
      };
    } catch (step2Err) {
      const causeMsg = step2Err?.cause?.message || step2Err?.message || 'AI request timed out';
      return {
        success: false,
        vaultSaved: true,
        recordingSaved: true,
        recordingId: vaultRes.recordingId,
        recordingExpiresAt: vaultRes.recordingExpiresAt,
        committee: resolvedCommittee,
        meetingTitle: meetingTitle || vaultRes.meetingTitle,
        error: causeMsg,
      };
    }
  });

  ipcMain.handle('recording-list-local', () => {
    purgeExpiredLocalRecordings();
    const dir = getRecordingsDir();
    const entries = fs.readdirSync(dir);
    const now = Date.now();
    const list = [];

    for (const entry of entries) {
      if (!entry.endsWith('.webm')) continue;
      const fullPath = path.join(dir, entry);
      if (isActiveRecordingPath(fullPath)) continue;

      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }

      const meta = readSidecarMeta(fullPath);
      const createdAt = meta.createdAt || new Date(stat.birthtimeMs || stat.mtimeMs).toISOString();
      const createdMs = Date.parse(createdAt);
      const expiresAt =
        meta.expiresAt ||
        new Date(
          (!Number.isNaN(createdMs) ? createdMs : stat.mtimeMs) + LOCAL_RETENTION_MS
        ).toISOString();
      const expiresMs = Date.parse(expiresAt);
      const daysRemaining = Number.isNaN(expiresMs)
        ? LOCAL_RETENTION_DAYS
        : Math.max(0, Math.ceil((expiresMs - now) / (24 * 60 * 60 * 1000)));

      list.push({
        fileName: entry,
        committeeName: meta.committeeName || parseCommitteeFromFileName(entry),
        sizeBytes: stat.size,
        createdAt,
        expiresAt,
        daysRemaining,
        lastError: meta.lastError || '',
      });
    }

    return list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  });

  ipcMain.handle('recording-export-local', async (_event, payload = {}) => {
    const target = resolveManagedRecordingTarget(payload);
    if (!target || !fs.existsSync(target.filePath)) {
      throw new Error('Recording file not found on disk.');
    }

    const result = await dialog.showSaveDialog({
      title: 'Save Meeting Recording Copy',
      defaultPath: path.basename(target.filePath),
      filters: [{ name: 'WebM Audio', extensions: ['webm'] }],
    });

    if (result.canceled || !result.filePath) {
      return { exported: false, canceled: true };
    }

    fs.copyFileSync(target.filePath, result.filePath);
    return { exported: true, savedPath: result.filePath };
  });

  ipcMain.handle('recording-delete-local', (_event, { fileName } = {}) => {
    const base = path.basename(String(fileName || ''));
    if (!base || base !== String(fileName || '') || !base.endsWith('.webm')) {
      throw new Error('Invalid recording file name.');
    }
    const fullPath = path.join(getRecordingsDir(), base);
    if (isActiveRecordingPath(fullPath)) {
      throw new Error('Cannot delete an active recording in progress.');
    }
    deleteRecordingFiles(fullPath);
    return { deleted: true };
  });

  ipcMain.handle('recording-purge-all-local', () => {
    const dir = getRecordingsDir();
    const entries = fs.readdirSync(dir);
    let deletedCount = 0;

    for (const entry of entries) {
      if (!entry.endsWith('.webm')) continue;
      const fullPath = path.join(dir, entry);
      if (isActiveRecordingPath(fullPath)) continue;
      deleteRecordingFiles(fullPath);
      deletedCount++;
    }
    purgeExpiredLocalRecordings();
    return { deletedCount };
  });
}

module.exports = {
  callToolboxBackend,
  registerRecordingIpcHandlers,
};
