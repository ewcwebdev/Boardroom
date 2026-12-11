import React, { useState, useEffect, useCallback } from 'react';
import {
  CloudUpload,
  Download,
  HardDrive,
  LogOut,
  Mic,
  Monitor,
  MonitorCheck,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Sliders,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';

export default function AdminCenterDrawer({
  isPinPromptOpen,
  onClosePinPrompt,
  onPinSuccess,
  isOpen,
  onClose,
  kioskConfig,
  diagnostics,
  isScanningDevices,
  onRescanDevices,
  onSaveHardwarePref,
  onVolumeChange,
  onZoomChange,
  onConfigSaved,
  onReconnect,
}) {
  const [adminPinEntry, setAdminPinEntry] = useState('');
  const [adminPinError, setAdminPinError] = useState('');
  const [configApiUrlDraft, setConfigApiUrlDraft] = useState(kioskConfig?.apiBaseUrl || '');
  const [configKeyDraft, setConfigKeyDraft] = useState('');
  const [savingBackendConfig, setSavingBackendConfig] = useState(false);
  const [updateStatus, setUpdateStatus] = useState({
    status: 'idle',
    currentVersion: kioskConfig?.appVersion || '1.0.1',
    availableVersion: '',
    percent: 0,
    message: '',
    checkedAt: '',
  });
  const [localRecordings, setLocalRecordings] = useState([]);
  const [loadingRecordings, setLoadingRecordings] = useState(false);
  const [recordingActionId, setRecordingActionId] = useState('');
  const [recordingNotice, setRecordingNotice] = useState('');
  const [confirmPurgeAll, setConfirmPurgeAll] = useState(false);

  const refreshLocalRecordings = useCallback(async () => {
    if (!window.api?.recordingListLocal) return;
    setLoadingRecordings(true);
    try {
      const list = await window.api.recordingListLocal();
      setLocalRecordings(Array.isArray(list) ? list : []);
    } catch {
      setLocalRecordings([]);
    } finally {
      setLoadingRecordings(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setConfirmPurgeAll(false);
      setRecordingNotice('');
      refreshLocalRecordings();
    }
  }, [isOpen, refreshLocalRecordings]);

  const handleUploadLocalRecording = async (rec) => {
    setRecordingActionId(`upload:${rec.fileName}`);
    setRecordingNotice('');
    try {
      await window.api.recordingSaveVaultOnly({
        fileName: rec.fileName,
        committeeName: rec.committeeName,
      });
      setRecordingNotice(
        `Uploaded "${rec.committeeName}" to SharePoint Vault and cleared local copy.`
      );
      await refreshLocalRecordings();
    } catch (err) {
      const msg = String(err?.message || err || 'Upload failed.')
        .replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '')
        .trim();
      setRecordingNotice(`Upload failed: ${msg}`);
    } finally {
      setRecordingActionId('');
    }
  };

  const handleExportLocalRecording = async (rec) => {
    setRecordingActionId(`export:${rec.fileName}`);
    setRecordingNotice('');
    try {
      const res = await window.api.recordingExportLocal({ fileName: rec.fileName });
      if (res?.exported && res?.savedPath) {
        setRecordingNotice(`Exported copy to ${res.savedPath}`);
      }
    } catch (err) {
      setRecordingNotice(err?.message || 'Could not export recording.');
    } finally {
      setRecordingActionId('');
    }
  };

  const handleDeleteLocalRecording = async (rec) => {
    setRecordingActionId(`delete:${rec.fileName}`);
    setRecordingNotice('');
    try {
      await window.api.recordingDeleteLocal(rec.fileName);
      setRecordingNotice(`Deleted local recording "${rec.fileName}".`);
      await refreshLocalRecordings();
    } catch (err) {
      setRecordingNotice(err?.message || 'Could not delete local recording.');
    } finally {
      setRecordingActionId('');
    }
  };

  const handlePurgeAllLocalRecordings = async () => {
    if (!confirmPurgeAll) {
      setConfirmPurgeAll(true);
      return;
    }
    setConfirmPurgeAll(false);
    setRecordingActionId('purge_all');
    setRecordingNotice('');
    try {
      const res = await window.api.recordingPurgeAllLocal();
      setRecordingNotice(
        `Purged ${res?.deletedCount ?? 0} local recording(s) from this kiosk PC.`
      );
      await refreshLocalRecordings();
    } catch (err) {
      setRecordingNotice(err?.message || 'Failed to purge local recordings.');
    } finally {
      setRecordingActionId('');
    }
  };

  useEffect(() => {
    if (isPinPromptOpen) {
      setAdminPinEntry('');
      setAdminPinError('');
    }
  }, [isPinPromptOpen]);

  useEffect(() => {
    setConfigApiUrlDraft(kioskConfig?.apiBaseUrl || '');
  }, [kioskConfig?.apiBaseUrl]);

  useEffect(() => {
    window.api?.getUpdateStatus?.().then((st) => {
      if (st) setUpdateStatus(st);
    });
    const unsub = window.api?.onUpdateStatus?.((st) => {
      if (st) setUpdateStatus(st);
    });
    return () => unsub?.();
  }, []);

  const handleSaveBackendSettings = async () => {
    setSavingBackendConfig(true);
    try {
      const updated = await window.api.saveKioskConfig({
        apiBaseUrl: configApiUrlDraft.trim(),
        ...(configKeyDraft.trim() ? { kioskApiKey: configKeyDraft.trim() } : {}),
      });
      onConfigSaved?.(updated);
      setConfigKeyDraft('');
      await onReconnect?.();
    } finally {
      setSavingBackendConfig(false);
    }
  };

  return (
    <>
      {isPinPromptOpen && (
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-[120] flex items-center justify-center p-6">
          <div className="bg-slate-900 text-white border border-slate-700 rounded-3xl p-8 w-full max-w-md shadow-2xl flex flex-col items-center">
            <div className="w-full flex justify-between items-center mb-4">
              <div className="flex items-center gap-2 text-ewc-mint font-bold uppercase tracking-wider text-sm">
                <Sliders className="w-5 h-5" /> Admin Access
              </div>
              <button
                onClick={onClosePinPrompt}
                className="w-10 h-10 bg-slate-800 hover:bg-slate-700 rounded-xl flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-slate-400 text-sm mb-5">Enter Admin PIN to open System Center</p>
            <div className="flex gap-4 mb-4">
              {[...Array(4)].map((_, i) => (
                <div
                  key={i}
                  className={`w-5 h-5 rounded-full transition-colors ${
                    adminPinEntry.length > i ? 'bg-ewc-mint' : 'bg-slate-700'
                  }`}
                />
              ))}
            </div>
            {adminPinError && <p className="text-rose-400 font-bold text-xs mb-4">{adminPinError}</p>}
            <div className="grid grid-cols-3 gap-3 w-full">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 'Clear', 0, 'OK'].map((k, idx) => (
                <button
                  key={idx}
                  onClick={() => {
                    setAdminPinError('');
                    if (k === 'Clear') setAdminPinEntry('');
                    else if (k === 'OK') {
                      if (adminPinEntry === String(kioskConfig.adminPin || '9999')) {
                        setAdminPinEntry('');
                        onPinSuccess?.();
                      } else {
                        setAdminPinError('Incorrect Admin PIN');
                        setAdminPinEntry('');
                      }
                    } else if (adminPinEntry.length < 4) {
                      setAdminPinEntry((prev) => prev + k);
                    }
                  }}
                  className="py-4 text-xl font-bold bg-slate-800 hover:bg-slate-700 rounded-xl active:scale-95 transition cursor-pointer"
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {isOpen && (
        <div className="absolute inset-0 bg-black/40 backdrop-blur-xs z-[95] flex">
          <div className="w-[520px] h-full bg-slate-900 border-r border-slate-800 shadow-2xl p-7 flex flex-col justify-between text-white overflow-y-auto">
            <div>
              <div className="flex justify-between items-center border-b border-slate-800 pb-4 mb-5">
                <div className="flex items-center gap-3">
                  <Sliders className="w-6 h-6 text-ewc-mint" />
                  <h3 className="text-2xl font-bold tracking-wide">System Admin Center</h3>
                </div>
                <button
                  onClick={onClose}
                  className="w-11 h-11 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl flex items-center justify-center cursor-pointer"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <div className="space-y-4">
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <div className="flex justify-between items-center">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                      <MonitorCheck className="w-4 h-4 text-ewc-mint" /> Audio &amp; Camera Hardware
                    </h4>
                    <button
                      onClick={onRescanDevices}
                      className="px-3 py-1 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-bold text-slate-300 flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isScanningDevices ? 'animate-spin' : ''}`} />
                      Rescan
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-400 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Mic className="w-3.5 h-3.5 text-ewc-mint" /> Preferred Microphone
                      </span>
                      <span className="text-emerald-400 font-mono truncate max-w-[230px]">
                        {diagnostics?.resolvedMicLabel || 'Scanning...'}
                      </span>
                    </label>
                    <select
                      value={kioskConfig.preferredMicLabel}
                      onChange={(e) => onSaveHardwarePref({ preferredMicLabel: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-slate-100 outline-none"
                    >
                      <option value="">Auto-Detect Conference Hardware (Recommended)</option>
                      {(diagnostics?.mics || []).map((m, idx) => (
                        <option key={`${m.deviceId}-${idx}`} value={m.label}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-400 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-ewc-mint" /> Preferred Speaker
                      </span>
                      <span className="text-emerald-400 font-mono truncate max-w-[230px]">
                        {diagnostics?.resolvedSpeakerLabel || 'Scanning...'}
                      </span>
                    </label>
                    <select
                      value={kioskConfig.preferredSpeakerLabel}
                      onChange={(e) => onSaveHardwarePref({ preferredSpeakerLabel: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-slate-100 outline-none"
                    >
                      <option value="">Auto-Detect Conference Hardware (Avoids TV HDMI)</option>
                      {(diagnostics?.speakers || []).map((s, idx) => (
                        <option key={`${s.deviceId}-${idx}`} value={s.label}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-400 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Video className="w-3.5 h-3.5 text-ewc-mint" /> Preferred Camera
                      </span>
                      <span className="text-emerald-400 font-mono truncate max-w-[230px]">
                        {diagnostics?.resolvedCameraLabel || 'Scanning...'}
                      </span>
                    </label>
                    <select
                      value={kioskConfig.preferredCameraLabel}
                      onChange={(e) => onSaveHardwarePref({ preferredCameraLabel: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-slate-100 outline-none"
                    >
                      <option value="">Auto-Detect Conference Camera</option>
                      {(diagnostics?.cameras || []).map((c, idx) => (
                        <option key={`${c.deviceId}-${idx}`} value={c.label}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="font-bold text-slate-400 uppercase">Room Call Volume</span>
                      <span className="font-mono font-bold text-ewc-mint">{kioskConfig.volume}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={kioskConfig.volume}
                      onChange={(e) => onVolumeChange(e.target.value)}
                      className="w-full h-2.5 bg-slate-800 rounded-lg appearance-none accent-ewc-mint cursor-pointer"
                    />
                    <button
                      onClick={() => window.api?.triggerCallAction?.('play-test-chime')}
                      className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-ewc-mint font-bold text-xs uppercase tracking-wider rounded-xl cursor-pointer transition"
                    >
                      Play Speaker Test Chime
                    </button>
                  </div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-amber-400" /> Display &amp; Panel Scaling
                  </h4>
                  <button
                    onClick={() => window.api?.swapDisplays?.()}
                    className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs uppercase tracking-wider rounded-xl cursor-pointer transition"
                  >
                    Swap Touchscreen ↔ Wall TV Screens ({kioskConfig.swapDisplays ? 'Swapped' : 'Default'})
                  </button>
                  <div className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2.5 text-[11px] space-y-1">
                    <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-800">
                      <span className="font-bold uppercase tracking-wider text-slate-400">
                        Active Monitor Assignment
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-ewc-mint/15 text-ewc-mint">
                        {kioskConfig.displayMatchMode === 'pinned'
                          ? 'Hardware Pinned'
                          : kioskConfig.displayMatchMode === 'touch-detected'
                          ? 'Auto-Detected (Touch)'
                          : kioskConfig.displayMatchMode === 'tv-label-detected'
                          ? 'Auto-Detected (TV Name)'
                          : 'Default Order'}
                      </span>
                    </div>
                    <p className="text-slate-300 truncate">
                      <span className="text-slate-500 font-semibold">Touchscreen:</span>{' '}
                      {kioskConfig.touchDisplaySummary || 'Primary Display'}
                    </p>
                    <p className="text-slate-300 truncate">
                      <span className="text-slate-500 font-semibold">Wall TV:</span>{' '}
                      {kioskConfig.tvDisplaySummary || 'Secondary Display'}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-bold text-slate-400 uppercase">Touchscreen UI Scale</span>
                      <span className="font-mono font-bold text-ewc-mint">
                        {Math.round((kioskConfig.uiZoom || 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.80"
                      max="1.20"
                      step="0.05"
                      value={kioskConfig.uiZoom || 1}
                      onChange={(e) => onZoomChange(e.target.value)}
                      className="w-full h-2.5 bg-slate-800 rounded-lg appearance-none accent-ewc-mint cursor-pointer"
                    />
                  </div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                    <Settings className="w-4 h-4 text-sky-400" /> Toolbox Backend Link
                  </h4>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      API Base URL
                    </label>
                    <input
                      type="text"
                      value={configApiUrlDraft}
                      onChange={(e) => setConfigApiUrlDraft(e.target.value)}
                      placeholder="https://ewc-api-backend-btecd5gtajbhevfx.canadaeast-01.azurewebsites.net/api"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs font-mono text-slate-100 outline-none focus:border-ewc-mint"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Kiosk API Key {kioskConfig.hasKioskApiKey ? '(Saved & Encrypted)' : '(Required)'}
                    </label>
                    <input
                      type="password"
                      value={configKeyDraft}
                      onChange={(e) => setConfigKeyDraft(e.target.value)}
                      placeholder={
                        kioskConfig.hasKioskApiKey
                          ? '•••••••••••• (leave blank to keep saved key)'
                          : 'Paste BOARDROOM_KIOSK_API_KEY here'
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs font-mono text-slate-100 outline-none focus:border-ewc-mint"
                    />
                  </div>
                  <button
                    onClick={handleSaveBackendSettings}
                    disabled={savingBackendConfig}
                    className="w-full py-2.5 bg-ewc-blue hover:bg-ewc-dark text-white font-bold text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {savingBackendConfig ? 'Saving & Reconnecting...' : 'Save & Reconnect'}
                  </button>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                      <RefreshCw
                        className={`w-4 h-4 text-emerald-400 ${
                          updateStatus.status === 'checking' || updateStatus.status === 'downloading'
                            ? 'animate-spin'
                            : ''
                        }`}
                      />
                      Software Updates
                    </h4>
                    <span className="text-xs font-mono font-bold text-ewc-mint">
                      v{updateStatus.currentVersion || kioskConfig?.appVersion || '1.0.0'}
                    </span>
                  </div>

                  {updateStatus.message && (
                    <p className="text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 break-words">
                      {updateStatus.message}
                    </p>
                  )}

                  {updateStatus.status === 'downloading' && (
                    <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-ewc-mint transition-all duration-300"
                        style={{ width: `${Math.max(5, updateStatus.percent || 0)}%` }}
                      />
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button
                      onClick={() => window.api?.checkForUpdates?.()}
                      disabled={
                        updateStatus.status === 'checking' || updateStatus.status === 'downloading'
                      }
                      className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {updateStatus.status === 'checking' ? 'Checking...' : 'Check for Updates'}
                    </button>

                    {updateStatus.status === 'downloaded' && (
                      <button
                        onClick={() => window.api?.installUpdateNow?.()}
                        className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl cursor-pointer transition"
                      >
                        Install &amp; Restart Now
                      </button>
                    )}
                  </div>
                </div>

                {/* LOCAL RECORDINGS MANAGER (PIN-PROTECTED, 7-DAY AUTO-PURGE) */}
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                      <HardDrive className="w-4 h-4 text-amber-400" />
                      Local Recordings (7-Day Auto-Purge)
                    </h4>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-400">
                        {localRecordings.length} file{localRecordings.length === 1 ? '' : 's'} (
                        {(
                          localRecordings.reduce((acc, r) => acc + (r.sizeBytes || 0), 0) /
                          (1024 * 1024)
                        ).toFixed(1)}{' '}
                        MB)
                      </span>
                      <button
                        onClick={refreshLocalRecordings}
                        disabled={loadingRecordings}
                        className="p-1.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-300 cursor-pointer disabled:opacity-50"
                        title="Refresh local recordings"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${loadingRecordings ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Uploaded recordings are deleted from this SSD automatically. Any kept or failed
                    recordings stay here for up to 7 days so you can upload or wipe them cleanly.
                  </p>

                  {recordingNotice && (
                    <p className="text-xs text-slate-200 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 break-words">
                      {recordingNotice}
                    </p>
                  )}

                  {localRecordings.length === 0 ? (
                    <div className="text-xs text-emerald-400 bg-emerald-950/30 border border-emerald-900/50 rounded-xl px-3 py-2.5 font-medium">
                      No local recordings on disk — storage is clean.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {localRecordings.map((rec) => {
                        const mb = (Math.max(1, rec.sizeBytes || 0) / (1024 * 1024)).toFixed(1);
                        const busy = recordingActionId.endsWith(`:${rec.fileName}`);
                        return (
                          <div
                            key={rec.fileName}
                            className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-100 truncate">
                                  {rec.committeeName}
                                </p>
                                <p className="text-[10px] font-mono text-slate-400 truncate">
                                  {new Date(rec.createdAt).toLocaleString()} · {mb} MB · Expires in{' '}
                                  {rec.daysRemaining}d
                                </p>
                              </div>
                            </div>
                            {rec.lastError && (
                              <p className="text-[10px] font-mono text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded-lg px-2 py-1 break-words">
                                {rec.lastError}
                              </p>
                            )}
                            <div className="grid grid-cols-3 gap-1.5">
                              <button
                                onClick={() => handleUploadLocalRecording(rec)}
                                disabled={Boolean(recordingActionId)}
                                className="py-1.5 px-2 bg-teal-900/60 hover:bg-teal-800 border border-teal-700 text-teal-200 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <CloudUpload className="w-3 h-3" />
                                {busy && recordingActionId.startsWith('upload:')
                                  ? 'Uploading…'
                                  : 'Upload'}
                              </button>
                              <button
                                onClick={() => handleExportLocalRecording(rec)}
                                disabled={Boolean(recordingActionId)}
                                className="py-1.5 px-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Download className="w-3 h-3" /> Export
                              </button>
                              <button
                                onClick={() => handleDeleteLocalRecording(rec)}
                                disabled={Boolean(recordingActionId)}
                                className="py-1.5 px-2 bg-rose-950/60 hover:bg-rose-900 border border-rose-900 text-rose-300 text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3 h-3" /> Delete
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      <button
                        onClick={handlePurgeAllLocalRecordings}
                        disabled={Boolean(recordingActionId)}
                        className={`w-full py-2 font-bold text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50 ${
                          confirmPurgeAll
                            ? 'bg-rose-600 text-white border border-rose-500'
                            : 'bg-rose-950/50 hover:bg-rose-950 border border-rose-900/60 text-rose-300'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {confirmPurgeAll
                          ? 'Tap Again to Purge All Local Files'
                          : 'Purge All Local Recordings'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-5">
              <button
                onClick={() => window.api?.relaunchKiosk?.()}
                className="w-full h-12 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-sm rounded-xl flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <RotateCcw className="w-4 h-4" /> Restart Kiosk Application
              </button>
              <button
                onClick={() => window.api?.exitKiosk?.()}
                className="w-full h-12 bg-red-950/50 hover:bg-red-950 border border-red-900/60 text-red-400 font-bold text-sm rounded-xl flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <LogOut className="w-4 h-4" /> Terminate Kiosk Application
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={onClose} />
        </div>
      )}
    </>
  );
}
