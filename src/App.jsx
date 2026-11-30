import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Lock,
  X,
  PhoneOff,
  Users,
  Sliders,
  LogOut,
  Volume2,
  MonitorCheck,
  RefreshCw,
  AlertTriangle,
  RotateCcw,
  Delete,
  Check,
  Mic,
  Video,
  Wifi,
  Calendar,
  Monitor,
  Settings,
  Save,
  Clock,
} from 'lucide-react';
import ewcLogo from './assets/ewc-logo.png';
import TeamsLobby, { pickBestHardwareDevice } from './TeamsLobby';

const EVENTS_PER_PAGE = 3;
const ANNOUNCEMENTS_PER_PAGE = 2;

function formatMeetingIdDisplay(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  return digits.replace(/(\d{3})(?=\d)/g, '$1 ');
}

function cleanIpcErrorMessage(err) {
  const raw = String(err?.message || err || 'Unknown error');
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim();
}

export default function App() {
  const [viewState, setViewState] = useState('grid');
  const [selectedCommittee, setSelectedCommittee] = useState(null);
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState('');
  const [verifyingPin, setVerifyingPin] = useState(false);

  const [committees, setCommittees] = useState([]);
  const [todaysMeetings, setTodaysMeetings] = useState([]);
  const [signage, setSignage] = useState({ announcements: [], upcomingEvents: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [networkError, setNetworkError] = useState('');
  const [networkErrorDetail, setNetworkErrorDetail] = useState('');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');

  // --- HARDWARE-AGNOSTIC KIOSK CONFIG ---
  const [kioskConfig, setKioskConfig] = useState({
    apiBaseUrl: '',
    hasKioskApiKey: false,
    adminPin: '9999',
    swapDisplays: false,
    uiZoom: 1.0,
    volume: 85,
    preferredMicLabel: '',
    preferredSpeakerLabel: '',
    preferredCameraLabel: '',
  });
  const [configApiUrlDraft, setConfigApiUrlDraft] = useState('');
  const [configKeyDraft, setConfigKeyDraft] = useState('');
  const [savingBackendConfig, setSavingBackendConfig] = useState(false);

  // --- CONNECTION STATE LOCKS & EXTERNAL FORM ---
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectingTarget, setConnectingTarget] = useState(null);
  const [isExternalFormOpen, setIsExternalFormOpen] = useState(false);
  const [externalMeetingId, setExternalMeetingId] = useState('');
  const [externalPasscode, setExternalPasscode] = useState('');
  const [showTouchNumpad, setShowTouchNumpad] = useState(true);

  // --- ADMIN SETTINGS PANEL STATES ---
  const [isAdminPinPromptOpen, setIsAdminPinPromptOpen] = useState(false);
  const [adminPinEntry, setAdminPinEntry] = useState('');
  const [adminPinError, setAdminPinError] = useState('');
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [diagnostics, setDiagnostics] = useState(null);
  const [isScanningDevices, setIsScanningDevices] = useState(false);

  // --- WALL TV STANDBY CLOCK & AUTO-CYCLING CAROUSEL ---
  const [clockState, setClockState] = useState({ dateStr: '', timeStr: '' });
  const [eventPageIdx, setEventPageIdx] = useState(0);
  const [annPageIdx, setAnnPageIdx] = useState(0);

  const logoTapRef = useRef({ count: 0, lastTap: 0 });
  const kioskConfigRef = useRef(kioskConfig);
  const diagnosticsRef = useRef(diagnostics);
  const lastBackendSigRef = useRef('');

  useEffect(() => {
    kioskConfigRef.current = kioskConfig;
  }, [kioskConfig]);

  useEffect(() => {
    diagnosticsRef.current = diagnostics;
  }, [diagnostics]);

  const urlParams = new URLSearchParams(window.location.search);
  const currentScreenRole = urlParams.get('screen') || 'touch';

  const pageTransition = {
    initial: { opacity: 0, y: 15 },
    animate: { opacity: 1, y: 0, transition: { duration: 0.3, ease: 'easeOut' } },
    exit: { opacity: 0, y: -15, transition: { duration: 0.2, ease: 'easeIn' } },
  };

  const loadBootstrap = useCallback(async () => {
    try {
      if (!window.api?.kioskBootstrap) {
        throw new Error(
          'Electron preload bridge not detected. Launch via "npm run electron:dev" (not a plain browser).'
        );
      }
      setNetworkError('');
      setNetworkErrorDetail('');
      setNeedsSetup(false);
      const data = await window.api.kioskBootstrap();
      setCommittees(data.committees || []);
      setTodaysMeetings(data.todaysMeetings || []);
      setSignage(data.signage || { announcements: [], upcomingEvents: [] });
      setIsLoading(false);
    } catch (error) {
      const msg = cleanIpcErrorMessage(error);
      setNetworkErrorDetail(msg);
      if (msg.includes('KIOSK_UNCONFIGURED') || msg.includes('X-Kiosk-Key')) {
        setNeedsSetup(true);
        setNetworkError('Boardroom Kiosk needs your Toolbox API Key to connect.');
      } else {
        setNetworkError('Waiting for boardroom network / Toolbox backend...');
      }
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    window.api?.getKioskConfig?.().then((cfg) => {
      if (!cfg) return;
      setKioskConfig(cfg);
      setConfigApiUrlDraft(cfg.apiBaseUrl || '');
      lastBackendSigRef.current = `${cfg.apiBaseUrl}|${cfg.hasKioskApiKey}`;
    });

    const unsubCfg = window.api?.onConfigUpdated?.((cfg) => {
      setKioskConfig(cfg);
      setConfigApiUrlDraft(cfg.apiBaseUrl || '');
      // Immediately re-bootstrap BOTH Touchscreen and Wall TV when API URL or Key changes
      const sig = `${cfg.apiBaseUrl}|${cfg.hasKioskApiKey}`;
      if (cfg.hasKioskApiKey && sig !== lastBackendSigRef.current) {
        lastBackendSigRef.current = sig;
        loadBootstrap();
      }
    });
    return () => unsubCfg?.();
  }, [loadBootstrap]);

  // --- WALL TV LIVE CLOCK ---
  useEffect(() => {
    if (currentScreenRole !== 'tv') return;
    const updateClock = () => {
      const now = new Date();
      setClockState({
        dateStr: now.toLocaleDateString('en-CA', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        }),
        timeStr: now.toLocaleTimeString('en-CA', {
          hour: 'numeric',
          minute: '2-digit',
        }),
      });
    };
    updateClock();
    const timer = setInterval(updateClock, 15000);
    return () => clearInterval(timer);
  }, [currentScreenRole]);

  // --- AUTO-CYCLE UPCOMING EVENTS CAROUSEL (10s) ---
  const totalEventPages = Math.max(
    1,
    Math.ceil((signage.upcomingEvents?.length || 0) / EVENTS_PER_PAGE)
  );
  useEffect(() => {
    if (currentScreenRole !== 'tv' || viewState === 'active' || totalEventPages <= 1) {
      setEventPageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setEventPageIdx((prev) => (prev + 1) % totalEventPages);
    }, 10000);
    return () => clearInterval(timer);
  }, [currentScreenRole, viewState, totalEventPages]);

  // --- AUTO-CYCLE ANNOUNCEMENTS CAROUSEL (12s) ---
  const totalAnnPages = Math.max(
    1,
    Math.ceil((signage.announcements?.length || 0) / ANNOUNCEMENTS_PER_PAGE)
  );
  useEffect(() => {
    if (currentScreenRole !== 'tv' || viewState === 'active' || totalAnnPages <= 1) {
      setAnnPageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setAnnPageIdx((prev) => (prev + 1) % totalAnnPages);
    }, 12000);
    return () => clearInterval(timer);
  }, [currentScreenRole, viewState, totalAnnPages]);

  const playChimeOnTv = useCallback(async (preferredSpeakerId = null) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      if (preferredSpeakerId && typeof ctx.setSinkId === 'function') {
        try {
          await ctx.setSinkId(preferredSpeakerId);
        } catch (err) {
          console.warn('setSinkId not applied:', err);
        }
      }
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = ctx.currentTime + idx * 0.14;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.25, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.38);
      });
      setTimeout(() => ctx.close().catch(() => {}), 1500);
    } catch (err) {
      console.warn('Test chime failed:', err);
    }
  }, []);

  const scanTvHardware = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d) => ({ deviceId: d.deviceId, label: d.label || 'Unnamed Microphone' }));
      const speakers = devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d) => ({ deviceId: d.deviceId, label: d.label || 'Unnamed Speaker' }));
      const cameras = devices
        .filter((d) => d.kind === 'videoinput')
        .map((d) => ({ deviceId: d.deviceId, label: d.label || 'Unnamed Camera' }));

      const cfg = kioskConfigRef.current;
      const resolvedMic = pickBestHardwareDevice(mics, cfg.preferredMicLabel, 'audio');
      const resolvedSpeaker = pickBestHardwareDevice(speakers, cfg.preferredSpeakerLabel, 'audio');
      const resolvedCamera = pickBestHardwareDevice(cameras, cfg.preferredCameraLabel, 'video');

      window.api?.broadcastDiagnostics?.({
        scannedAt: new Date().toLocaleTimeString(),
        mics,
        speakers,
        cameras,
        resolvedMicLabel: resolvedMic?.label || 'None detected',
        resolvedSpeakerLabel: resolvedSpeaker?.label || 'None detected',
        resolvedCameraLabel: resolvedCamera?.label || 'None detected',
      });
      return { resolvedSpeaker };
    } catch (err) {
      window.api?.broadcastDiagnostics?.({
        scannedAt: new Date().toLocaleTimeString(),
        error: err?.message || 'Unable to enumerate media devices.',
        mics: [],
        speakers: [],
        cameras: [],
      });
      return {};
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (needsSetup) return;
    if (networkError) {
      const timer = setInterval(loadBootstrap, 4000);
      return () => clearInterval(timer);
    }
    if (viewState === 'grid') {
      const refreshTimer = setInterval(loadBootstrap, 60 * 1000);
      return () => clearInterval(refreshTimer);
    }
  }, [networkError, needsSetup, viewState, loadBootstrap]);

  useEffect(() => {
    if (currentScreenRole !== 'tv' || !window.api) return;
    const unsubStart = window.api.onMeetingStarted?.((committee) => {
      setSelectedCommittee(committee);
      setViewState('active');
    });
    const unsubEnd = window.api.onMeetingEnded?.(() => {
      setViewState('grid');
      setSelectedCommittee(null);
      loadBootstrap();
    });
    const unsubDiag = window.api.onDiagnosticsRequested?.(() => scanTvHardware());
    const unsubAction = window.api.onCallActionTriggered?.(async ({ action }) => {
      if (action === 'play-test-chime') {
        const { resolvedSpeaker } = await scanTvHardware();
        playChimeOnTv(resolvedSpeaker?.deviceId);
      }
    });
    const unsubVol = window.api.onVolumeChanged?.((level) => {
      const clamped = Math.max(0, Math.min(1, Number(level) / 100));
      document.querySelectorAll('audio, video').forEach((el) => {
        if (!el.muted) el.volume = clamped;
      });
    });
    return () => {
      unsubStart?.();
      unsubEnd?.();
      unsubDiag?.();
      unsubAction?.();
      unsubVol?.();
    };
  }, [currentScreenRole, scanTvHardware, playChimeOnTv, loadBootstrap]);

  useEffect(() => {
    if (currentScreenRole !== 'touch' || !window.api) return;
    const unsubDiag = window.api.onDiagnosticsReceived?.((data) => {
      setDiagnostics(data);
      setIsScanningDevices(false);
    });
    const unsubRemoteEnd = window.api.onCallEndedRemotely?.((reason) => {
      setViewState('grid');
      setSelectedCommittee(null);
      loadBootstrap();
      if (reason) {
        setSessionNotice(reason);
        setTimeout(() => setSessionNotice(''), 8000);
      }
    });

    window.api.requestDiagnostics?.();
    const sendBeat = () => {
      const d = diagnosticsRef.current;
      window.api?.kioskSendHeartbeat?.({
        activeMeeting: viewState === 'active' ? selectedCommittee?.name || 'Active Call' : '',
        hardware: d
          ? {
              micLabel: d.resolvedMicLabel,
              speakerLabel: d.resolvedSpeakerLabel,
              cameraLabel: d.resolvedCameraLabel,
              micsCount: d.mics?.length || 0,
              speakersCount: d.speakers?.length || 0,
              camerasCount: d.cameras?.length || 0,
            }
          : null,
      });
    };

    const initBeatTimer = setTimeout(sendBeat, 4000);
    const beatInterval = setInterval(sendBeat, 2 * 60 * 1000);
    return () => {
      clearTimeout(initBeatTimer);
      clearInterval(beatInterval);
      unsubDiag?.();
      unsubRemoteEnd?.();
    };
  }, [currentScreenRole, viewState, selectedCommittee, loadBootstrap]);

  useEffect(() => {
    if (isAdminOpen && currentScreenRole === 'touch') {
      setIsScanningDevices(true);
      window.api?.requestDiagnostics?.();
    }
  }, [isAdminOpen, currentScreenRole]);

  const handleLogoTap = () => {
    const now = Date.now();
    if (now - logoTapRef.current.lastTap > 1800) logoTapRef.current.count = 1;
    else logoTapRef.current.count += 1;
    logoTapRef.current.lastTap = now;
    if (logoTapRef.current.count >= 5) {
      logoTapRef.current.count = 0;
      setAdminPinEntry('');
      setAdminPinError('');
      setIsAdminPinPromptOpen(true);
    }
  };

  const handleSaveHardwarePref = async (patch) => {
    const updated = await window.api?.saveKioskConfig?.(patch);
    if (updated) {
      setKioskConfig(updated);
      window.api?.requestDiagnostics?.();
    }
  };

  const handleVolumeChange = (nextVal) => {
    const num = Number(nextVal);
    setKioskConfig((prev) => ({ ...prev, volume: num }));
    window.api?.setVolume?.(num);
  };

  const handleZoomChange = (nextZoom) => {
    const num = Number(nextZoom);
    setKioskConfig((prev) => ({ ...prev, uiZoom: num }));
    window.api?.setUiZoom?.(num);
  };

  const handleSaveBackendSettings = async () => {
    setSavingBackendConfig(true);
    try {
      const updated = await window.api.saveKioskConfig({
        apiBaseUrl: configApiUrlDraft.trim(),
        ...(configKeyDraft.trim() ? { kioskApiKey: configKeyDraft.trim() } : {}),
      });
      setKioskConfig(updated);
      setConfigKeyDraft('');
      await loadBootstrap();
    } finally {
      setSavingBackendConfig(false);
    }
  };

  const handleSelectCommittee = async (committee) => {
    if (isConnecting) return;
    setSessionNotice('');
    setPinEntry('');
    setPinError('');

    if (committee.requiresPin) {
      setSelectedCommittee(committee);
      setViewState('pin');
      return;
    }

    setIsConnecting(true);
    setConnectingTarget(committee.id);
    try {
      const check = await window.api.kioskCheckRoom(committee.id);
      if (check?.requiresPin) {
        setCommittees((prev) =>
          prev.map((c) => (c.id === committee.id ? { ...c, requiresPin: true } : c))
        );
        setSelectedCommittee(check.committee || { ...committee, requiresPin: true });
        setIsConnecting(false);
        setConnectingTarget(null);
        setViewState('pin');
        return;
      }
      const freshCommittee = check?.committee || committee;
      setSelectedCommittee(freshCommittee);
      launchMeeting(freshCommittee);
    } catch (err) {
      setIsConnecting(false);
      setConnectingTarget(null);
      setSessionNotice(cleanIpcErrorMessage(err) || 'Could not verify room status.');
    }
  };

  const handleVerifyCommitteePin = async () => {
    if (!selectedCommittee || pinEntry.length < 4 || verifyingPin) return;
    setVerifyingPin(true);
    setPinError('');
    try {
      const res = await window.api.kioskVerifyPin(selectedCommittee.id, pinEntry);
      if (res?.verified && res.committee) {
        setSelectedCommittee(res.committee);
        setConnectingTarget(res.committee.id);
        launchMeeting(res.committee);
      } else {
        setPinError('Incorrect PIN — Please try again');
        setPinEntry('');
      }
    } catch (err) {
      setPinError(cleanIpcErrorMessage(err) || 'Incorrect PIN — Please try again');
      setPinEntry('');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleJoinExternal = () => {
    const cleanId = externalMeetingId.replace(/\s/g, '');
    if (!cleanId) return;
    setSessionNotice('');
    setConnectingTarget('external');
    launchMeeting({
      name: 'External Teams Meeting',
      meetingId: cleanId,
      passcode: externalPasscode.trim(),
      requiresPin: false,
      isExternal: true,
    });
  };

  const launchMeeting = (committeeOrExternal) => {
    setIsConnecting(true);
    setTimeout(() => {
      setViewState('active');
      setPinEntry('');
      setPinError('');
      setIsConnecting(false);
      setConnectingTarget(null);
      setIsExternalFormOpen(false);
      setExternalMeetingId('');
      setExternalPasscode('');
      window.api?.startMeeting?.({
        url: committeeOrExternal.meetUrl || '',
        name: committeeOrExternal.name || 'External Meeting',
        meetingId: committeeOrExternal.meetingId || '',
        passcode: committeeOrExternal.passcode || '',
        committee: committeeOrExternal,
      });
    }, 300);
  };

  const endMeeting = () => {
    window.api?.endMeeting?.();
    setViewState('grid');
    setSelectedCommittee(null);
    loadBootstrap();
  };

  if (isLoading) {
    return (
      <div className="w-screen h-screen bg-ewc-mint flex flex-col items-center justify-center gap-6 select-none">
        <img src={ewcLogo} alt="East Whitby Co-op" className="w-32 h-32 object-contain drop-shadow-md" />
        <div className="animate-spin rounded-full h-12 w-12 border-b-4 border-ewc-blue" />
        <p className="text-ewc-dark font-bold tracking-widest uppercase text-sm">
          Connecting to EWC Toolbox...
        </p>
      </div>
    );
  }

  // =========================================================================
  // WALL TV DISPLAY SHELL
  // =========================================================================
  if (currentScreenRole === 'tv') {
    const hasSignage =
      (signage.upcomingEvents?.length || 0) > 0 || (signage.announcements?.length || 0) > 0;
    const hasTodaysMeetings = todaysMeetings.length > 0;

    const visibleEvents = (signage.upcomingEvents || []).slice(
      eventPageIdx * EVENTS_PER_PAGE,
      eventPageIdx * EVENTS_PER_PAGE + EVENTS_PER_PAGE
    );
    const visibleAnnouncements = (signage.announcements || []).slice(
      annPageIdx * ANNOUNCEMENTS_PER_PAGE,
      annPageIdx * ANNOUNCEMENTS_PER_PAGE + ANNOUNCEMENTS_PER_PAGE
    );

    return (
      <div className="w-screen h-screen bg-ewc-dark text-white overflow-hidden flex flex-col relative select-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-ewc-blue/10 rounded-full blur-[140px] pointer-events-none" />
        <AnimatePresence mode="wait">
          {viewState !== 'active' ? (
            <motion.div
              key="tv-idle"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.02 }}
              className="w-full h-full flex flex-col justify-between z-10"
            >
              {/* TOP BRANDING HEADER */}
              <div className="px-10 pt-8 pb-5 border-b border-white/10 flex items-center justify-between gap-6 shrink-0">
                <div className="flex items-center gap-5 min-w-0">
                  <img
                    src={ewcLogo}
                    alt="East Whitby Co-op"
                    className="w-16 h-16 xl:w-20 xl:h-20 object-contain drop-shadow-2xl shrink-0"
                  />
                  <div className="min-w-0">
                    <h1 className="text-3xl xl:text-5xl font-extrabold tracking-wide truncate">
                      East Whitby Co-operative Homes
                    </h1>
                    <p className="text-sm xl:text-lg text-ewc-mint tracking-widest uppercase font-semibold mt-0.5">
                      Boardroom Standby Display
                    </p>
                  </div>
                </div>
              </div>

              {/* MAIN CONTENT AREA */}
              <div className="flex-1 flex flex-col px-10 py-6 gap-5 min-h-0 overflow-hidden">
                {hasTodaysMeetings && (
                  <div className="bg-ewc-mint/15 border border-ewc-mint/40 rounded-2xl px-6 py-4 flex items-center gap-5 shrink-0 overflow-hidden">
                    <div className="flex items-center gap-2.5 text-ewc-mint font-black uppercase tracking-widest text-xs xl:text-sm shrink-0 border-r border-ewc-mint/30 pr-5">
                      <Calendar className="w-5 h-5" />
                      <span>Today in the Boardroom</span>
                    </div>
                    <div className="flex items-center gap-4 overflow-x-auto min-w-0">
                      {todaysMeetings.map((m) => (
                        <div
                          key={m.id}
                          className="bg-black/30 border border-white/15 rounded-xl px-4 py-2 flex items-center gap-3 shrink-0"
                        >
                          <span className="text-xs font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-ewc-mint text-ewc-dark">
                            {m.committee}
                          </span>
                          <span className="text-base xl:text-lg font-bold text-white">
                            {m.title}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {hasSignage ? (
                  <div className="flex-1 grid grid-cols-12 gap-7 min-h-0 overflow-hidden">
                    {/* UPCOMING EVENTS (AUTO-CYCLING 3 PER PAGE) */}
                    <div className="col-span-5 bg-black/25 backdrop-blur-md border border-white/10 rounded-3xl p-7 flex flex-col min-h-0">
                      <div className="flex items-center justify-between gap-3 mb-5 shrink-0">
                        <h2 className="text-base xl:text-xl font-black uppercase tracking-widest text-ewc-mint flex items-center gap-2.5">
                          <Calendar className="w-5 h-5" /> Upcoming Events
                        </h2>
                        {totalEventPages > 1 && (
                          <div className="flex items-center gap-1.5">
                            {Array.from({ length: totalEventPages }).map((_, idx) => (
                              <span
                                key={idx}
                                className={`h-2 rounded-full transition-all duration-300 ${
                                  idx === eventPageIdx ? 'w-6 bg-ewc-mint' : 'w-2 bg-white/25'
                                }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex-1 relative overflow-hidden">
                        <AnimatePresence mode="wait">
                          <motion.div
                            key={`ev-page-${eventPageIdx}`}
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0, transition: { duration: 0.4 } }}
                            exit={{ opacity: 0, y: -12, transition: { duration: 0.3 } }}
                            className="space-y-4"
                          >
                            {visibleEvents.length > 0 ? (
                              visibleEvents.map((ev) => (
                                <div
                                  key={ev.id}
                                  className="bg-white/5 border border-white/10 rounded-2xl p-4 xl:p-5"
                                >
                                  <p className="text-xs xl:text-sm font-bold text-ewc-mint uppercase tracking-wider">
                                    {ev.date} {ev.time ? `• ${ev.time}` : ''}
                                  </p>
                                  <p className="text-xl xl:text-2xl font-bold text-white mt-1 leading-snug">
                                    {ev.title}
                                  </p>
                                  {ev.location && (
                                    <p className="text-sm xl:text-base text-slate-300 mt-1 truncate">
                                      {ev.location}
                                    </p>
                                  )}
                                </div>
                              ))
                            ) : (
                              <p className="text-lg text-slate-400 italic mt-4">
                                No upcoming scheduled events.
                              </p>
                            )}
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </div>

                    {/* COMMUNITY ANNOUNCEMENTS (AUTO-CYCLING 2 PER PAGE) */}
                    <div className="col-span-7 bg-black/25 backdrop-blur-md border border-white/10 rounded-3xl p-7 flex flex-col min-h-0">
                      <div className="flex items-center justify-between gap-3 mb-5 shrink-0">
                        <h2 className="text-base xl:text-xl font-black uppercase tracking-widest text-ewc-mint">
                          Community Announcements
                        </h2>
                        {totalAnnPages > 1 && (
                          <div className="flex items-center gap-1.5">
                            {Array.from({ length: totalAnnPages }).map((_, idx) => (
                              <span
                                key={idx}
                                className={`h-2 rounded-full transition-all duration-300 ${
                                  idx === annPageIdx ? 'w-6 bg-ewc-mint' : 'w-2 bg-white/25'
                                }`}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex-1 relative overflow-hidden">
                        <AnimatePresence mode="wait">
                          <motion.div
                            key={`ann-page-${annPageIdx}`}
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0, transition: { duration: 0.4 } }}
                            exit={{ opacity: 0, y: -12, transition: { duration: 0.3 } }}
                            className="space-y-4"
                          >
                            {visibleAnnouncements.length > 0 ? (
                              visibleAnnouncements.map((ann) => (
                                <div
                                  key={ann.id}
                                  className="bg-white/5 border border-white/10 rounded-2xl p-5 xl:p-6"
                                >
                                  <div className="flex items-center justify-between gap-4 mb-2">
                                    <p className="text-xl xl:text-2xl font-bold text-white leading-snug">
                                      {ann.title}
                                    </p>
                                    <span className="text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-ewc-mint/20 text-ewc-mint shrink-0">
                                      {ann.committee}
                                    </span>
                                  </div>
                                  <p className="text-base xl:text-lg text-slate-300 leading-relaxed line-clamp-3">
                                    {ann.body}
                                  </p>
                                </div>
                              ))
                            ) : (
                              <div className="h-full flex flex-col items-center justify-center text-center py-8 opacity-85">
                                <img
                                  src={ewcLogo}
                                  alt="East Whitby Co-op"
                                  className="w-44 h-44 object-contain mb-4"
                                />
                                <p className="text-xl text-slate-300">
                                  Select a committee room on the boardroom touchscreen to start a meeting.
                                </p>
                              </div>
                            )}
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center">
                    <img
                      src={ewcLogo}
                      alt="East Whitby Co-op"
                      className="w-64 h-64 xl:w-80 xl:h-80 drop-shadow-2xl mb-6 object-contain"
                    />
                    <div className="h-1 w-32 bg-ewc-mint rounded-full mb-6" />
                    <p className="text-xl xl:text-2xl text-slate-200 max-w-2xl">
                      Select a committee room on the boardroom touchscreen to start a video conference.
                    </p>
                  </div>
                )}
              </div>

              {/* CLEAN 2-SIDED BOTTOM BAR (Date Left • Clock Right) */}
              <div className="px-10 py-4 bg-black/35 backdrop-blur-md border-t border-white/10 flex items-center justify-between gap-6 shrink-0">
                <div className="flex items-center gap-3 text-slate-200 text-lg xl:text-2xl font-semibold whitespace-nowrap">
                  <Calendar className="w-5 h-5 text-ewc-mint shrink-0" />
                  <span>{clockState.dateStr}</span>
                </div>

                <div className="flex items-center gap-3 text-white text-2xl xl:text-4xl font-black tracking-tight tabular-nums whitespace-nowrap">
                  <Clock className="w-6 h-6 text-ewc-mint shrink-0" />
                  <span>{clockState.timeStr}</span>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="tv-active"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="w-full h-full flex flex-col relative"
            >
              <div className="w-full bg-black/40 backdrop-blur-md border-b border-white/10 px-12 py-4 flex justify-between items-center z-20 shadow-lg shrink-0">
                <div className="flex items-center gap-5">
                  <img src={ewcLogo} alt="EWC" className="w-12 h-12 object-contain" />
                  <div className="text-left">
                    <h2 className="text-2xl font-extrabold text-white tracking-wide">
                      {selectedCommittee?.name || 'Boardroom Session'}
                    </h2>
                    <p className="text-xs uppercase font-bold tracking-widest text-emerald-400 mt-0.5">
                      Live Meeting Conference Stream
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex-1 w-full bg-slate-950 relative overflow-hidden">
                <TeamsLobby
                  meetingUrl={selectedCommittee?.meetUrl}
                  committeeName={selectedCommittee?.name}
                  meetingId={selectedCommittee?.meetingId}
                  passcode={selectedCommittee?.passcode}
                  isExternal={Boolean(selectedCommittee?.isExternal)}
                  screenRole="tv"
                  kioskConfig={kioskConfig}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // =========================================================================
  // TOUCHSCREEN CONTROLLER SHELL
  // =========================================================================
  return (
    <div className="w-screen h-screen bg-slate-50 text-slate-800 overflow-hidden flex font-sans select-none relative">
      {isAdminPinPromptOpen && (
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-[120] flex items-center justify-center p-6">
          <div className="bg-slate-900 text-white border border-slate-700 rounded-3xl p-8 w-full max-w-md shadow-2xl flex flex-col items-center">
            <div className="w-full flex justify-between items-center mb-4">
              <div className="flex items-center gap-2 text-ewc-mint font-bold uppercase tracking-wider text-sm">
                <Sliders className="w-5 h-5" /> Admin Access
              </div>
              <button
                onClick={() => setIsAdminPinPromptOpen(false)}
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
                        setIsAdminPinPromptOpen(false);
                        setAdminPinEntry('');
                        setIsAdminOpen(true);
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

      {isAdminOpen && (
        <div className="absolute inset-0 bg-black/40 backdrop-blur-xs z-[95] flex">
          <div className="w-[520px] h-full bg-slate-900 border-r border-slate-800 shadow-2xl p-7 flex flex-col justify-between text-white overflow-y-auto">
            <div>
              <div className="flex justify-between items-center border-b border-slate-800 pb-4 mb-5">
                <div className="flex items-center gap-3">
                  <Sliders className="w-6 h-6 text-ewc-mint" />
                  <h3 className="text-2xl font-bold tracking-wide">System Admin Center</h3>
                </div>
                <button
                  onClick={() => setIsAdminOpen(false)}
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
                      onClick={() => {
                        setIsScanningDevices(true);
                        window.api?.requestDiagnostics?.();
                      }}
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
                      onChange={(e) => handleSaveHardwarePref({ preferredMicLabel: e.target.value })}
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
                      onChange={(e) => handleSaveHardwarePref({ preferredSpeakerLabel: e.target.value })}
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
                      onChange={(e) => handleSaveHardwarePref({ preferredCameraLabel: e.target.value })}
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
                      onChange={(e) => handleVolumeChange(e.target.value)}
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
                      onChange={(e) => handleZoomChange(e.target.value)}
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
          <div className="flex-1" onClick={() => setIsAdminOpen(false)} />
        </div>
      )}

      {/* LEFT SIDEBAR PANEL */}
      <div className="w-[18%] h-full bg-ewc-mint flex flex-col items-center justify-between py-12 px-6 shadow-2xl z-20 shrink-0 border-r border-black/5">
        <div onClick={handleLogoTap} className="flex flex-col items-center w-full space-y-6 cursor-pointer">
          <img
            src={ewcLogo}
            alt="East Whitby Co-op"
            className="w-32 h-32 object-contain drop-shadow-md active:scale-95 transition-transform"
          />
          <div className="text-center">
            <h1 className="text-2xl font-black text-ewc-blue leading-tight">
              East Whitby
              <br />
              Co-operative
            </h1>
            <p className="text-[11px] text-ewc-dark mt-2 font-bold tracking-widest uppercase">
              Conference Deck
            </p>
          </div>
        </div>

        {viewState === 'active' && (
          <button
            onClick={endMeeting}
            className="w-full py-5 bg-red-600 hover:bg-red-700 text-white rounded-2xl flex flex-col items-center justify-center gap-2 shadow-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer active:scale-95 border-b-4 border-red-800"
          >
            <PhoneOff className="w-6 h-6" />
            End Call
          </button>
        )}
      </div>

      {/* MAIN CONTAINER WORKSPACE */}
      <div className="flex-1 h-full relative bg-white overflow-hidden">
        <AnimatePresence mode="wait">
          {viewState === 'grid' && (
            <motion.div
              key="grid"
              {...pageTransition}
              className="absolute inset-0 p-12 flex flex-col h-full w-full"
            >
              <div className="bg-gradient-to-r from-ewc-mint/30 to-white border-l-8 border-ewc-blue rounded-r-3xl p-7 mb-6 flex justify-between items-center shrink-0 pr-8 gap-4">
                <h2 className="text-4xl font-bold text-ewc-dark tracking-wide">
                  Select a Committee Room
                </h2>
                <div className="flex items-center gap-3">
                  <button
                    onClick={loadBootstrap}
                    title="Refresh rooms & PINs"
                    className="p-4 bg-white hover:bg-slate-100 text-slate-600 border-2 border-slate-200 rounded-2xl transition active:scale-95 cursor-pointer"
                  >
                    <RefreshCw className="w-6 h-6" />
                  </button>
                  <button
                    onClick={() => setIsExternalFormOpen(true)}
                    className="flex items-center gap-3 bg-ewc-blue hover:bg-ewc-dark text-white px-7 py-4 rounded-2xl font-bold text-lg transition-all shadow-md active:scale-95 cursor-pointer"
                  >
                    <Users className="w-6 h-6" />
                    Join External Meeting
                  </button>
                </div>
              </div>

              {sessionNotice && (
                <div className="mb-4 bg-amber-50 border-2 border-amber-200 text-amber-900 rounded-2xl px-6 py-3.5 flex items-center justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-3 font-bold text-base">
                    <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
                    <span>{sessionNotice}</span>
                  </div>
                  <button
                    onClick={() => setSessionNotice('')}
                    className="p-2 hover:bg-amber-100 rounded-xl cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              )}

              {!networkError && todaysMeetings.length > 0 && (
                <div className="mb-5 bg-ewc-mint/20 border-2 border-ewc-mint rounded-2xl p-4 flex items-center gap-4 overflow-x-auto shrink-0">
                  <span className="text-xs font-black uppercase tracking-widest text-ewc-dark flex items-center gap-2 shrink-0 pl-2">
                    <Calendar className="w-4 h-4 text-ewc-blue" /> Today&apos;s Schedule:
                  </span>
                  {todaysMeetings.map((m) => {
                    const matchedRoom = committees.find((c) => c.id === m.committeeId);
                    return (
                      <button
                        key={m.id}
                        disabled={!matchedRoom || isConnecting}
                        onClick={() => matchedRoom && handleSelectCommittee(matchedRoom)}
                        className="px-4 py-2.5 bg-white hover:bg-ewc-blue hover:text-white border border-ewc-blue/30 rounded-xl text-sm font-bold text-ewc-dark shadow-xs transition cursor-pointer shrink-0 flex items-center gap-2 disabled:opacity-50"
                      >
                        <span>
                          {m.committee}: {m.title}
                        </span>
                        {m.requiresPin && <Lock className="w-3.5 h-3.5 opacity-70" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {needsSetup ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center space-y-5">
                  <div className="p-6 bg-slate-100 rounded-full border-2 border-slate-200">
                    <Settings className="w-14 h-14 text-ewc-blue" />
                  </div>
                  <h3 className="text-3xl font-bold text-slate-800">Connect Kiosk to EWC Toolbox</h3>
                  <p className="text-slate-500 text-lg max-w-xl">
                    Enter your Toolbox API URL and Kiosk Device Key once in System Admin Center to
                    sync all permanent committee video rooms automatically.
                  </p>
                  {networkErrorDetail && (
                    <p className="text-xs font-mono text-rose-600 bg-rose-50 border border-rose-200 px-4 py-2 rounded-xl max-w-2xl break-all">
                      {networkErrorDetail}
                    </p>
                  )}
                  <button
                    onClick={() => setIsAdminOpen(true)}
                    className="px-8 py-4 bg-ewc-blue hover:bg-ewc-dark text-white font-bold text-lg rounded-2xl shadow-md flex items-center gap-3 cursor-pointer active:scale-95"
                  >
                    <Sliders className="w-5 h-5" /> Open System Admin Center
                  </button>
                </div>
              ) : networkError ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4">
                  <div className="p-6 bg-amber-50 rounded-full border-2 border-amber-200">
                    <Wifi className="w-14 h-14 text-amber-500 animate-pulse" />
                  </div>
                  <h3 className="text-3xl font-bold text-slate-700">{networkError}</h3>
                  {networkErrorDetail && (
                    <p className="text-sm font-mono text-slate-600 bg-slate-100 border border-slate-200 px-4 py-2.5 rounded-xl max-w-2xl break-all">
                      Detail: {networkErrorDetail}
                    </p>
                  )}
                  <p className="text-slate-500 text-base">Retrying automatically every 4 seconds...</p>
                  <div className="flex gap-4 pt-2">
                    <button
                      onClick={loadBootstrap}
                      className="px-8 py-4 bg-ewc-blue text-white font-bold text-lg rounded-2xl shadow-md flex items-center gap-3 cursor-pointer active:scale-95"
                    >
                      <RefreshCw className="w-5 h-5" /> Retry Now
                    </button>
                    <button
                      onClick={() => setIsAdminOpen(true)}
                      className="px-6 py-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-lg rounded-2xl flex items-center gap-2 cursor-pointer"
                    >
                      <Sliders className="w-5 h-5" /> Settings
                    </button>
                  </div>
                </div>
              ) : committees.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4">
                  <Users className="w-16 h-16 text-slate-300" />
                  <h3 className="text-2xl font-bold text-slate-600">
                    No Committee Video Rooms Provisioned Yet
                  </h3>
                  <p className="text-slate-500 max-w-lg">
                    Open <strong>Manage Committees</strong> in the EWC Toolbox and click{' '}
                    <strong>Provision Missing Boardroom Rooms</strong>, then tap Refresh below.
                  </p>
                  <button
                    onClick={loadBootstrap}
                    className="px-6 py-3 bg-ewc-blue text-white font-bold rounded-xl flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" /> Refresh Rooms
                  </button>
                </div>
              ) : (
                <div className="flex-1 w-full overflow-y-auto pr-2">
                  <div className="grid grid-cols-2 gap-7 pt-2 pb-16 w-full">
                    {committees.map((com) => (
                      <button
                        key={com.id}
                        disabled={isConnecting}
                        onClick={() => handleSelectCommittee(com)}
                        className={`flex items-center justify-between p-8 rounded-3xl border-4 border-slate-100 bg-white transition-all duration-300 group ${
                          isConnecting
                            ? 'opacity-50 cursor-not-allowed'
                            : 'hover:border-ewc-light-blue hover:shadow-xl cursor-pointer active:scale-[0.99]'
                        }`}
                      >
                        <div className="flex items-center gap-6">
                          <div className="p-4 bg-ewc-mint/20 rounded-2xl group-hover:bg-ewc-mint transition-colors">
                            <Users className="w-10 h-10 text-ewc-blue" />
                          </div>
                          <span className="text-3xl font-medium text-slate-800 text-left leading-tight">
                            {isConnecting && connectingTarget === com.id ? 'Connecting...' : com.name}
                          </span>
                        </div>
                        {com.requiresPin && (
                          <Lock className="w-8 h-8 text-slate-300 group-hover:text-ewc-blue shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {isExternalFormOpen && (
                <div className="absolute inset-0 bg-black/40 backdrop-blur-sm z-[100] flex justify-end animate-in fade-in duration-200">
                  <div className="absolute inset-0" onClick={() => setIsExternalFormOpen(false)} />
                  <div className="w-[540px] h-full bg-slate-50 border-l border-slate-200 shadow-2xl p-8 flex flex-col justify-between relative z-10 overflow-y-auto">
                    <div>
                      <div className="flex justify-between items-center mb-6 pb-5 border-b border-slate-200">
                        <div className="flex items-center gap-3">
                          <Users className="w-8 h-8 text-ewc-blue" />
                          <h3 className="text-2xl font-bold text-slate-800 tracking-wide">
                            External Teams Meeting
                          </h3>
                        </div>
                        <button
                          onClick={() => setIsExternalFormOpen(false)}
                          className="w-12 h-12 bg-slate-200 hover:bg-slate-300 text-slate-600 rounded-full flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <X className="w-6 h-6" />
                        </button>
                      </div>

                      <div className="space-y-5">
                        <div>
                          <div className="flex justify-between items-center mb-2">
                            <label className="text-sm font-bold text-slate-500 uppercase tracking-wider">
                              Meeting ID
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowTouchNumpad((v) => !v)}
                              className="text-xs font-bold text-ewc-blue hover:underline cursor-pointer"
                            >
                              {showTouchNumpad ? 'Hide Keypad' : 'Show Touch Keypad'}
                            </button>
                          </div>
                          <input
                            type="text"
                            className="w-full p-5 border-2 border-slate-200 rounded-2xl text-3xl font-mono text-slate-700 focus:border-ewc-blue focus:outline-none transition-colors shadow-sm bg-white"
                            placeholder="255 123 456 789"
                            value={externalMeetingId}
                            onChange={(e) => setExternalMeetingId(formatMeetingIdDisplay(e.target.value))}
                            disabled={isConnecting}
                          />
                        </div>

                        {showTouchNumpad && (
                          <div className="grid grid-cols-3 gap-2.5 bg-white p-3 rounded-2xl border border-slate-200">
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 'Clear', 0, 'Back'].map((key) => (
                              <button
                                key={key}
                                type="button"
                                onClick={() => {
                                  const rawDigits = externalMeetingId.replace(/\D/g, '');
                                  if (key === 'Clear') setExternalMeetingId('');
                                  else if (key === 'Back')
                                    setExternalMeetingId(formatMeetingIdDisplay(rawDigits.slice(0, -1)));
                                  else if (rawDigits.length < 12)
                                    setExternalMeetingId(formatMeetingIdDisplay(rawDigits + String(key)));
                                }}
                                className="py-3.5 text-xl font-bold bg-slate-100 hover:bg-slate-200 rounded-xl active:scale-95 transition flex items-center justify-center cursor-pointer"
                              >
                                {key === 'Back' ? <Delete className="w-5 h-5" /> : key}
                              </button>
                            ))}
                          </div>
                        )}

                        <div>
                          <label className="block text-sm font-bold text-slate-500 uppercase tracking-wider mb-2">
                            Passcode
                          </label>
                          <input
                            type="text"
                            className="w-full p-5 border-2 border-slate-200 rounded-2xl text-2xl font-mono text-slate-700 focus:border-ewc-blue focus:outline-none transition-colors shadow-sm bg-white"
                            placeholder="aBcdE1"
                            value={externalPasscode}
                            onChange={(e) => setExternalPasscode(e.target.value)}
                            disabled={isConnecting}
                          />
                        </div>
                      </div>
                    </div>

                    <button
                      className={`w-full h-20 mt-6 rounded-2xl text-white font-black text-2xl tracking-wide transition-all shrink-0 ${
                        isConnecting || !externalMeetingId.replace(/\s/g, '')
                          ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                          : 'bg-ewc-blue hover:bg-ewc-dark cursor-pointer shadow-lg active:scale-95'
                      }`}
                      disabled={isConnecting || !externalMeetingId.replace(/\s/g, '')}
                      onClick={handleJoinExternal}
                    >
                      {isConnecting && connectingTarget === 'external' ? 'Connecting...' : 'Join Meeting'}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {viewState === 'pin' && (
            <motion.div
              key="pin"
              {...pageTransition}
              className="absolute inset-0 p-16 flex flex-col items-center justify-center"
            >
              <button
                onClick={() => {
                  setViewState('grid');
                  setPinEntry('');
                  setPinError('');
                }}
                className="absolute top-12 right-12 p-4 text-slate-400 hover:bg-slate-100 rounded-full cursor-pointer"
              >
                <X className="w-10 h-10" />
              </button>
              <h2 className="text-4xl font-semibold text-slate-700 mb-3">{selectedCommittee?.name}</h2>
              <p className="text-2xl text-slate-500 mb-8">Enter 4-digit PIN</p>
              <div className="flex gap-6 mb-6">
                {[...Array(4)].map((_, i) => (
                  <div
                    key={i}
                    className={`w-8 h-8 rounded-full transition-colors ${
                      pinError ? 'bg-rose-500' : pinEntry.length > i ? 'bg-ewc-blue' : 'bg-slate-200'
                    }`}
                  />
                ))}
              </div>
              <div className="h-8 mb-6 flex items-center justify-center">
                {verifyingPin ? (
                  <p className="text-ewc-blue font-bold text-lg">Verifying PIN...</p>
                ) : (
                  pinError && (
                    <p className="text-rose-600 font-bold text-lg flex items-center gap-2">
                      <AlertTriangle className="w-5 h-5" /> {pinError}
                    </p>
                  )
                )}
              </div>
              <div className="grid grid-cols-3 gap-6 max-w-lg w-full">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 'Back', 0, 'Enter'].map((key, i) => (
                  <button
                    key={i}
                    disabled={verifyingPin}
                    onClick={() => {
                      setPinError('');
                      if (key === 'Back') setPinEntry(pinEntry.slice(0, -1));
                      else if (key === 'Enter') handleVerifyCommitteePin();
                      else if (pinEntry.length < 4) setPinEntry((prev) => prev + key);
                    }}
                    className={`py-8 text-3xl font-medium rounded-2xl active:scale-95 transition-all select-none cursor-pointer flex items-center justify-center disabled:opacity-50 ${
                      key === 'Enter'
                        ? 'bg-ewc-blue text-white hover:bg-ewc-dark'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                    }`}
                  >
                    {key === 'Back' ? <Delete className="w-8 h-8" /> : key === 'Enter' ? <Check className="w-8 h-8" /> : key}
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          {viewState === 'active' && (
            <motion.div key="active" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0">
              <TeamsLobby
                meetingUrl={selectedCommittee?.meetUrl}
                committeeName={selectedCommittee?.name}
                meetingId={selectedCommittee?.meetingId}
                passcode={selectedCommittee?.passcode}
                isExternal={Boolean(selectedCommittee?.isExternal)}
                screenRole="touch"
                kioskConfig={kioskConfig}
                onVolumeChange={handleVolumeChange}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}