import React from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { formatDuration } from '../../utils/hardwareDevices';

export default function AiMinutesModal({
  localRecState,
  localRecSeconds,
  localRecResult,
  localRecError,
  committeeName,
  onDiscard,
  onGenerate,
  onDismiss,
}) {
  if (!['ready', 'generating', 'done', 'error'].includes(localRecState)) {
    return null;
  }

  return (
    <div className="absolute inset-0 bg-black/55 backdrop-blur-sm z-[220] flex items-center justify-center p-6">
      <div className="w-full max-w-xl bg-white rounded-3xl border border-slate-200 p-8 shadow-2xl space-y-6">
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
            <p className="text-slate-600 text-base leading-relaxed">
              Send this recording to <strong>Gemini AI</strong> to draft structured meeting
              minutes (with motions, action items, and attendance) directly into{' '}
              <strong>EWC Toolbox → Meetings &amp; Minutes</strong>? The audio file is deleted
              immediately after the draft is created.
            </p>
            <div className="flex gap-3 pt-2">
              <button
                onClick={onDiscard}
                className="flex-1 h-16 rounded-2xl border-2 border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-600 font-bold text-base flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Trash2 className="w-5 h-5" /> Discard Audio
              </button>
              <button
                onClick={onGenerate}
                className="flex-[1.6] h-16 rounded-2xl bg-ewc-blue hover:bg-ewc-dark text-white font-black text-lg shadow-lg flex items-center justify-center gap-2.5 cursor-pointer active:scale-95 transition"
              >
                <Sparkles className="w-5 h-5" /> Generate AI Draft Minutes
              </button>
            </div>
          </>
        )}

        {localRecState === 'generating' && (
          <div className="py-8 flex flex-col items-center text-center space-y-5">
            <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-ewc-blue" />
            <h3 className="text-2xl font-black text-slate-900">
              Drafting Meeting Minutes with Gemini AI...
            </h3>
            <p className="text-slate-500 text-base max-w-md">
              Uploading audio, mapping discussions to your agenda, extracting motions &amp;
              action items, and saving to SharePoint. This usually takes 20–60 seconds.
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
              <strong>EWC Toolbox → Meetings &amp; Minutes</strong>. The temporary audio file has
              been deleted.
            </p>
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
                <h3 className="text-2xl font-black text-slate-900">Could Not Generate Minutes</h3>
                <p className="text-sm text-slate-500">
                  Your recording is still safely saved locally on the kiosk PC.
                </p>
              </div>
            </div>
            <p className="text-xs font-mono bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl break-all">
              {localRecError}
            </p>
            <div className="flex gap-3">
              <button
                onClick={onDiscard}
                className="flex-1 h-14 rounded-2xl border-2 border-slate-200 bg-slate-50 text-slate-600 font-bold text-sm cursor-pointer"
              >
                Discard Audio
              </button>
              <button
                onClick={onGenerate}
                className="flex-1 h-14 rounded-2xl bg-ewc-blue hover:bg-ewc-dark text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" /> Retry Upload
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
