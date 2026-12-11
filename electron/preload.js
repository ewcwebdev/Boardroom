const { contextBridge, ipcRenderer } = require('electron');

const onChannel = (channel, callback) => {
  const handler = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
};

contextBridge.exposeInMainWorld('api', {
  // --- LOCAL HARDWARE-AGNOSTIC KIOSK CONFIG ---
  getKioskConfig: () => ipcRenderer.invoke('get-kiosk-config'),
  saveKioskConfig: (patch) => ipcRenderer.invoke('save-kiosk-config', patch),
  swapDisplays: () => ipcRenderer.invoke('swap-displays'),
  setUiZoom: (zoomFactor) => ipcRenderer.send('set-ui-zoom', zoomFactor),

  // --- AUTO-UPDATES ---
  getUpdateStatus: () => ipcRenderer.invoke('get-update-status'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  installUpdateNow: () => ipcRenderer.invoke('install-update-now'),

  // --- SECURE BACKEND PROXY CALLS ---
  kioskBootstrap: () => ipcRenderer.invoke('kiosk-bootstrap'),
  kioskCheckRoom: (committeeId) => ipcRenderer.invoke('kiosk-check-room', { committeeId }),
  kioskVerifyPin: (committeeId, pin) =>
    ipcRenderer.invoke('kiosk-verify-pin', { committeeId, pin }),
  getTeamsToken: () => ipcRenderer.invoke('get-teams-token'),
  kioskNotifyChat: (payload) => ipcRenderer.invoke('kiosk-notify-chat', payload),
  kioskSendHeartbeat: (payload) => ipcRenderer.invoke('kiosk-heartbeat', payload),
  kioskGetRoster: (committeeNameOrPayload, opts = {}) =>
    ipcRenderer.invoke(
      'kiosk-get-roster',
      typeof committeeNameOrPayload === 'string'
        ? { committeeName: committeeNameOrPayload, ...opts }
        : committeeNameOrPayload
    ),
  kioskSaveAttendance: (payload) => ipcRenderer.invoke('kiosk-save-attendance', payload),

  // --- LOCAL CRASH-PROOF RECORDING & GEMINI AI MINUTES ---
  recordingStart: (meta) => ipcRenderer.invoke('recording-start', meta),
  recordingAppendChunk: (recordingId, arrayBuffer) =>
    ipcRenderer.invoke('recording-chunk', { recordingId, chunk: arrayBuffer }),
  recordingDiscard: (recordingId) =>
    ipcRenderer.invoke('recording-discard', { recordingId }),
  recordingGenerateMinutes: (payload) =>
    ipcRenderer.invoke('recording-generate-minutes', payload),
  recordingSaveVaultOnly: (payload) =>
    ipcRenderer.invoke('recording-save-vault-only', payload),
  recordingKeepLocal: (recordingId) =>
    ipcRenderer.invoke('recording-keep-local', { recordingId }),
  recordingExportLocal: (payload) =>
    ipcRenderer.invoke('recording-export-local', payload),
  recordingListLocal: () => ipcRenderer.invoke('recording-list-local'),
  recordingDeleteLocal: (fileName) =>
    ipcRenderer.invoke('recording-delete-local', { fileName }),
  recordingPurgeAllLocal: () => ipcRenderer.invoke('recording-purge-all-local'),

  // --- ACTIONS: REACT TO ELECTRON ---
  startMeeting: (data) => ipcRenderer.send('start-meeting', data),
  endMeeting: () => ipcRenderer.send('end-meeting'),
  notifyCallEndedRemotely: (reason) => ipcRenderer.send('call-ended-remotely', reason),
  exitKiosk: () => ipcRenderer.send('exit-kiosk'),
  relaunchKiosk: () => ipcRenderer.send('relaunch-kiosk'),
  togglePip: (isVisible) => ipcRenderer.send('toggle-pip', isVisible),
  setVolume: (level) => ipcRenderer.send('set-volume', level),
  broadcastRoster: (data) => ipcRenderer.send('broadcast-roster', data),
  triggerCallAction: (action, data) => ipcRenderer.send('trigger-call-action', { action, data }),
  requestDiagnostics: () => ipcRenderer.send('request-diagnostics'),
  broadcastDiagnostics: (data) => ipcRenderer.send('broadcast-diagnostics', data),

  // --- LISTENERS: ELECTRON TO REACT ---
  onMeetingStarted: (callback) => onChannel('onMeetingStarted', callback),
  onMeetingEnded: (callback) => onChannel('onMeetingEnded', callback),
  onCallEndedRemotely: (callback) => onChannel('onCallEndedRemotely', callback),
  onPipToggled: (callback) => onChannel('onPipToggled', callback),
  onVolumeChanged: (callback) => onChannel('onVolumeChanged', callback),
  onRosterReceived: (callback) => onChannel('onRosterReceived', callback),
  onCallActionTriggered: (callback) => onChannel('onCallActionTriggered', callback),
  onDiagnosticsRequested: (callback) => onChannel('onDiagnosticsRequested', callback),
  onDiagnosticsReceived: (callback) => onChannel('onDiagnosticsReceived', callback),
  onConfigUpdated: (callback) => onChannel('onConfigUpdated', callback),
  onUpdateStatus: (callback) => onChannel('onUpdateStatus', callback),
});