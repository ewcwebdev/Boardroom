import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Download,
  FilePlus2,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { formatDuration } from '../../utils/hardwareDevices';

export default function AiMinutesModal({
  localRecState,
  localRecSeconds,
  localRecResult,
  localRecError,
  committeeName,
  todaysMeetings = [],
  linkedMeetingId,
  linkedMeetingTitle,
  isNewMeetingSession,
  suggestedNewTitle,
  onDiscard,
  onGenerate,
  onSaveVaultOnly,
  onKeepLocal,
  onExportLocal,
  onDismiss,
}) {
  const [targetValue, setTargetValue] = useState('NEW');
  const [customNewTitle, setCustomNewTitle] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    setConfirmDiscard(false);
    if (localRecState === 'ready') {
      if (!isNewMeetingSession && linkedMeetingId) {
        setTargetValue(linkedMeetingId);
      } else {
        setTargetValue('NEW');
      }
      setCustomNewTitle(
        isNewMeetingSession && linkedMeetingTitle
          ? linkedMeetingTitle
          : suggestedNewTitle || `${committeeName} Meeting`
      );
    }
  }, [
    localRecState,
    linkedMeetingId,
    linkedMeetingTitle,
    isNewMeetingSession,
    suggestedNewTitle,
    committeeName,
  ]);

  if (!['ready', 'generating', 'done', 'vault_saved', 'error'].includes(localRecState)) {
    return null;
  }

  const selectedExisting =
    targetValue !== 'NEW' ? todaysMeetings.find((m) => m.id === targetValue) : null;

  const buildTargetPayload = () => {
    const createNew = targetValue === 'NEW';
    return {
      createNew,
      meetingId: createNew ? '' : targetValue,
      meetingTitle: createNew
        ? customNewTitle.trim() || suggestedNewTitle || `${committeeName} Meeting`
        : selectedExisting?.title || linkedMeetingTitle || '',
    };
  };

  const triggerGenerate = () => onGenerate?.(buildTargetPayload());
  const triggerSaveVaultOnly = () => onSaveVaultOnly?.(buildTargetPayload());

  const handleDiscardClick = () => {
    if (!confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onDiscard?.();
  };

  return (
    <div className="absolute inset-0 bg-black/55 backdrop-blur-sm z-[220] flex items-center justify-center p-6">
      <div className="w-full max-w-xl bg-white rounded-3xl border border-slate-200 p-8 shadow-2xl space-y-5">
        {localRecState === 'ready' && (
          <>
            <div className="flex items-center gap-4">
              <div className="p-4 bg-ewc-mint/30 rounded-2xl text-ewc-blue">
                <Sparkles className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900">Recording Complete</h3>
                <p className="text-sm text-slate-500 font-medium mt-0.5">
                  Duration: <strong className="font-mono">{formatDuration(localRecSeconds)}</strong> •{' '}
                  {committeeName}
                </p>
              </div>
            </div>

            {/* TARGET MEETING DESTINATION PICKER */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-500">
                Save AI Draft Minutes To:
              </label>
              <select
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                className="w-full p-3 bg-white border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-800 outline-none focus:border-ewc-blue"
              >
                {todaysMeetings.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.meetingCode} — {m.title} ({m.status}
                    {m.hasAiDraft ? ' • Has AI Draft' : ''})
                  </option>
                ))}
                <option value="NEW">+ Create Brand New Separate Meeting Record</option>
              </select>

              {targetValue === 'NEW' && (
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                    <FilePlus2 className="w-3.5 h-3.5 text-ewc-blue" /> New Meeting Title
                  </label>
                  <input
                    type="text"
                    value={customNewTitle}
                    onChange={(e) => setCustomNewTitle(e.target.value)}
                    placeholder={suggestedNewTitle || `${committeeName} Meeting`}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-sm font-bold text-slate-800 outline-none focus:border-ewc-blue"
                  />
                </div>
              )}

              {selectedExisting?.hasAiDraft && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-300 p-3 text-xs font-bold text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    This meeting already has an AI minutes draft. Generating here will replace its
                    draft sections — select <strong>Create Brand New Separate Meeting</strong> above
                    to keep both!
                  </span>
                </div>
              )}
            </div>

            <p className="text-slate-600 text-sm leading-relaxed">
              Your audio is uploaded first to the private{' '}
              <strong>SharePoint Audio Vault</strong> (Executive-only, auto-purged after 60 days)
              before Gemini drafts structured minutes into{' '}
              <strong>EWC Toolbox → Meetings &amp; Minutes</strong>. The kiosk PC copy is deleted
              once safely uploaded.
            </p>

            <div className="space-y-2.5 pt-1">
              <button
                onClick={triggerGenerate}
                className="w-full h-16 rounded-2xl bg-ewc-blue hover:bg-ewc-dark text-white font-black text-lg shadow-lg flex items-center justify-center gap-2.5 cursor-pointer active:scale-95 transition"
              >
                <Sparkles className="w-5 h-5" /> Generate AI Draft Minutes
              </button>

              <div className="flex gap-3">
                <button
                  onClick={triggerSaveVaultOnly}
                  className="flex-[1.3] h-14 rounded-2xl border-2 border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <CloudUpload className="w-4 h-4" /> Save Audio to Vault Only
                </button>
                <button
                  onClick={handleDiscardClick}
                  className={`flex-1 h-14 rounded-2xl border-2 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition ${
                    confirmDiscard
                      ? 'border-rose-500 bg-rose-600 text-white'
                      : 'border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-600'
                  }`}
                >
                  <Trash2 className="w-4 h-4" />
                  {confirmDiscard ? 'Tap Again to Delete' : 'Discard Audio'}
                </button>
              </div>
            </div>
          </>
        )}

        {localRecState === 'generating' && (
          <div className="py-8 flex flex-col items-center text-center space-y-5">
            <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-ewc-blue" />
            <h3 className="text-2xl font-black text-slate-900">
              Securing Audio &amp; Drafting Minutes…
            </h3>
            <p className="text-slate-500 text-base max-w-md">
              <strong>Step 1:</strong> Securing audio in SharePoint Vault ·{' '}
              <strong>Step 2:</strong> Drafting minutes with Gemini AI. Large meetings upload safely
              in two steps.
            </p>
          </div>
        )}

        {localRecState === 'done' && (
          <>
            <div className="flex items-center gap-4">
              <div className="p-4 bg-emerald-100 rounded-2xl text-emerald-700">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900">AI Draft Minutes Ready!</h3>
                <p className="text-sm text-slate-500 font-medium mt-0.5">
                  Saved as <strong>{localRecResult?.meetingCode} — {localRecResult?.title}</strong>{' '}
                  (Minutes Draft)
                </p>
              </div>
            </div>
            {localRecResult?.summary && (
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-sm text-slate-700 leading-relaxed">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                  AI Summary ({localRecResult?.modelUsed || 'Gemini'})
                </p>
                {localRecResult.summary}
              </div>
            )}
            <p className="text-xs text-slate-500">
              The Secretary can now review, edit, and seal these draft minutes inside{' '}
              <strong>EWC Toolbox → Meetings &amp; Minutes</strong>. Audio is kept in the private
              Executive Vault for 60 days and deleted from this room PC.
            </p>
            <button
              onClick={onDismiss}
              className="w-full h-14 rounded-2xl bg-ewc-blue hover:bg-ewc-dark text-white font-black text-base cursor-pointer shadow-md"
            >
              Done
            </button>
          </>
        )}

        {localRecState === 'vault_saved' && (
          <>
            <div className="flex items-center gap-4">
              <div className="p-4 bg-emerald-100 rounded-2xl text-emerald-700">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900">
                  Audio Saved Safely to SharePoint
                </h3>
                <p className="text-sm text-slate-500 font-medium mt-0.5">
                  {localRecResult?.committee || committeeName} • Private Executive Vault (60-day
                  auto-purge)
                </p>
              </div>
            </div>

            {localRecError ? (
              <div className="space-y-2.5">
                <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 border border-amber-300 p-4 text-xs font-bold text-amber-900 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Gemini AI could not finish drafting minutes right now,{' '}
                    <strong>but your full audio recording is safe in SharePoint.</strong> A
                    Committee Executive can click <strong>Retry AI</strong> or{' '}
                    <strong>Download</strong> anytime in{' '}
                    <strong>EWC Toolbox → Meetings &amp; Minutes → Audio Recordings</strong>.
                  </span>
                </div>
                <p className="text-xs font-mono bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded-xl break-all">
                  {localRecError}
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-600 leading-relaxed">
                Your recording is stored in{' '}
                <strong>EWC Toolbox → Meetings &amp; Minutes → Audio Recordings</strong> (restricted
                to Committee Executives, auto-deleted after 60 days). The temporary copy on this
                kiosk PC has been removed.
              </p>
            )}

            <button
              onClick={onDismiss}
              className="w-full h-14 rounded-2xl bg-ewc-blue hover:bg-ewc-dark text-white font-black text-base cursor-pointer shadow-md"
            >
              Done
            </button>
          </>
        )}

        {localRecState === 'error' && (
          <>
            <div className="flex items-center gap-4">
              <div className="p-4 bg-rose-100 rounded-2xl text-rose-600">
                <AlertTriangle className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900">Upload Failed</h3>
                <p className="text-sm text-slate-500">
                  Your recording is still safely saved locally on this kiosk PC (retained for 7 days
                  in System Admin Center unless uploaded or deleted).
                </p>
              </div>
            </div>
            <p className="text-xs font-mono bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl break-all">
              {localRecError}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={triggerGenerate}
                className="h-14 rounded-2xl bg-ewc-blue hover:bg-ewc-dark text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" /> Retry Upload &amp; AI
              </button>
              <button
                onClick={triggerSaveVaultOnly}
                className="h-14 rounded-2xl border-2 border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <CloudUpload className="w-4 h-4" /> Upload to SharePoint Only
              </button>
              <button
                onClick={() => onKeepLocal?.()}
                className="h-14 rounded-2xl border-2 border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <HardDrive className="w-4 h-4" /> Keep Locally &amp; Close
              </button>
              <button
                onClick={() => onExportLocal?.()}
                className="h-14 rounded-2xl border-2 border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Export Copy to PC / USB
              </button>
            </div>
            <button
              onClick={handleDiscardClick}
              className={`w-full h-12 rounded-2xl border-2 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition ${
                confirmDiscard
                  ? 'border-rose-500 bg-rose-600 text-white'
                  : 'border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-500'
              }`}
            >
              <Trash2 className="w-4 h-4" />
              {confirmDiscard ? 'Tap Again to Permanently Delete Audio' : 'Discard Audio'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
