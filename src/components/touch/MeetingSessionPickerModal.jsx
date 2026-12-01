import React, { useState, useEffect } from 'react';
import { Calendar, CheckCircle2, FilePlus2, RotateCcw, Sparkles, Users, X } from 'lucide-react';

export default function MeetingSessionPickerModal({
  isOpen,
  canDismiss,
  onClose,
  committeeName,
  todaysMeetings = [],
  linkedMeetingId,
  isNewMeetingSession,
  suggestedNewTitle,
  onSelectExisting,
  onStartNew,
}) {
  const [newTitleDraft, setNewTitleDraft] = useState(suggestedNewTitle || '');

  useEffect(() => {
    if (isOpen) {
      setNewTitleDraft(suggestedNewTitle || `${committeeName} Meeting`);
    }
  }, [isOpen, suggestedNewTitle, committeeName]);

  if (!isOpen) return null;

  return (
    <div className="absolute inset-0 bg-black/55 backdrop-blur-sm z-[215] flex items-center justify-center p-6">
      <div className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 p-7 shadow-2xl space-y-5 max-h-[88vh] flex flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-ewc-mint/30 text-ewc-blue rounded-2xl">
              <Calendar className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-2xl font-black text-slate-900">Select Meeting Session</h3>
              <p className="text-sm text-slate-500 font-medium">
                {committeeName} • Resume an earlier meeting from today or start a separate meeting
              </p>
            </div>
          </div>
          {canDismiss && (
            <button
              onClick={onClose}
              className="w-11 h-11 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-6 h-6" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto space-y-5 pr-1">
          {todaysMeetings.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-black uppercase tracking-wider text-slate-400">
                Existing Meetings Today (Tap to Resume)
              </p>
              {todaysMeetings.map((m) => {
                const isSelected = !isNewMeetingSession && linkedMeetingId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectExisting(m)}
                    className={`w-full p-4 rounded-2xl border-2 text-left transition flex items-center justify-between gap-4 cursor-pointer active:scale-[0.99] ${
                      isSelected
                        ? 'border-ewc-blue bg-ewc-mint/15'
                        : 'border-slate-200 bg-white hover:border-ewc-light-blue hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-black text-slate-400">
                          {m.meetingCode}
                        </span>
                        <span className="text-lg font-black text-slate-900 truncate">
                          {m.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {m.status}
                        </span>
                        {m.presentCount > 0 && (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                            <Users className="w-3 h-3" /> {m.presentCount} Present Saved
                          </span>
                        )}
                        {m.hasAiDraft && (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 flex items-center gap-1">
                            <Sparkles className="w-3 h-3" /> AI Draft Already Saved
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isSelected ? (
                        <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-ewc-blue text-white font-black text-xs uppercase tracking-wider">
                          <CheckCircle2 className="w-4 h-4" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 text-white font-black text-xs uppercase tracking-wider">
                          <RotateCcw className="w-4 h-4" /> Resume
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* START NEW SEPARATE MEETING */}
          <div className="rounded-2xl border-2 border-dashed border-ewc-blue/40 bg-slate-50 p-5 space-y-3">
            <div className="flex items-center gap-2 text-ewc-blue font-black text-sm uppercase tracking-wider">
              <FilePlus2 className="w-5 h-5" /> Start a Brand New Separate Meeting
            </div>
            <p className="text-xs text-slate-600">
              Creates a fresh meeting record &amp; roll call in EWC Toolbox without touching earlier
              meetings from today.
            </p>
            <input
              type="text"
              value={newTitleDraft}
              onChange={(e) => setNewTitleDraft(e.target.value)}
              placeholder={`${committeeName} Meeting (Session 2)`}
              className="w-full p-3.5 bg-white border-2 border-slate-200 rounded-xl text-base font-bold text-slate-800 outline-none focus:border-ewc-blue"
            />
            <button
              type="button"
              onClick={() => onStartNew(newTitleDraft.trim() || suggestedNewTitle)}
              className="w-full h-14 rounded-xl bg-ewc-blue hover:bg-ewc-dark text-white font-black text-base shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition"
            >
              <FilePlus2 className="w-5 h-5" /> Start New Separate Meeting
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
