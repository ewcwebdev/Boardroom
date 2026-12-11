import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  ClipboardList,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Square,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { formatDuration, namesMatch } from './utils/hardwareDevices';
import useTeamsCallEngine from './hooks/useTeamsCallEngine';
import TvActiveCallView from './components/tv/TvActiveCallView';
import AttendanceDrawer from './components/touch/AttendanceDrawer';
import RoomControlsDrawer from './components/touch/RoomControlsDrawer';
import AiMinutesModal from './components/touch/AiMinutesModal';
import MeetingSessionPickerModal from './components/touch/MeetingSessionPickerModal';

export { pickBestHardwareDevice } from './utils/hardwareDevices';

const TeamsLobby = ({
  meetingUrl,
  committeeName,
  meetingId,
  passcode,
  initialMeetingId = '',
  initialMeetingTitle = '',
  isExternal = false,
  screenRole,
  kioskConfig = {},
  onVolumeChange,
  onRecordingStateChange,
}) => {
  const tvEngine = useTeamsCallEngine({
    screenRole,
    meetingUrl,
    meetingId,
    passcode,
    committeeName,
    kioskConfig,
  });

  // --- TOUCHSCREEN CONSOLE STATE ---
  const [status, setStatus] = useState('Initializing bridge...');
  const [callError, setCallError] = useState('');

  const [lobbyUsers, setLobbyUsers] = useState([]);
  const [activeUsers, setActiveUsers] = useState([]);
  const [isLocalMicMuted, setIsLocalMicMuted] = useState(false);
  const [isLocalVideoOn, setIsLocalVideoOn] = useState(true);
  const [isPipVisible, setIsPipVisible] = useState(true);
  const [isCaptionsOn, setIsCaptionsOn] = useState(false);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [confirmKickKey, setConfirmKickKey] = useState(null);
  const [pinnedUserId, setPinnedUserId] = useState(null);
  const [chatNotifyState, setChatNotifyState] = useState('idle');

  // --- ROLL CALL / ATTENDANCE DRAWER STATE (Touchscreen) ---
  const [isAttendanceOpen, setIsAttendanceOpen] = useState(false);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [committeeRoster, setCommitteeRoster] = useState([]);
  const [attendanceMap, setAttendanceMap] = useState({});
  const [offlineGuests, setOfflineGuests] = useState([]);
  const [linkedMeetingId, setLinkedMeetingId] = useState(initialMeetingId || '');
  const [linkedMeetingTitle, setLinkedMeetingTitle] = useState(initialMeetingTitle || '');
  const [isNewMeetingSession, setIsNewMeetingSession] = useState(false);
  const [todaysCommitteeMeetings, setTodaysCommitteeMeetings] = useState([]);
  const [suggestedNewTitle, setSuggestedNewTitle] = useState('');
  const [isSessionPickerOpen, setIsSessionPickerOpen] = useState(false);
  const lastSyncedAiIdRef = useRef('');
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [attendanceSavedBanner, setAttendanceSavedBanner] = useState('');
  const [attendanceError, setAttendanceError] = useState('');

  const [raisedHandsMap, setRaisedHandsMap] = useState({});

  // --- LOCAL $0 MEETING RECORDER & AI MINUTES STATE (Synced from TV) ---
  const [localRecState, setLocalRecState] = useState('idle');
  const [localRecSeconds, setLocalRecSeconds] = useState(0);
  const [localRecMode, setLocalRecMode] = useState('');
  const [localRecResult, setLocalRecResult] = useState(null);
  const [localRecError, setLocalRecError] = useState('');

  const [micLevel, setMicLevel] = useState(0);
  const [activeAudioInfo, setActiveAudioInfo] = useState({
    micLabel: 'Detecting hardware...',
    speakerLabel: 'Detecting hardware...',
  });
  const [availableDevices, setAvailableDevices] = useState({
    mics: [],
    speakers: [],
    cameras: [],
  });
  const [roomVolume, setRoomVolume] = useState(kioskConfig.volume ?? 85);
  const [showIdleWarning, setShowIdleWarning] = useState(false);

  useEffect(() => {
    if (typeof kioskConfig.volume === 'number') {
      setRoomVolume(kioskConfig.volume);
    }
  }, [kioskConfig.volume]);

  useEffect(() => {
    if (screenRole === 'touch') {
      onRecordingStateChange?.(localRecState);
    }
  }, [screenRole, localRecState, onRecordingStateChange]);

  const isPrivacyActive = isLocalMicMuted && !isLocalVideoOn;
  const hasActiveOverrides = isLocalMicMuted || !isLocalVideoOn || isPrivacyActive;

  // --- TOUCHSCREEN: LOAD COMMITTEE ROSTER FOR ROLL CALL ---
  const loadCommitteeRosterForRollCall = useCallback(
    async ({ meetingId = '', createNew = false, meetingTitle = '', suppressPicker = false } = {}) => {
      if (screenRole !== 'touch' || isExternal || !committeeName || !window.api?.kioskGetRoster) {
        return;
      }
      setLoadingRoster(true);
      setAttendanceError('');
      try {
        const res = await window.api.kioskGetRoster(committeeName, {
          ...(meetingId ? { meetingId } : {}),
          ...(createNew ? { createNew: true } : {}),
        });

        const rosterList = res.roster || [];
        setCommitteeRoster(rosterList);
        setTodaysCommitteeMeetings(res.todaysMeetings || []);
        setSuggestedNewTitle(res.suggestedNewTitle || `${committeeName} Meeting`);

        if (createNew) {
          setLinkedMeetingId('');
          setLinkedMeetingTitle(meetingTitle || res.suggestedNewTitle || `${committeeName} Meeting`);
          setIsNewMeetingSession(true);
          setOfflineGuests([]);
          const blankMap = {};
          rosterList.forEach((m) => {
            blankMap[m.entraId] = 'A';
          });
          setAttendanceMap(blankMap);
        } else {
          const resolvedId = res.meetingId || '';
          setLinkedMeetingId(resolvedId);
          setLinkedMeetingTitle(res.meetingTitle || res.suggestedNewTitle || `${committeeName} Meeting`);
          setIsNewMeetingSession(!resolvedId);
          setOfflineGuests(Array.isArray(res.offlineGuests) ? res.offlineGuests : []);

          const initialMap = { ...(res.existingAttendance || {}) };
          rosterList.forEach((m) => {
            if (!initialMap[m.entraId]) initialMap[m.entraId] = 'A';
          });
          setAttendanceMap(initialMap);

          if (res.needsSessionChoice && !suppressPicker) {
            setIsSessionPickerOpen(true);
          }
        }
      } catch (err) {
        setAttendanceError(err?.message || 'Could not load committee roster.');
      } finally {
        setLoadingRoster(false);
      }
    },
    [screenRole, isExternal, committeeName]
  );

  useEffect(() => {
    if (screenRole === 'touch' && !isExternal && committeeName) {
      loadCommitteeRosterForRollCall({
        meetingId: initialMeetingId || '',
        suppressPicker: Boolean(initialMeetingId),
      });
    }
  }, [screenRole, isExternal, committeeName, initialMeetingId, loadCommitteeRosterForRollCall]);

  // Auto-mark matching remote Teams callers as Present ('P') whenever they join!
  useEffect(() => {
    if (screenRole !== 'touch' || committeeRoster.length === 0 || activeUsers.length === 0) return;
    setAttendanceMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const member of committeeRoster) {
        const isInTeams = activeUsers.some((u) => namesMatch(u.displayName, member.name));
        if (isInTeams && next[member.entraId] !== 'P') {
          next[member.entraId] = 'P';
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [screenRole, committeeRoster, activeUsers]);

  const handleSaveAttendance = async () => {
    if (!committeeName || savingAttendance) return;
    setSavingAttendance(true);
    setAttendanceError('');
    setAttendanceSavedBanner('');
    try {
      const res = await window.api.kioskSaveAttendance({
        committeeName,
        meetingId: isNewMeetingSession ? '' : linkedMeetingId,
        createNew: isNewMeetingSession && !linkedMeetingId,
        meetingTitle: linkedMeetingTitle,
        attendance: attendanceMap,
        offlineGuests,
      });
      if (res?.meetingId) {
        setLinkedMeetingId(res.meetingId);
        setLinkedMeetingTitle(res.meetingTitle || linkedMeetingTitle);
        setIsNewMeetingSession(false);
        loadCommitteeRosterForRollCall({
          meetingId: res.meetingId,
          suppressPicker: true,
        });
      }
      setAttendanceSavedBanner(
        `Saved ${res?.presentCount ?? 0} Present to "${res?.meetingTitle || linkedMeetingTitle}"!`
      );
      setTimeout(() => setAttendanceSavedBanner(''), 5000);
    } catch (err) {
      setAttendanceError(err?.message || 'Failed to save attendance.');
    } finally {
      setSavingAttendance(false);
    }
  };

  const handleAddOfflineGuest = (cleanName) => {
    const guestId = `guest-${Date.now()}`;
    setOfflineGuests((prev) => [...prev, { id: guestId, name: cleanName }]);
    setAttendanceMap((prev) => ({ ...prev, [guestId]: 'P' }));
  };

  const handleRemoveOfflineGuest = (guestId) => {
    setOfflineGuests((prev) => prev.filter((g) => g.id !== guestId));
    setAttendanceMap((prev) => {
      const copy = { ...prev };
      delete copy[guestId];
      return copy;
    });
  };

  const handleSetAttendance = (entraId, code) => {
    setAttendanceMap((prev) => ({
      ...prev,
      [entraId]: code,
    }));
  };

  // --- TOUCHSCREEN: RECEIVE LIVE ROSTER, AUDIO TELEMETRY & RECORDING STATE ---
  useEffect(() => {
    if (screenRole !== 'touch' || !window.api?.onRosterReceived) return;

    const unsub = window.api.onRosterReceived((data) => {
      setStatus(data.status || 'Connecting...');
      setCallError(data.callError || '');
      setLobbyUsers(data.lobbyUsers || []);
      setActiveUsers(data.activeUsers || []);
      setIsLocalMicMuted(Boolean(data.isLocalMicMuted));
      setIsLocalVideoOn(data.isLocalVideoOn !== false);
      setRaisedHandsMap(data.raisedHandsMap || {});
      setPinnedUserId(data.pinnedUserId || null);
      setIsCaptionsOn(Boolean(data.isCaptionsOn));
      if (typeof data.micLevel === 'number') setMicLevel(data.micLevel);
      if (data.activeAudioInfo) setActiveAudioInfo(data.activeAudioInfo);
      if (data.availableDevices) setAvailableDevices(data.availableDevices);
      if (typeof data.showIdleWarning === 'boolean') {
        setShowIdleWarning(data.showIdleWarning);
      }

      if (data.localRecState) setLocalRecState(data.localRecState);
      if (typeof data.localRecSeconds === 'number') setLocalRecSeconds(data.localRecSeconds);
      if (data.localRecMode !== undefined) setLocalRecMode(data.localRecMode);
      if (data.localRecResult !== undefined) setLocalRecResult(data.localRecResult);
      if (data.localRecError !== undefined) setLocalRecError(data.localRecError);
    });

    return () => unsub?.();
  }, [screenRole]);

  useEffect(() => {
    if (
      screenRole === 'touch' &&
      localRecState === 'done' &&
      localRecResult?.meetingId &&
      lastSyncedAiIdRef.current !== localRecResult.meetingId
    ) {
      lastSyncedAiIdRef.current = localRecResult.meetingId;
      setLinkedMeetingId(localRecResult.meetingId);
      if (localRecResult.title) setLinkedMeetingTitle(localRecResult.title);
      setIsNewMeetingSession(false);
      loadCommitteeRosterForRollCall({
        meetingId: localRecResult.meetingId,
        suppressPicker: true,
      });
    }
  }, [screenRole, localRecState, localRecResult, loadCommitteeRosterForRollCall]);

  const runAction = useCallback((action, targetId = null) => {
    window.api?.triggerCallAction?.(action, targetId);
  }, []);

  const buildRecorderTargetPayload = ({
    createNew,
    meetingId: targetId,
    meetingTitle,
  }) => {
    const checkedInNames = [
      ...committeeRoster
        .filter((m) => attendanceMap[m.entraId] === 'P')
        .map((m) => m.name),
      ...offlineGuests
        .filter((g) => attendanceMap[g.id] === 'P')
        .map((g) => g.name),
    ];
    return {
      meetingId: createNew ? '' : targetId,
      createNew: Boolean(createNew),
      meetingTitle: meetingTitle || '',
      checkedInNames,
    };
  };

  const handleTriggerGenerateMinutes = (targetArgs) => {
    runAction('generate-ai-minutes', buildRecorderTargetPayload(targetArgs));
  };

  const handleTriggerSaveVaultOnly = (targetArgs) => {
    runAction('save-vault-only', buildRecorderTargetPayload(targetArgs));
  };

  const handleNotifyCommitteeChat = async () => {
    if (!committeeName || isExternal || chatNotifyState === 'sending') return;
    setChatNotifyState('sending');
    try {
      await window.api.kioskNotifyChat({
        committeeName,
        meetingUrl,
        meetingId,
        passcode,
      });
      setChatNotifyState('sent');
      setTimeout(() => setChatNotifyState('idle'), 5000);
    } catch {
      setChatNotifyState('idle');
    }
  };

  // =========================================================================
  // RENDER PHASE B1: WALL TV OUTPUT WINDOW
  // =========================================================================
  if (screenRole === 'tv') {
    return (
      <TvActiveCallView
        activeUsers={tvEngine.activeUsers}
        pinnedUserId={tvEngine.pinnedUserId}
        activeReactions={tvEngine.activeReactions}
        localRecState={tvEngine.localRecState}
        localRecSeconds={tvEngine.localRecSeconds}
        isTeamsCloudRecording={tvEngine.isTeamsCloudRecording}
        callError={tvEngine.callError}
        speakingMap={tvEngine.speakingMap}
        raisedHandsMap={tvEngine.raisedHandsMap}
        meetingId={meetingId}
        passcode={passcode}
        isCaptionsOn={tvEngine.isCaptionsOn}
        captionLines={tvEngine.captionLines}
        isPipVisible={tvEngine.isPipVisible}
        localVideoRef={tvEngine.localVideoRef}
      />
    );
  }

  // =========================================================================
  // RENDER PHASE B2: TOUCHSCREEN CONSOLE
  // =========================================================================
  const presentCount = Object.values(attendanceMap).filter((v) => v === 'P').length;

  return (
    <div className="w-full h-full flex flex-col p-7 bg-slate-100 font-sans select-none box-border relative overflow-hidden">
      {/* TOP BAR */}
      <div className="w-full bg-white rounded-2xl border border-slate-200 p-4 mb-4 flex justify-between items-center shadow-sm shrink-0 gap-3 flex-wrap">
        <div className="flex items-center gap-4 min-w-0">
          <div className="min-w-0">
            <h2 className="text-2xl font-black text-slate-800 tracking-tight leading-none truncate">
              {committeeName || 'Boardroom'}
            </h2>
            <div className="flex items-center gap-3 mt-2">
              <div className="flex items-center gap-2">
                <div
                  className={`w-2.5 h-2.5 rounded-full ${
                    callError
                      ? 'bg-rose-500'
                      : status === 'Active Meeting'
                      ? 'bg-emerald-500 animate-pulse'
                      : 'bg-amber-500'
                  }`}
                />
                <span className="text-slate-500 font-black text-xs uppercase tracking-wider">
                  {status}
                </span>
              </div>

              <div
                className="flex items-center gap-2 bg-slate-100 px-3 py-1 rounded-full border border-slate-200"
                title={`Active Mic: ${activeAudioInfo.micLabel}`}
              >
                {isLocalMicMuted ? (
                  <MicOff className="w-3.5 h-3.5 text-red-500" />
                ) : (
                  <Activity className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <div className="w-16 h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      isLocalMicMuted
                        ? 'bg-red-400'
                        : micLevel > 15
                        ? 'bg-emerald-500'
                        : 'bg-slate-400'
                    }`}
                    style={{ width: `${isLocalMicMuted ? 0 : Math.max(4, micLevel)}%` }}
                  />
                </div>
              </div>

              {!isExternal && committeeName && (
                <button
                  type="button"
                  onClick={() => setIsSessionPickerOpen(true)}
                  className="flex items-center gap-1.5 bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 px-3 py-1 rounded-full text-[11px] font-black cursor-pointer transition max-w-[260px]"
                  title="Switch or start a separate meeting record"
                >
                  <Calendar className="w-3.5 h-3.5 text-ewc-blue shrink-0" />
                  <span className="truncate">
                    {isNewMeetingSession ? 'New: ' : ''}
                    {linkedMeetingTitle || committeeName}
                  </span>
                </button>
              )}
            </div>
          </div>

          {(meetingId || passcode) && <div className="h-8 w-[2px] bg-slate-200 shrink-0" />}
          <div className="flex items-center gap-4 shrink-0">
            {meetingId && (
              <div>
                <p className="text-[9px] uppercase font-black tracking-widest text-slate-400">
                  Meeting ID
                </p>
                <p className="text-base font-mono font-black text-slate-700 tracking-wide mt-0.5">
                  {meetingId}
                </p>
              </div>
            )}
            {passcode && (
              <div>
                <p className="text-[9px] uppercase font-black tracking-widest text-slate-400">
                  Passcode
                </p>
                <p className="text-base font-mono font-black text-slate-700 mt-0.5">{passcode}</p>
              </div>
            )}
          </div>
        </div>

        {/* ACTION BUTTONS */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {!isExternal && committeeName && (
            <button
              onClick={() => setIsAttendanceOpen(true)}
              className="flex items-center gap-2 h-12 px-4 rounded-xl font-black text-xs uppercase tracking-wider bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 transition-all shadow-sm cursor-pointer active:scale-95"
            >
              <ClipboardList className="w-4 h-4" />
              <span>Attendance ({presentCount})</span>
            </button>
          )}

          {!isExternal && committeeName && (
            <>
              {localRecState === 'idle' && (
                <button
                  onClick={() => runAction('start-recording')}
                  className="flex items-center gap-2 h-12 px-4 rounded-xl font-black text-xs uppercase tracking-wider bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 transition-all shadow-sm cursor-pointer active:scale-95"
                >
                  <Circle className="w-3.5 h-3.5 fill-rose-600 text-rose-600" />
                  <span>Record</span>
                </button>
              )}

              {localRecState === 'recording' && (
                <>
                  <button
                    onClick={() => runAction('pause-recording')}
                    className="flex items-center gap-1.5 h-12 px-3.5 rounded-xl font-black text-xs uppercase tracking-wider bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 transition-all cursor-pointer active:scale-95"
                  >
                    <Pause className="w-4 h-4" />
                    <span>In-Camera</span>
                  </button>
                  <button
                    onClick={() => runAction('stop-recording')}
                    className="flex items-center gap-2 h-12 px-4 rounded-xl font-black text-xs uppercase tracking-wider bg-red-600 hover:bg-red-700 text-white shadow-md transition-all cursor-pointer active:scale-95"
                  >
                    <Square className="w-3.5 h-3.5 fill-white" />
                    <span className="font-mono">{formatDuration(localRecSeconds)}</span>
                  </button>
                </>
              )}

              {localRecState === 'paused' && (
                <>
                  <button
                    onClick={() => runAction('resume-recording')}
                    className="flex items-center gap-1.5 h-12 px-3.5 rounded-xl font-black text-xs uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white shadow-md transition-all cursor-pointer active:scale-95"
                  >
                    <Play className="w-4 h-4 fill-white" />
                    <span>Resume</span>
                  </button>
                  <button
                    onClick={() => runAction('stop-recording')}
                    className="flex items-center gap-2 h-12 px-4 rounded-xl font-black text-xs uppercase tracking-wider bg-slate-800 hover:bg-slate-700 text-white transition-all cursor-pointer active:scale-95"
                  >
                    <Square className="w-3.5 h-3.5 fill-white" />
                    <span className="font-mono">{formatDuration(localRecSeconds)}</span>
                  </button>
                </>
              )}
            </>
          )}

          {!isExternal && committeeName && (
            <button
              onClick={handleNotifyCommitteeChat}
              disabled={chatNotifyState !== 'idle'}
              className={`flex items-center gap-2 h-12 px-3.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-sm cursor-pointer active:scale-95 border ${
                chatNotifyState === 'sent'
                  ? 'bg-emerald-600 border-emerald-700 text-white'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
              }`}
            >
              {chatNotifyState === 'sent' ? (
                <>
                  <Check className="w-4 h-4" /> Notified
                </>
              ) : (
                <>
                  <MessageSquare className="w-4 h-4" />{' '}
                  {chatNotifyState === 'sending' ? '...' : 'Notify Chat'}
                </>
              )}
            </button>
          )}

          <button
            onClick={() => runAction('toggle-mic')}
            className={`flex items-center gap-2 h-12 px-3.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-sm cursor-pointer active:scale-95 border ${
              isLocalMicMuted
                ? 'bg-red-600 border-red-700 text-white'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            {isLocalMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{isLocalMicMuted ? 'Muted' : 'Mic'}</span>
          </button>

          <button
            onClick={() => setIsDrawerOpen(true)}
            className="flex items-center gap-2 h-12 px-4 bg-slate-900 border border-slate-950 text-ewc-mint hover:bg-slate-800 rounded-xl font-black text-xs uppercase tracking-wide transition-all shadow-md cursor-pointer active:scale-95"
          >
            <Sliders className="w-4 h-4 text-ewc-mint" />
            <span>Controls</span>
            {hasActiveOverrides && (
              <span className="w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse ml-0.5 shrink-0" />
            )}
          </button>
        </div>
      </div>

      {/* IN-CAMERA PAUSED STRIP */}
      {localRecState === 'paused' && (
        <div className="mb-4 bg-amber-100 border-2 border-amber-400 text-amber-950 rounded-2xl px-5 py-3 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 font-black text-sm uppercase tracking-wider">
            <Pause className="w-5 h-5 text-amber-700 shrink-0" />
            <span>Recording Paused for In-Camera Session — Confidential audio is NOT being captured</span>
          </div>
          <button
            onClick={() => runAction('resume-recording')}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer shrink-0"
          >
            Resume Recording
          </button>
        </div>
      )}

      {/* RECORDING ACTIVE STRIP */}
      {localRecState === 'recording' && (
        <div className="mb-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl px-5 py-2.5 flex items-center justify-between gap-4 shrink-0 text-xs font-bold">
          <span className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" />
            Recording Active ({localRecMode || 'Audio'}) • Tip: Do a quick verbal roll call &amp; tap Attendance so AI matches every voice cleanly.
          </span>
          <span className="font-mono text-rose-700 font-black">
            {formatDuration(localRecSeconds)}
          </span>
        </div>
      )}

      {callError && (
        <div className="mb-4 bg-rose-50 border-2 border-rose-200 text-rose-900 rounded-2xl p-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 font-bold">
            <AlertTriangle className="w-6 h-6 text-rose-600 shrink-0" />
            <span>{callError}</span>
          </div>
          <button
            onClick={() => runAction('retry-call')}
            className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-sm flex items-center gap-2 cursor-pointer shrink-0"
          >
            <RefreshCw className="w-4 h-4" /> Retry Connection
          </button>
        </div>
      )}

      {showIdleWarning && (
        <div className="mb-4 bg-amber-50 border-2 border-amber-300 text-amber-950 rounded-2xl p-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 font-bold">
            <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
            <span>No remote participants have joined for 30 minutes. Keep the room open?</span>
          </div>
          <button
            onClick={() => runAction('reset-idle')}
            className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-sm cursor-pointer shrink-0"
          >
            Keep Meeting Open
          </button>
        </div>
      )}

      {/* LOBBY & ACTIVE PARTICIPANTS */}
      <div className="flex-1 grid grid-cols-2 gap-7 min-h-0 w-full">
        <div className="bg-white rounded-3xl shadow-sm border border-slate-200 flex flex-col overflow-hidden">
          <div className="p-6 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-4">
              <ShieldAlert className="w-7 h-7 text-amber-500" />
              <h3 className="text-2xl font-black text-slate-800 tracking-tight">
                Security Lobby ({lobbyUsers.length})
              </h3>
            </div>
            {lobbyUsers.length > 1 && (
              <button
                onClick={() => runAction('admit-all')}
                className="bg-blue-600 hover:bg-blue-700 text-white h-11 px-5 rounded-xl font-black text-sm shadow-md transition-colors cursor-pointer flex items-center gap-2 active:scale-95"
              >
                <UserCheck className="w-4 h-4" /> Admit All
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-slate-50/30">
            {lobbyUsers.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-3">
                <Users className="w-16 h-16 text-slate-200" />
                <p className="text-xl font-bold tracking-wide">Lobby is empty</p>
              </div>
            ) : (
              lobbyUsers.map((user) => (
                <div
                  key={user.uiKey}
                  className="flex justify-between items-center bg-white border border-slate-200 p-6 rounded-2xl shadow-sm"
                >
                  <p className="text-2xl font-black text-slate-800 truncate pr-4">
                    {user.displayName || 'Guest Member'}
                  </p>
                  <button
                    onClick={() => runAction('admit', user.rawId)}
                    className="bg-blue-600 hover:bg-blue-700 text-white h-14 px-8 rounded-xl font-black text-lg active:scale-95 transition-all cursor-pointer shadow-md shrink-0"
                  >
                    Admit
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-3xl shadow-sm border border-slate-200 flex flex-col overflow-hidden">
          <div className="p-6 border-b border-slate-100 bg-slate-50 flex justify-between items-center shrink-0">
            <div className="flex items-center gap-4">
              <CheckCircle2 className="w-7 h-7 text-emerald-500" />
              <h3 className="text-2xl font-black text-slate-800 tracking-tight">
                In The Room ({activeUsers.length})
              </h3>
            </div>
            {activeUsers.length > 0 && (
              <button
                onClick={() => runAction('mute-all')}
                className="bg-slate-900 hover:bg-slate-800 text-white h-11 px-5 rounded-xl font-black text-sm shadow-md transition-colors cursor-pointer active:scale-95"
              >
                Mute All
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-slate-50/30">
            {activeUsers.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-3">
                <Users className="w-16 h-16 text-slate-200" />
                <p className="text-xl font-bold tracking-wide">No active members joined yet</p>
              </div>
            ) : (
              activeUsers.map((user) => {
                const isPinned = pinnedUserId === user.rawId;
                return (
                  <div
                    key={user.uiKey}
                    className={`flex justify-between items-center bg-white border p-5 rounded-2xl shadow-sm transition-all ${
                      user.isSpeaking
                        ? 'border-emerald-400 ring-2 ring-emerald-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 pr-3">
                      <div className="min-w-0">
                        <p className="text-xl font-black text-slate-800 truncate">
                          {user.displayName}
                        </p>
                        <div className="flex items-center gap-3 mt-1">
                          {user.isMuted && (
                            <span className="text-red-500 font-black text-xs flex items-center gap-1 uppercase tracking-wider">
                              <MicOff className="w-3.5 h-3.5" /> Muted
                            </span>
                          )}
                          {user.isSpeaking && !user.isMuted && (
                            <span className="text-emerald-600 font-black text-xs uppercase tracking-wider">
                              Speaking
                            </span>
                          )}
                          {user.isSharingScreen && (
                            <span className="text-blue-600 font-black text-xs flex items-center gap-1 uppercase tracking-wider">
                              <Monitor className="w-3.5 h-3.5" /> Sharing
                            </span>
                          )}
                        </div>
                      </div>
                      {raisedHandsMap[user.rawId] && (
                        <div className="bg-amber-100 text-amber-700 p-2 rounded-xl border border-amber-200 flex items-center justify-center animate-bounce shrink-0">
                          <Hand className="w-5 h-5 fill-amber-600" />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {confirmKickKey === user.uiKey ? (
                        <div className="flex items-center gap-2 animate-in fade-in duration-200">
                          <button
                            onClick={() => setConfirmKickKey(null)}
                            className="h-12 px-4 bg-slate-100 border text-slate-700 font-black text-sm rounded-xl cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={() => {
                              setConfirmKickKey(null);
                              runAction('kick', user.rawId);
                            }}
                            className="h-12 px-5 bg-red-600 text-white font-black text-sm rounded-xl shadow-md cursor-pointer"
                          >
                            Eject
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            onClick={() => runAction('pin-participant', user.rawId)}
                            title={isPinned ? 'Remove TV Spotlight' : 'Spotlight on TV'}
                            className={`h-12 w-12 flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                              isPinned
                                ? 'bg-ewc-blue border-ewc-dark text-white'
                                : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-blue-50 hover:text-ewc-blue'
                            }`}
                          >
                            {isPinned ? <PinOff className="w-5 h-5" /> : <Pin className="w-5 h-5" />}
                          </button>

                          {!user.isMuted && (
                            <button
                              onClick={() => runAction('mute', user.rawId)}
                              title="Mute participant"
                              className="bg-slate-100 text-slate-600 h-12 w-12 flex items-center justify-center rounded-xl border border-slate-200 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
                            >
                              <Mic className="w-5 h-5" />
                            </button>
                          )}

                          <button
                            onClick={() => setConfirmKickKey(user.uiKey)}
                            title="Remove participant"
                            className="bg-slate-100 text-slate-500 h-12 w-12 flex items-center justify-center rounded-xl border border-slate-200 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
                          >
                            <UserMinus className="w-5 h-5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* SLIDE-OUT ROLL CALL & ATTENDANCE DRAWER */}
      <AttendanceDrawer
        isOpen={isAttendanceOpen}
        onClose={() => setIsAttendanceOpen(false)}
        committeeName={committeeName}
        meetingTitle={linkedMeetingTitle}
        isNewMeetingSession={isNewMeetingSession}
        onSwitchSession={() => {
          setIsAttendanceOpen(false);
          setIsSessionPickerOpen(true);
        }}
        presentCount={presentCount}
        attendanceError={attendanceError}
        attendanceSavedBanner={attendanceSavedBanner}
        loadingRoster={loadingRoster}
        committeeRoster={committeeRoster}
        attendanceMap={attendanceMap}
        onSetAttendance={handleSetAttendance}
        activeUsers={activeUsers}
        offlineGuests={offlineGuests}
        onAddOfflineGuest={handleAddOfflineGuest}
        onRemoveOfflineGuest={handleRemoveOfflineGuest}
        savingAttendance={savingAttendance}
        onReloadRoster={() =>
          loadCommitteeRosterForRollCall({
            meetingId: isNewMeetingSession ? '' : linkedMeetingId,
            createNew: isNewMeetingSession,
            meetingTitle: linkedMeetingTitle,
            suppressPicker: true,
          })
        }
        onSaveAttendance={handleSaveAttendance}
      />

      {/* MEETING SESSION PICKER MODAL */}
      <MeetingSessionPickerModal
        isOpen={isSessionPickerOpen}
        canDismiss={Boolean(linkedMeetingId) || isNewMeetingSession}
        onClose={() => setIsSessionPickerOpen(false)}
        committeeName={committeeName}
        todaysMeetings={todaysCommitteeMeetings}
        linkedMeetingId={linkedMeetingId}
        isNewMeetingSession={isNewMeetingSession}
        suggestedNewTitle={suggestedNewTitle}
        onSelectExisting={(m) => {
          setIsSessionPickerOpen(false);
          loadCommitteeRosterForRollCall({ meetingId: m.id, suppressPicker: true });
        }}
        onStartNew={(title) => {
          setIsSessionPickerOpen(false);
          loadCommitteeRosterForRollCall({
            createNew: true,
            meetingTitle: title,
            suppressPicker: true,
          });
        }}
      />

      {/* POST-RECORDING AI MINUTES MODAL */}
      <AiMinutesModal
        localRecState={localRecState}
        localRecSeconds={localRecSeconds}
        localRecResult={localRecResult}
        localRecError={localRecError}
        committeeName={committeeName}
        todaysMeetings={todaysCommitteeMeetings}
        linkedMeetingId={linkedMeetingId}
        linkedMeetingTitle={linkedMeetingTitle}
        isNewMeetingSession={isNewMeetingSession}
        suggestedNewTitle={suggestedNewTitle}
        onDiscard={() => runAction('discard-recording')}
        onGenerate={handleTriggerGenerateMinutes}
        onSaveVaultOnly={handleTriggerSaveVaultOnly}
        onKeepLocal={() => runAction('keep-recording-local')}
        onExportLocal={() => runAction('export-recording-local')}
        onDismiss={() => runAction('dismiss-ai-modal')}
      />

      {/* SLIDE-OUT ROOM CONTROLS DRAWER */}
      <RoomControlsDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        isLocalMicMuted={isLocalMicMuted}
        micLevel={micLevel}
        availableDevices={availableDevices}
        activeAudioInfo={activeAudioInfo}
        roomVolume={roomVolume}
        onRoomVolumeChange={(v) => {
          setRoomVolume(v);
          onVolumeChange?.(v);
        }}
        isLocalVideoOn={isLocalVideoOn}
        isPipVisible={isPipVisible}
        onTogglePip={() => {
          const next = !isPipVisible;
          setIsPipVisible(next);
          window.api?.togglePip?.(next);
        }}
        isCaptionsOn={isCaptionsOn}
        isPrivacyActive={isPrivacyActive}
        onRunAction={runAction}
      />
    </div>
  );
};

export default TeamsLobby;
