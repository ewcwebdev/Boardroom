const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { loadRawConfig, getDecryptedKioskKey, resolveApiBase } = require('./kioskConfig');

const activeRecordings = new Map();

function getRecordingsDir() {
  const dir = path.join(app.getPath('userData'), 'recordings');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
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
function registerRecordingIpcHandlers(ipcMain) {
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
    if (meetingId && !createNew) formData.append('meetingId', String(meetingId));
    if (createNew) formData.append('createNew', 'true');
    if (meetingTitle) formData.append('meetingTitle', String(meetingTitle));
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
}

module.exports = {
  callToolboxBackend,
  registerRecordingIpcHandlers,
};
