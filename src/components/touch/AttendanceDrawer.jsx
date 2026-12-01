import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  Save,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { namesMatch } from '../../utils/hardwareDevices';

export default function AttendanceDrawer({
  isOpen,
  onClose,
  committeeName,
  meetingTitle,
  isNewMeetingSession,
  onSwitchSession,
  presentCount,
  attendanceError,
  attendanceSavedBanner,
  loadingRoster,
  committeeRoster,
  attendanceMap,
  onSetAttendance,
  activeUsers,
  offlineGuests,
  onAddOfflineGuest,
  onRemoveOfflineGuest,
  savingAttendance,
  onReloadRoster,
  onSaveAttendance,
}) {
  const [newGuestName, setNewGuestName] = useState('');

  if (!isOpen) return null;

  const handleAdd = () => {
    const clean = newGuestName.trim();
    if (!clean) return;
    onAddOfflineGuest(clean);
    setNewGuestName('');
  };

  return (
    <div className="absolute inset-0 bg-black/45 backdrop-blur-sm z-[210] animate-in fade-in duration-200 flex justify-end">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="w-[560px] h-full bg-white border-l border-slate-200 shadow-2xl p-7 flex flex-col justify-between relative z-10 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-teal-50 text-teal-700 rounded-xl border border-teal-200">
              <ClipboardList className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-2xl font-black text-slate-900">Roll Call &amp; Attendance</h3>
              <p className="text-xs text-slate-500 font-semibold">
                {isNewMeetingSession ? 'New Meeting' : 'Linked'}:{' '}
                <strong>{meetingTitle || committeeName}</strong> • {presentCount} Present
              </p>
              <button
                type="button"
                onClick={onSwitchSession}
                className="mt-1.5 text-[11px] font-black text-ewc-blue hover:underline uppercase tracking-wider cursor-pointer"
              >
                Switch / Start New Separate Meeting →
              </button>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-11 h-11 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl flex items-center justify-center cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {attendanceError && (
          <div className="mb-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-2.5 text-xs font-bold shrink-0">
            {attendanceError}
          </div>
        )}

        {attendanceSavedBanner && (
          <div className="mb-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-2.5 text-xs font-bold flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{attendanceSavedBanner}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {loadingRoster ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
              <RefreshCw className="w-8 h-8 animate-spin text-ewc-blue" />
              <p className="font-bold text-sm">Loading committee roster from SharePoint...</p>
            </div>
          ) : committeeRoster.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <Users className="w-12 h-12 mx-auto text-slate-300" />
              <p className="font-bold">No roster members found for {committeeName}.</p>
            </div>
          ) : (
            committeeRoster.map((member) => {
              const val = attendanceMap[member.entraId] || 'A';
              const isInTeams = activeUsers.some((u) => namesMatch(u.displayName, member.name));
              return (
                <div
                  key={member.entraId}
                  className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
                    val === 'P'
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : val === 'R'
                      ? 'bg-amber-50/50 border-amber-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-black text-slate-800 text-base truncate">{member.name}</p>
                      {isInTeams && (
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                          In Teams
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {member.role} {member.unit ? `• Unit ${member.unit}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {[
                      {
                        code: 'P',
                        label: 'Present',
                        activeCls: 'bg-emerald-600 text-white border-emerald-700',
                      },
                      {
                        code: 'R',
                        label: 'Regrets',
                        activeCls: 'bg-amber-500 text-white border-amber-600',
                      },
                      {
                        code: 'A',
                        label: 'Absent',
                        activeCls: 'bg-slate-700 text-white border-slate-800',
                      },
                    ].map((opt) => (
                      <button
                        key={opt.code}
                        onClick={() => onSetAttendance(member.entraId, opt.code)}
                        className={`h-11 px-3.5 rounded-xl font-black text-xs uppercase tracking-wider border transition cursor-pointer active:scale-95 ${
                          val === opt.code
                            ? opt.activeCls
                            : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })
          )}

          {/* IN-ROOM GUESTS SECTION */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <p className="text-xs font-black uppercase tracking-wider text-slate-500">
              In-Room Guests / Non-Roster Attendees
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={newGuestName}
                onChange={(e) => setNewGuestName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAdd();
                }}
                placeholder="Guest full name (e.g., Unit 12 resident)"
                className="flex-1 p-3 border-2 border-slate-200 rounded-xl text-sm outline-none focus:border-ewc-blue"
              />
              <button
                onClick={handleAdd}
                disabled={!newGuestName.trim()}
                className="px-4 bg-ewc-blue hover:bg-ewc-dark text-white font-bold text-xs uppercase rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <UserPlus className="w-4 h-4" /> Add
              </button>
            </div>

            {offlineGuests.length > 0 && (
              <div className="space-y-2">
                {offlineGuests.map((g) => (
                  <div
                    key={g.id}
                    className="flex items-center justify-between bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-xl"
                  >
                    <span className="font-bold text-slate-700 text-sm">
                      {g.name} <span className="text-xs text-emerald-700">(Present)</span>
                    </span>
                    <button
                      onClick={() => onRemoveOfflineGuest(g.id)}
                      className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="pt-4 mt-4 border-t border-slate-200 flex gap-3 shrink-0">
          <button
            onClick={onReloadRoster}
            className="h-14 px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm rounded-xl flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loadingRoster ? 'animate-spin' : ''}`} />
            Reload
          </button>
          <button
            onClick={onSaveAttendance}
            disabled={savingAttendance}
            className="flex-1 h-14 bg-ewc-blue hover:bg-ewc-dark text-white font-black text-base rounded-xl shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition disabled:opacity-50"
          >
            <Save className="w-5 h-5" />
            {savingAttendance ? 'Saving to SharePoint...' : 'Save Attendance to Meeting'}
          </button>
        </div>
      </div>
    </div>
  );
}
