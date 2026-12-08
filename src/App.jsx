import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Lock,
  X,
  PhoneOff,
  Users,
  Sliders,
  RefreshCw,
  AlertTriangle,
  Wifi,
  Calendar,
  Settings,
} from 'lucide-react';
import ewcLogo from './assets/ewc-logo.png';
import TeamsLobby from './TeamsLobby';
import { cleanIpcErrorMessage, pickBestHardwareDevice } from './utils/hardwareDevices';
import TvStandbyScreen from './components/tv/TvStandbyScreen';
import AdminCenterDrawer from './components/touch/AdminCenterDrawer';
import ExternalMeetingDrawer from './components/touch/ExternalMeetingDrawer';
import PinKeypadScreen from './components/touch/PinKeypadScreen';
import TouchKeyboard from './components/touch/TouchKeyboard';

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

  // --- CONNECTION STATE LOCKS & EXTERNAL FORM ---
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectingTarget, setConnectingTarget] = useState(null);
  const [isExternalFormOpen, setIsExternalFormOpen] = useState(false);

  // --- ADMIN SETTINGS PANEL STATES ---
  const [isAdminPinPromptOpen, setIsAdminPinPromptOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [diagnostics, setDiagnostics] = useState(null);
  const [isScanningDevices, setIsScanningDevices] = useState(false);
  const [activeRecState, setActiveRecState] = useState('idle');
  const [isEndCallConfirmOpen, setIsEndCallConfirmOpen] = useState(false);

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
      lastBackendSigRef.current = `${cfg.apiBaseUrl}|${cfg.hasKioskApiKey}`;
    });

    const unsubCfg = window.api?.onConfigUpdated?.((cfg) => {
      setKioskConfig(cfg);
      // Immediately re-bootstrap BOTH Touchscreen and Wall TV when API URL or Key changes
      const sig = `${cfg.apiBaseUrl}|${cfg.hasKioskApiKey}`;
      if (cfg.hasKioskApiKey && sig !== lastBackendSigRef.current) {
        lastBackendSigRef.current = sig;
        loadBootstrap();
      }
    });
    return () => unsubCfg?.();
  }, [loadBootstrap]);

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
      let devices = await navigator.mediaDevices.enumerateDevices();
      if (devices.length > 0 && devices.every((d) => !d.label)) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          try {
            const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioStream.getTracks().forEach((t) => t.stop());
          } catch {}
        }
        devices = await navigator.mediaDevices.enumerateDevices();
      }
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
      setIsEndCallConfirmOpen(false);
      setActiveRecState('idle');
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

  const launchMeeting = (committeeOrExternal) => {
    setIsConnecting(true);
    setTimeout(() => {
      setViewState('active');
      setPinEntry('');
      setPinError('');
      setIsConnecting(false);
      setConnectingTarget(null);
      setIsExternalFormOpen(false);
      window.api?.startMeeting?.({
        url: committeeOrExternal.meetUrl || '',
        name: committeeOrExternal.name || 'External Meeting',
        meetingId: committeeOrExternal.meetingId || '',
        passcode: committeeOrExternal.passcode || '',
        committee: committeeOrExternal,
      });
    }, 300);
  };

  const handleSelectCommittee = async (committee, meetingContext = null) => {
    if (isConnecting) return;
    setSessionNotice('');
    setPinEntry('');
    setPinError('');

    const withContext = (obj) =>
      meetingContext
        ? {
            ...obj,
            initialMeetingId: meetingContext.initialMeetingId || '',
            initialMeetingTitle: meetingContext.initialMeetingTitle || '',
          }
        : obj;

    if (committee.requiresPin) {
      setSelectedCommittee(withContext(committee));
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
        setSelectedCommittee(withContext(check.committee || { ...committee, requiresPin: true }));
        setIsConnecting(false);
        setConnectingTarget(null);
        setViewState('pin');
        return;
      }
      const freshCommittee = withContext(check?.committee || committee);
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
        const verifiedWithContext = {
          ...res.committee,
          initialMeetingId: selectedCommittee.initialMeetingId || '',
          initialMeetingTitle: selectedCommittee.initialMeetingTitle || '',
        };
        setSelectedCommittee(verifiedWithContext);
        setConnectingTarget(res.committee.id);
        launchMeeting(verifiedWithContext);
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

  const handleJoinExternal = ({ meetingId, passcode }) => {
    if (!meetingId) return;
    setSessionNotice('');
    setConnectingTarget('external');
    launchMeeting({
      name: 'External Teams Meeting',
      meetingId,
      passcode,
      requiresPin: false,
      isExternal: true,
    });
  };

  const performEndMeeting = () => {
    setIsEndCallConfirmOpen(false);
    setActiveRecState('idle');
    window.api?.endMeeting?.();
    setViewState('grid');
    setSelectedCommittee(null);
    loadBootstrap();
  };

  const handleEndCallClick = () => {
    if (['recording', 'paused', 'ready', 'generating'].includes(activeRecState)) {
      setIsEndCallConfirmOpen(true);
    } else {
      performEndMeeting();
    }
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
    return (
      <div className="w-screen h-screen bg-ewc-dark text-white overflow-hidden flex flex-col relative select-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-ewc-blue/10 rounded-full blur-[140px] pointer-events-none" />
        <AnimatePresence mode="wait">
          {viewState !== 'active' ? (
            <TvStandbyScreen todaysMeetings={todaysMeetings} signage={signage} />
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
      <AdminCenterDrawer
        isPinPromptOpen={isAdminPinPromptOpen}
        onClosePinPrompt={() => setIsAdminPinPromptOpen(false)}
        onPinSuccess={() => {
          setIsAdminPinPromptOpen(false);
          setIsAdminOpen(true);
        }}
        isOpen={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
        kioskConfig={kioskConfig}
        diagnostics={diagnostics}
        isScanningDevices={isScanningDevices}
        onRescanDevices={() => {
          setIsScanningDevices(true);
          window.api?.requestDiagnostics?.();
        }}
        onSaveHardwarePref={handleSaveHardwarePref}
        onVolumeChange={handleVolumeChange}
        onZoomChange={handleZoomChange}
        onConfigSaved={(updated) => setKioskConfig(updated)}
        onReconnect={loadBootstrap}
      />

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
            onClick={handleEndCallClick}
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
                        onClick={() =>
                          matchedRoom &&
                          handleSelectCommittee(matchedRoom, {
                            initialMeetingId: m.id,
                            initialMeetingTitle: m.title,
                          })
                        }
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
                      onClick={() => setIsAdminPinPromptOpen(true)}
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

              <ExternalMeetingDrawer
                isOpen={isExternalFormOpen}
                onClose={() => setIsExternalFormOpen(false)}
                isConnecting={isConnecting}
                connectingTarget={connectingTarget}
                onJoinExternal={handleJoinExternal}
              />
            </motion.div>
          )}

          {viewState === 'pin' && (
            <PinKeypadScreen
              committeeName={selectedCommittee?.name}
              pinEntry={pinEntry}
              pinError={pinError}
              verifyingPin={verifyingPin}
              onPinChange={setPinEntry}
              onClearError={() => setPinError('')}
              onVerify={handleVerifyCommitteePin}
              onCancel={() => {
                setViewState('grid');
                setPinEntry('');
                setPinError('');
              }}
            />
          )}

          {viewState === 'active' && (
            <motion.div key="active" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0">
              <TeamsLobby
                meetingUrl={selectedCommittee?.meetUrl}
                committeeName={selectedCommittee?.name}
                meetingId={selectedCommittee?.meetingId}
                passcode={selectedCommittee?.passcode}
                initialMeetingId={selectedCommittee?.initialMeetingId || ''}
                initialMeetingTitle={selectedCommittee?.initialMeetingTitle || ''}
                isExternal={Boolean(selectedCommittee?.isExternal)}
                screenRole="touch"
                kioskConfig={kioskConfig}
                onVolumeChange={handleVolumeChange}
                onRecordingStateChange={setActiveRecState}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {isEndCallConfirmOpen && (
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-[250] flex items-center justify-center p-6">
          <div className="bg-white border border-slate-200 rounded-3xl p-8 w-full max-w-lg shadow-2xl space-y-5">
            <div className="flex items-center gap-4">
              <div className="p-3.5 bg-amber-100 text-amber-700 rounded-2xl shrink-0">
                <AlertTriangle className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900">Unsaved Meeting Recording</h3>
                <p className="text-sm text-slate-600 mt-1">
                  {activeRecState === 'generating'
                    ? 'AI Draft Minutes are currently uploading and generating.'
                    : 'You have an active or unsaved meeting recording.'}{' '}
                  Ending the call now will discard it.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsEndCallConfirmOpen(false)}
                className="flex-1 h-14 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-base cursor-pointer"
              >
                Stay in Call
              </button>
              <button
                type="button"
                onClick={performEndMeeting}
                className="flex-1 h-14 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-black text-base shadow-md cursor-pointer"
              >
                End Call &amp; Discard
              </button>
            </div>
          </div>
        </div>
      )}

      <TouchKeyboard />
    </div>
  );
}
