import React, { useEffect, useState, useRef, useCallback } from 'react';
import { CallClient, LocalVideoStream, VideoStreamRenderer, Features } from '@azure/communication-calling';
import { AzureCommunicationTokenCredential } from '@azure/communication-common';
import {
  Users,
  ShieldAlert,
  CheckCircle2,
  UserMinus,
  MicOff,
  Radio,
  Mic,
  Video,
  VideoOff,
  Lock,
  EyeOff,
  ToggleLeft,
  ToggleRight,
  Sliders,
  X,
  Hand,
  Pin,
  PinOff,
  Monitor,
  UserCheck,
  AlertTriangle,
  RefreshCw,
  Volume2,
  Activity,
  MessageSquare,
  Check,
} from 'lucide-react';

const ALONE_TIMEOUT_MS = 30 * 60 * 1000;

// Hardware-agnostic auto-detection keywords (works with Poly, Logitech, Jabra, Yealink, Owl, home setups)
const CONFERENCE_KEYWORDS = [
  'poly',
  'logitech',
  'rally',
  'meetup',
  'yealink',
  'jabra',
  'panacast',
  'owl',
  'neat',
  'cisco',
  'brio',
  'speakerphone',
  'conference',
];

const AVOID_AUDIO_KEYWORDS = [
  'hdmi',
  'nvidia',
  'amd high definition',
  'intel(r) display',
  'display audio',
  'tv',
  'monitor',
];

export function pickBestHardwareDevice(devices, preferredLabel, kind = 'audio') {
  if (!Array.isArray(devices) || devices.length === 0) return null;
  const labelOf = (d) => String(d?.name || d?.label || '').trim();

  // 1. Exact saved preference from System Admin Center
  if (preferredLabel) {
    const exact = devices.find(
      (d) => labelOf(d).toLowerCase() === preferredLabel.toLowerCase()
    );
    if (exact) return exact;
  }

  // 2. Auto-detect known conference hardware
  const confMatch = devices.find((d) => {
    const lower = labelOf(d).toLowerCase();
    return CONFERENCE_KEYWORDS.some((kw) => lower.includes(kw));
  });
  if (confMatch) return confMatch;

  // 3. For audio, avoid TV/HDMI monitor outputs if a non-HDMI device exists
  if (kind === 'audio') {
    const nonHdmi = devices.find((d) => {
      const lower = labelOf(d).toLowerCase();
      return lower && !AVOID_AUDIO_KEYWORDS.some((kw) => lower.includes(kw));
    });
    if (nonHdmi) return nonHdmi;
  }

  return devices[0];
}

const getEmoji = (typeString) => {
  if (!typeString) return '👍';
  const normalized = typeString.toString().toLowerCase();
  if (normalized.includes('heart')) return '❤️';
  if (normalized.includes('laugh')) return '😂';
  if (normalized.includes('applause') || normalized.includes('clap')) return '👏';
  if (normalized.includes('surprised') || normalized.includes('wow')) return '😮';
  return '👍';
};

const getInitials = (name) => {
  if (!name) return 'EM';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
};

const getRawId = (identifier) => {
  if (!identifier) return 'unknown';
  if (identifier.microsoftTeamsUser) return identifier.microsoftTeamsUser.userId || 'user';
  if (identifier.communicationUser)
    return identifier.communicationUser.communicationUserId || 'user';
  if (identifier.phoneNumber) return identifier.phoneNumber.phoneNumber || 'phone';
  return identifier.id || 'unknown';
};

// --- REMOTE PARTICIPANT STREAM TRACKER (Camera OR ScreenSharing) ---
const ParticipantStreamView = ({ participant, streamType = 'Video', displayName }) => {
  const containerRef = useRef(null);
  const [hasActiveVideo, setHasActiveVideo] = useState(false);

  useEffect(() => {
    let isMounted = true;
    let renderer = null;
    let view = null;

    const renderStream = async () => {
      if (!participant || !containerRef.current) return;

      const streams = participant.videoStreams || [];
      const targetStream = streams.find(
        (s) => s.mediaStreamType === streamType && s.isAvailable
      );

      if (renderer && renderer.stream === targetStream) {
        setHasActiveVideo(Boolean(targetStream));
        return;
      }

      if (view) {
        view.dispose();
        view = null;
      }
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
      if (containerRef.current) containerRef.current.innerHTML = '';

      if (targetStream) {
        try {
          renderer = new VideoStreamRenderer(targetStream);
          const newView = await renderer.createView({
            scalingMode: streamType === 'ScreenSharing' ? 'Fit' : 'Crop',
          });

          if (!isMounted) {
            newView.dispose();
            renderer.dispose();
            return;
          }

          view = newView;
          if (containerRef.current) {
            containerRef.current.appendChild(view.target);
          }
          setHasActiveVideo(true);
        } catch (err) {
          console.warn('Stream rendering aborted during transition:', err);
          if (isMounted) setHasActiveVideo(false);
        }
      } else {
        if (isMounted) setHasActiveVideo(false);
      }
    };

    const handleStreamChange = () => {
      if (isMounted) renderStream();
    };

    const onStreamsUpdated = (e) => {
      e.added?.forEach((s) => s?.on('isAvailableChanged', handleStreamChange));
      e.removed?.forEach((s) => s?.off('isAvailableChanged', handleStreamChange));
      if (isMounted) renderStream();
    };

    participant?.videoStreams?.forEach((s) =>
      s?.on('isAvailableChanged', handleStreamChange)
    );
    participant?.on('videoStreamsUpdated', onStreamsUpdated);

    renderStream();

    return () => {
      isMounted = false;
      participant?.off('videoStreamsUpdated', onStreamsUpdated);
      participant?.videoStreams?.forEach((s) =>
        s?.off('isAvailableChanged', handleStreamChange)
      );
      if (view) view.dispose();
      if (renderer) renderer.dispose();
      if (containerRef.current) containerRef.current.innerHTML = '';
    };
  }, [participant, streamType]);

  return (
    <div className="w-full h-full relative bg-slate-950 flex items-center justify-center">
      <div
        ref={containerRef}
        className={`w-full h-full flex items-center justify-center [&>div]:w-full [&>div]:h-full ${
          hasActiveVideo ? 'opacity-100' : 'opacity-0'
        }`}
      />
      {!hasActiveVideo && streamType === 'Video' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-300">
          <div className="w-24 h-24 rounded-full bg-ewc-blue/30 border-2 border-ewc-mint/40 flex items-center justify-center text-3xl font-black text-ewc-mint shadow-xl">
            {getInitials(displayName)}
          </div>
        </div>
      )}
    </div>
  );
};

// --- MASTER COMPONENT ---
const TeamsLobby = ({
  meetingUrl,
  committeeName,
  meetingId,
  passcode,
  isExternal = false,
  screenRole,
  kioskConfig = {},
  onVolumeChange,
}) => {
  const [status, setStatus] = useState('Initializing bridge...');
  const [callError, setCallError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  const [lobbyUsers, setLobbyUsers] = useState([]);
  const [activeUsers, setActiveUsers] = useState([]);
  const [isRecording, setIsRecording] = useState(false);
  const [isLocalMicMuted, setIsLocalMicMuted] = useState(false);
  const [isLocalVideoOn, setIsLocalVideoOn] = useState(true);
  const [isPipVisible, setIsPipVisible] = useState(true);
  const [isCaptionsOn, setIsCaptionsOn] = useState(false);
  const [captionLines, setCaptionLines] = useState([]);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [confirmKickKey, setConfirmKickKey] = useState(null);
  const [pinnedUserId, setPinnedUserId] = useState(null);
  const [chatNotifyState, setChatNotifyState] = useState('idle'); // 'idle' | 'sending' | 'sent'

  const [raisedHandsMap, setRaisedHandsMap] = useState({});
  const [speakingMap, setSpeakingMap] = useState({});
  const [activeReactions, setActiveReactions] = useState([]);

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
  const aloneSinceRef = useRef(null);

  const callRef = useRef(null);
  const callClientRef = useRef(null);
  const localVideoRef = useRef(null);
  const localRendererRef = useRef(null);
  const localViewRef = useRef(null);
  const pinnedUserIdRef = useRef(null);
  const isCaptionsOnRef = useRef(false);
  const micLevelRef = useRef(0);
  const activeAudioInfoRef = useRef(activeAudioInfo);
  const kioskConfigRef = useRef(kioskConfig);

  useEffect(() => {
    pinnedUserIdRef.current = pinnedUserId;
  }, [pinnedUserId]);

  useEffect(() => {
    isCaptionsOnRef.current = isCaptionsOn;
  }, [isCaptionsOn]);

  useEffect(() => {
    activeAudioInfoRef.current = activeAudioInfo;
  }, [activeAudioInfo]);

  useEffect(() => {
    kioskConfigRef.current = kioskConfig;
    if (typeof kioskConfig.volume === 'number') {
      setRoomVolume(kioskConfig.volume);
    }
  }, [kioskConfig]);

  const isPrivacyActive = isLocalMicMuted && !isLocalVideoOn;
  const hasActiveOverrides = isLocalMicMuted || !isLocalVideoOn || isPrivacyActive;

  // --- TV: LISTEN FOR PIP TOGGLE (WITH CLEANUP) ---
  useEffect(() => {
    if (screenRole !== 'tv' || !window.api?.onPipToggled) return;
    const unsub = window.api.onPipToggled((isVisible) => setIsPipVisible(isVisible));
    return () => unsub?.();
  }, [screenRole]);

  // --- TOUCHSCREEN: RECEIVE LIVE ROSTER & TELEMETRY FROM TV (WITH CLEANUP) ---
  useEffect(() => {
    if (screenRole !== 'touch' || !window.api?.onRosterReceived) return;

    const unsub = window.api.onRosterReceived((data) => {
      setStatus(data.status || 'Connecting...');
      setCallError(data.callError || '');
      setLobbyUsers(data.lobbyUsers || []);
      setActiveUsers(data.activeUsers || []);
      setIsRecording(Boolean(data.isRecording));
      setIsLocalMicMuted(Boolean(data.isLocalMicMuted));
      setIsLocalVideoOn(data.isLocalVideoOn !== false);
      setRaisedHandsMap(data.raisedHandsMap || {});
      setSpeakingMap(data.speakingMap || {});
      setPinnedUserId(data.pinnedUserId || null);
      setIsCaptionsOn(Boolean(data.isCaptionsOn));
      if (typeof data.micLevel === 'number') setMicLevel(data.micLevel);
      if (data.activeAudioInfo) setActiveAudioInfo(data.activeAudioInfo);
      if (data.availableDevices) setAvailableDevices(data.availableDevices);
      if (typeof data.showIdleWarning === 'boolean') {
        setShowIdleWarning(data.showIdleWarning);
      }

      if (data.newReaction) {
        setActiveReactions((prev) => [...prev, data.newReaction]);
        setTimeout(() => {
          setActiveReactions((prev) => prev.filter((r) => r.id !== data.newReaction.id));
        }, 4000);
      }
    });

    return () => unsub?.();
  }, [screenRole]);

  // --- TV: MASTER ACS CALL ENGINE ---
  useEffect(() => {
    if (screenRole !== 'tv') return;

    let isMounted = true;
    let callAgent = null;
    let rosterInterval = null;
    let mediaStatsCollector = null;
    let raiseHandFeature = null;
    let reactionFeature = null;
    let recordingFeature = null;
    let captionsFeature = null;
    let unsubCallActions = null;
    let intentionalHangup = false;

    const availableDevicesRef = { current: { mics: [], speakers: [], cameras: [] } };

    const attachLocalPreview = async (localVideoStream) => {
      if (!localVideoRef.current || !isMounted) return;
      try {
        if (localViewRef.current) {
          localViewRef.current.dispose();
          localViewRef.current = null;
        }
        if (localRendererRef.current) {
          localRendererRef.current.dispose();
          localRendererRef.current = null;
        }
        localRendererRef.current = new VideoStreamRenderer(localVideoStream);
        localViewRef.current = await localRendererRef.current.createView({
          scalingMode: 'Crop',
        });
        if (!isMounted) {
          localViewRef.current.dispose();
          localRendererRef.current.dispose();
          return;
        }
        localVideoRef.current.innerHTML = '';
        localVideoRef.current.appendChild(localViewRef.current.target);
      } catch (err) {
        console.warn('Local preview attach error:', err);
      }
    };

    const setLocalPlaceholder = (text, toneClass = 'text-slate-500') => {
      if (localViewRef.current) {
        localViewRef.current.dispose();
        localViewRef.current = null;
      }
      if (localRendererRef.current) {
        localRendererRef.current.dispose();
        localRendererRef.current = null;
      }
      if (localVideoRef.current) {
        localVideoRef.current.innerHTML = `<div class="w-full h-full flex flex-col items-center justify-center bg-slate-900 border border-white/5 ${toneClass} font-black text-xs uppercase tracking-widest">${text}</div>`;
      }
    };

    const broadcastState = (newReactionObj = null, errorOverride = '') => {
      if (!isMounted) return;
      const call = callRef.current;

      if (!call) {
        window.api?.broadcastRoster?.({
          status: errorOverride ? 'Connection Failed' : 'Initializing bridge...',
          callError: errorOverride,
          lobbyUsers: [],
          activeUsers: [],
          isRecording: false,
          isLocalMicMuted: false,
          isLocalVideoOn: true,
          raisedHandsMap: {},
          speakingMap: {},
          pinnedUserId: null,
          isCaptionsOn: false,
          micLevel: 0,
          activeAudioInfo: activeAudioInfoRef.current,
          showIdleWarning: false,
        });
        return;
      }

      const participants = call.remoteParticipants || [];
      const localStreams = call.localVideoStreams || [];

      const currentRaisedHands = {};
      if (raiseHandFeature) {
        try {
          const list = raiseHandFeature.getRaisedHands() || [];
          list.forEach((hand) => {
            if (hand?.identifier) {
              currentRaisedHands[getRawId(hand.identifier)] = true;
            }
          });
        } catch (err) {
          console.warn('RaiseHand read warning:', err);
        }
      }

      const currentSpeaking = {};
      participants.forEach((p) => {
        if (p?.isSpeaking) {
          currentSpeaking[getRawId(p.identifier)] = true;
        }
      });

      const lobbyMapped = participants
        .filter((p) => p && p.state === 'InLobby')
        .map((p, idx) => ({
          uiKey: `lobby-${getRawId(p.identifier)}-${idx}`,
          rawId: getRawId(p.identifier),
          displayName: p.displayName || 'Guest Member',
          state: p.state,
        }));

      const activeParticipants = participants.filter(
        (p) => p && ['Connected', 'Connecting', 'Hold'].includes(p.state)
      );

      const activeMapped = activeParticipants.map((p, idx) => ({
        uiKey: `active-${getRawId(p.identifier)}-${idx}`,
        rawId: getRawId(p.identifier),
        displayName: p.displayName || 'External Member',
        state: p.state,
        isMuted: Boolean(p.isMuted),
        isSpeaking: Boolean(p.isSpeaking),
        isSharingScreen: Boolean(
          p.videoStreams?.some(
            (s) => s.mediaStreamType === 'ScreenSharing' && s.isAvailable
          )
        ),
      }));

      let idleWarn = false;
      if (call.state === 'Connected' && activeParticipants.length === 0) {
        if (!aloneSinceRef.current) aloneSinceRef.current = Date.now();
        if (Date.now() - aloneSinceRef.current >= ALONE_TIMEOUT_MS) {
          idleWarn = true;
        }
      } else {
        aloneSinceRef.current = null;
      }

      const recordingActive = Boolean(recordingFeature?.isRecordingActive);
      const statusLabel =
        call.state === 'Connected'
          ? 'Active Meeting'
          : call.state === 'InLobby'
          ? 'Waiting in Teams Lobby...'
          : `System Status: ${call.state}`;

      setIsRecording(recordingActive);
      setLobbyUsers(lobbyMapped);
      setActiveUsers(activeParticipants);
      setRaisedHandsMap(currentRaisedHands);
      setSpeakingMap(currentSpeaking);
      setShowIdleWarning(idleWarn);

      window.api?.broadcastRoster?.({
        status: statusLabel,
        callError: errorOverride,
        lobbyUsers: lobbyMapped,
        activeUsers: activeMapped,
        isRecording: recordingActive,
        isLocalMicMuted: Boolean(call.isMuted),
        isLocalVideoOn: localStreams.length > 0,
        raisedHandsMap: currentRaisedHands,
        speakingMap: currentSpeaking,
        pinnedUserId: pinnedUserIdRef.current,
        isCaptionsOn: isCaptionsOnRef.current,
        micLevel: micLevelRef.current,
        activeAudioInfo: activeAudioInfoRef.current,
        availableDevices: availableDevicesRef.current,
        showIdleWarning: idleWarn,
        newReaction: newReactionObj,
      });
    };

    const trackParticipant = (participant) => {
      if (!participant) return;
      const onChange = () => broadcastState();
      participant._ewcOnChange = onChange;
      try {
        participant.on('videoStreamsUpdated', onChange);
        participant.on('stateChanged', onChange);
        participant.on('isMutedChanged', onChange);
        participant.on('isSpeakingChanged', onChange);
      } catch (err) {
        console.warn('Participant listener attach failed:', err);
      }
    };

    const untrackParticipant = (participant) => {
      if (!participant || !participant._ewcOnChange) return;
      const onChange = participant._ewcOnChange;
      try {
        participant.off('videoStreamsUpdated', onChange);
        participant.off('stateChanged', onChange);
        participant.off('isMutedChanged', onChange);
        participant.off('isSpeakingChanged', onChange);
      } catch (err) {
        console.warn('Participant listener detach failed:', err);
      }
    };

    const initCall = async () => {
      try {
        setCallError('');
        broadcastState(null, '');

        const { token } = await window.api.getTeamsToken();
        if (!isMounted) return;

        const callClient = new CallClient();
        callClientRef.current = callClient;
        const tokenCredential = new AzureCommunicationTokenCredential(token);
        callAgent = await callClient.createTeamsCallAgent(tokenCredential);
        if (!isMounted) return;

        let callLocator;
        if (meetingId && passcode) {
          callLocator = { meetingId: meetingId.replace(/\s/g, ''), passcode };
        } else if (meetingUrl) {
          callLocator = { meetingLink: meetingUrl };
        } else {
          const msg = 'No valid Teams meeting link or Meeting ID/Passcode provided.';
          setCallError(msg);
          broadcastState(null, msg);
          return;
        }

        // --- HARDWARE-AGNOSTIC SELECTION (Saved Admin Pref -> Conference Auto-Detect -> Safe Fallback) ---
        const deviceManager = await callClient.getDeviceManager();
        await deviceManager.askDevicePermission({ audio: true, video: true });

        const [mics, speakers, cameras] = await Promise.all([
          deviceManager.getMicrophones(),
          deviceManager.getSpeakers(),
          deviceManager.getCameras(),
        ]);

        availableDevicesRef.current = {
          mics: mics.map((m) => ({ id: m.id, name: m.name })),
          speakers: speakers.map((s) => ({ id: s.id, name: s.name })),
          cameras: cameras.map((c) => ({ id: c.id, name: c.name })),
        };
        setAvailableDevices(availableDevicesRef.current);

        const cfg = kioskConfigRef.current || {};
        const selectedMic = pickBestHardwareDevice(mics, cfg.preferredMicLabel, 'audio');
        const selectedSpeaker = pickBestHardwareDevice(
          speakers,
          cfg.preferredSpeakerLabel,
          'audio'
        );
        const selectedCamera = pickBestHardwareDevice(
          cameras,
          cfg.preferredCameraLabel,
          'video'
        );

        if (selectedMic) await deviceManager.selectMicrophone(selectedMic);
        if (selectedSpeaker) await deviceManager.selectSpeaker(selectedSpeaker);

        const audioSummary = {
          micLabel: selectedMic?.name || 'System Default Mic',
          speakerLabel: selectedSpeaker?.name || 'System Default Speaker',
        };
        activeAudioInfoRef.current = audioSummary;
        setActiveAudioInfo(audioSummary);

        const initialLocalVideoStream = selectedCamera
          ? new LocalVideoStream(selectedCamera)
          : null;

        const call = callAgent.join(callLocator, {
          audioOptions: { muted: false },
          ...(initialLocalVideoStream
            ? { videoOptions: { localVideoStreams: [initialLocalVideoStream] } }
            : {}),
        });
        callRef.current = call;

        if (initialLocalVideoStream) {
          attachLocalPreview(initialLocalVideoStream);
        }

        // --- RECORDING FEATURE ---
        try {
          recordingFeature = call.feature(Features.Recording);
          recordingFeature.on('isRecordingActiveChanged', () => broadcastState());
        } catch (err) {
          console.warn('Recording feature unavailable:', err);
        }

        // --- RAISE HAND FEATURE ---
        try {
          raiseHandFeature = call.feature(Features.RaiseHand);
          raiseHandFeature.on('raisedHandEvent', () => broadcastState());
          raiseHandFeature.on('loweredHandEvent', () => broadcastState());
        } catch (err) {
          console.warn('RaiseHand feature unavailable:', err);
        }

        // --- REACTIONS FEATURE ---
        try {
          reactionFeature = call.feature(Features.Reaction);
          reactionFeature.on('reaction', (event) => {
            if (!event) return;
            const type = event.reactionMessage?.reactionType || event.reactionType;
            const reactionNode = {
              id: `${Date.now()}-${Math.random()}`,
              type,
              positionOffset: `${Math.floor(Math.random() * 60) + 20}%`,
            };
            setActiveReactions((prev) => [...prev, reactionNode]);
            broadcastState(reactionNode);
            setTimeout(() => {
              setActiveReactions((prev) => prev.filter((r) => r.id !== reactionNode.id));
            }, 4000);
          });
        } catch (err) {
          console.warn('Reaction feature unavailable:', err);
        }

        // --- LIVE CAPTIONS FEATURE ---
        try {
          captionsFeature = call.feature(Features.Captions);
          const captionsHandler = captionsFeature?.captions;
          if (captionsHandler) {
            captionsHandler.on('CaptionsReceived', (captionData) => {
              if (!isMounted || !captionData?.captionText) return;
              const speakerName = captionData.speaker?.displayName || 'Speaker';
              const text = captionData.captionText;
              const isFinal = captionData.resultType === 'Final';
              setCaptionLines((prev) => {
                const copy = [...prev];
                const last = copy[copy.length - 1];
                if (last && !last.isFinal && last.speaker === speakerName) {
                  copy[copy.length - 1] = { speaker: speakerName, text, isFinal };
                } else {
                  copy.push({ speaker: speakerName, text, isFinal });
                }
                return copy.slice(-2);
              });
            });
          }
        } catch (err) {
          console.warn('Captions feature unavailable:', err);
        }

        // --- REAL-TIME TRANSMITTED MIC LEVEL VIA ACS MEDIA STATS ---
        try {
          const mediaStatsFeature = call.feature(Features.MediaStats);
          mediaStatsCollector = mediaStatsFeature.createCollector({
            aggregationInterval: 1,
            dataPointsPerAggregation: 1,
          });
          mediaStatsCollector.on('sampleReported', (sample) => {
            const sendAudio = sample?.audio?.send?.[0];
            if (sendAudio && typeof sendAudio.audioInputLevel === 'number') {
              const normalized = Math.min(
                100,
                Math.round((sendAudio.audioInputLevel / 12000) * 100)
              );
              micLevelRef.current = callRef.current?.isMuted ? 0 : normalized;
              setMicLevel(micLevelRef.current);
            }
          });
        } catch (err) {
          console.warn('MediaStats mic level monitor unavailable:', err);
        }

        // --- REMOTE ACTIONS FROM TOUCHSCREEN ---
        if (window.api?.onCallActionTriggered) {
          unsubCallActions = window.api.onCallActionTriggered(async ({ action, data }) => {
            const currentCall = callRef.current;
            if (!currentCall) return;

            try {
              const remotes = currentCall.remoteParticipants || [];
              const target = remotes.find((p) => getRawId(p.identifier) === data);

              if (action === 'admit' && target && currentCall.lobby) {
                await currentCall.lobby.admit(target.identifier);
              } else if (action === 'admit-all' && currentCall.lobby) {
                await currentCall.lobby.admitAll();
              } else if (action === 'kick' && target) {
                await currentCall.removeParticipant(target.identifier);
              } else if (action === 'mute' && target) {
                await target.mute();
              } else if (action === 'mute-all') {
                await currentCall.muteAllRemoteParticipants();
              } else if (action === 'toggle-mic') {
                if (currentCall.isMuted) await currentCall.unmute();
                else await currentCall.mute();
              } else if (action === 'pin-participant') {
                const nextPin = pinnedUserIdRef.current === data ? null : data;
                pinnedUserIdRef.current = nextPin;
                setPinnedUserId(nextPin);
              } else if (action === 'reset-idle') {
                aloneSinceRef.current = Date.now();
                setShowIdleWarning(false);
              } else if (action === 'retry-call') {
                setRetryNonce((n) => n + 1);
                return;
              } else if (action === 'toggle-captions') {
                const handler = captionsFeature?.captions;
                if (handler) {
                  if (isCaptionsOnRef.current) {
                    await handler.stopCaptions();
                    isCaptionsOnRef.current = false;
                    setIsCaptionsOn(false);
                    setCaptionLines([]);
                  } else {
                    await handler.startCaptions({ spokenLanguage: 'en-ca' });
                    isCaptionsOnRef.current = true;
                    setIsCaptionsOn(true);
                  }
                }
              } else if (action === 'select-mic' && data) {
                const dm = await callClient.getDeviceManager();
                const allMics = await dm.getMicrophones();
                const chosen = allMics.find((m) => m.id === data);
                if (chosen) {
                  await dm.selectMicrophone(chosen);
                  activeAudioInfoRef.current = {
                    ...activeAudioInfoRef.current,
                    micLabel: chosen.name,
                  };
                  setActiveAudioInfo(activeAudioInfoRef.current);
                  window.api?.saveKioskConfig?.({ preferredMicLabel: chosen.name });
                }
              } else if (action === 'select-speaker' && data) {
                const dm = await callClient.getDeviceManager();
                const allSpeakers = await dm.getSpeakers();
                const chosen = allSpeakers.find((s) => s.id === data);
                if (chosen) {
                  await dm.selectSpeaker(chosen);
                  activeAudioInfoRef.current = {
                    ...activeAudioInfoRef.current,
                    speakerLabel: chosen.name,
                  };
                  setActiveAudioInfo(activeAudioInfoRef.current);
                  window.api?.saveKioskConfig?.({ preferredSpeakerLabel: chosen.name });
                }
              } else if (action === 'toggle-camera') {
                const streams = currentCall.localVideoStreams || [];
                if (streams.length > 0) {
                  await currentCall.stopVideo(streams[0]);
                  setLocalPlaceholder('Camera Off', 'text-slate-500');
                } else {
                  const dm = await callClient.getDeviceManager();
                  const cams = await dm.getCameras();
                  const cam = pickBestHardwareDevice(
                    cams,
                    kioskConfigRef.current?.preferredCameraLabel,
                    'video'
                  );
                  if (cam) {
                    const stream = new LocalVideoStream(cam);
                    await currentCall.startVideo(stream);
                    await attachLocalPreview(stream);
                  }
                }
              } else if (action === 'toggle-privacy') {
                const isMuted = currentCall.isMuted;
                const streams = currentCall.localVideoStreams || [];
                const isVideoOn = streams.length > 0;

                if (!isMuted || isVideoOn) {
                  if (!isMuted) await currentCall.mute();
                  if (isVideoOn) {
                    await currentCall.stopVideo(streams[0]);
                    setLocalPlaceholder('Privacy Active', 'text-red-500');
                  }
                } else {
                  if (currentCall.isMuted) await currentCall.unmute();
                  const dm = await callClient.getDeviceManager();
                  const cams = await dm.getCameras();
                  const cam = pickBestHardwareDevice(
                    cams,
                    kioskConfigRef.current?.preferredCameraLabel,
                    'video'
                  );
                  if (cam) {
                    const stream = new LocalVideoStream(cam);
                    await currentCall.startVideo(stream);
                    await attachLocalPreview(stream);
                  }
                }
              }
            } catch (actionErr) {
              console.error(`Call action '${action}' failed:`, actionErr);
            }
            broadcastState();
          });
        }

        // --- CALL LIFECYCLE EVENTS ---
        call.on('stateChanged', () => {
          if (call.state === 'Connected') {
            call.remoteParticipants.forEach(trackParticipant);
            broadcastState();
            if (!rosterInterval) {
              rosterInterval = setInterval(() => broadcastState(), 1000);
            }
            const vol = Math.max(
              0,
              Math.min(1, Number(kioskConfigRef.current?.volume ?? 85) / 100)
            );
            setTimeout(() => {
              document.querySelectorAll('audio, video').forEach((el) => {
                if (!el.muted) el.volume = vol;
              });
            }, 800);
          } else if (call.state === 'Disconnected') {
            if (!intentionalHangup) {
              const code = call.callEndReason?.code;
              const subCode = call.callEndReason?.subCode;
              let reasonText = 'The Teams meeting has ended.';
              if (code === 403 || code === 404 || subCode === 580001) {
                reasonText =
                  'Could not join meeting — please check the Meeting ID and Passcode.';
              } else if (code && code !== 0) {
                reasonText = `Disconnected from Teams (Code ${code}).`;
              }
              window.api?.notifyCallEndedRemotely?.(reasonText);
            }
          }
          broadcastState();
        });

        call.on('isMutedChanged', () => broadcastState());

        call.on('remoteParticipantsUpdated', (e) => {
          e.added.forEach(trackParticipant);
          e.removed.forEach((p) => {
            untrackParticipant(p);
            if (pinnedUserIdRef.current === getRawId(p.identifier)) {
              pinnedUserIdRef.current = null;
              setPinnedUserId(null);
            }
          });
          broadcastState();
        });

        broadcastState();
      } catch (err) {
        console.error('ACS initCall failed:', err);
        const msg =
          err?.message || 'Unable to connect to Microsoft Teams. Check network and retry.';
        if (isMounted) {
          setCallError(msg);
          broadcastState(null, msg);
        }
      }
    };

    initCall();

    return () => {
      isMounted = false;
      intentionalHangup = true;
      unsubCallActions?.();
      if (rosterInterval) clearInterval(rosterInterval);
      try {
        mediaStatsCollector?.dispose();
      } catch {}
      if (localViewRef.current) {
        localViewRef.current.dispose();
        localViewRef.current = null;
      }
      if (localRendererRef.current) {
        localRendererRef.current.dispose();
        localRendererRef.current = null;
      }
      if (callRef.current) {
        try {
          callRef.current.remoteParticipants.forEach(untrackParticipant);
          callRef.current.hangUp();
        } catch {}
        callRef.current = null;
      }
      if (callAgent) {
        try {
          callAgent.dispose();
        } catch {}
      }
    };
  }, [meetingUrl, meetingId, passcode, screenRole, retryNonce]);

  const getDynamicGridClass = (count) => {
    if (count <= 1) return 'grid-cols-1 max-w-6xl h-[82vh] mx-auto';
    if (count === 2) return 'grid-cols-2 max-w-7xl h-[78vh] mx-auto';
    if (count <= 4) return 'grid-cols-2 grid-rows-2 max-w-7xl h-[84vh] mx-auto';
    if (count <= 6) return 'grid-cols-3 grid-rows-2 max-w-[95vw] h-[85vh] mx-auto';
    return 'grid-cols-3 grid-rows-3 max-w-[96vw] h-[86vh] mx-auto';
  };

  const runAction = useCallback((action, targetId = null) => {
    window.api?.triggerCallAction?.(action, targetId);
  }, []);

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
    const screenSharer = activeUsers.find((u) =>
      u.videoStreams?.some((s) => s.mediaStreamType === 'ScreenSharing' && s.isAvailable)
    );
    const pinnedParticipant = pinnedUserId
      ? activeUsers.find((u) => getRawId(u.identifier) === pinnedUserId)
      : null;

    const stageTarget = screenSharer || pinnedParticipant;
    const stageType = screenSharer ? 'ScreenSharing' : 'Video';
    const filmstripUsers = stageTarget
      ? activeUsers.filter((u) => screenSharer || getRawId(u.identifier) !== pinnedUserId)
      : [];

    return (
      <div className="w-full h-full bg-slate-950 flex flex-col justify-center items-center relative overflow-hidden">
        {/* FLOATING EMOJI CANVAS */}
        <div className="absolute inset-0 pointer-events-none z-[100] flex items-end justify-center pb-24 overflow-hidden">
          {activeReactions.map((reaction) => (
            <div
              key={reaction.id}
              className="absolute teams-live-reaction text-[120px] drop-shadow-2xl"
              style={{ left: reaction.positionOffset }}
            >
              {getEmoji(reaction.type)}
            </div>
          ))}
        </div>

        {/* RECORDING INDICATOR */}
        {isRecording && (
          <div className="absolute top-4 right-6 bg-red-600 border border-red-400 text-white font-bold tracking-widest text-xs uppercase px-4 py-2 rounded-full flex items-center gap-2 z-50 animate-pulse shadow-lg">
            <Radio className="w-4 h-4" /> Live Recording
          </div>
        )}

        {/* MAIN STAGE / GALLERY */}
        {callError ? (
          <div className="flex flex-col items-center justify-center text-center p-12 max-w-2xl z-10">
            <AlertTriangle className="w-16 h-16 text-amber-400 mb-4" />
            <h3 className="text-3xl font-bold text-white mb-2">Connection Interrupted</h3>
            <p className="text-xl text-slate-400">{callError}</p>
          </div>
        ) : stageTarget ? (
          <div className="w-full h-full p-6 flex gap-5 z-10">
            <div className="flex-1 h-full relative bg-slate-900 border-2 border-ewc-mint/40 rounded-2xl overflow-hidden shadow-2xl">
              <ParticipantStreamView
                participant={stageTarget}
                streamType={stageType}
                displayName={stageTarget.displayName}
              />
              <div className="absolute top-4 left-4 bg-black/70 backdrop-blur-md px-4 py-2 rounded-xl text-sm font-bold text-ewc-mint flex items-center gap-2 z-20">
                {screenSharer ? (
                  <>
                    <Monitor className="w-4 h-4" />
                    <span>{stageTarget.displayName || 'Member'} is presenting</span>
                  </>
                ) : (
                  <>
                    <Pin className="w-4 h-4" />
                    <span>Spotlight: {stageTarget.displayName || 'Member'}</span>
                  </>
                )}
              </div>
            </div>

            {filmstripUsers.length > 0 && (
              <div className="w-72 h-full flex flex-col gap-3 overflow-y-auto shrink-0">
                {filmstripUsers.slice(0, 5).map((user) => {
                  const userId = getRawId(user.identifier);
                  const isTalking = Boolean(speakingMap[userId]);
                  return (
                    <div
                      key={userId}
                      className={`relative bg-slate-900 rounded-xl overflow-hidden shadow-lg aspect-video shrink-0 transition-all ${
                        isTalking
                          ? 'ring-4 ring-ewc-mint border border-ewc-mint'
                          : 'border border-white/10'
                      }`}
                    >
                      <ParticipantStreamView
                        participant={user}
                        streamType="Video"
                        displayName={user.displayName}
                      />
                      {raisedHandsMap[userId] && (
                        <div className="absolute top-2 left-2 bg-amber-500 text-slate-950 p-1.5 rounded-lg z-30 animate-bounce">
                          <Hand className="w-4 h-4 fill-slate-950" />
                        </div>
                      )}
                      <div className="absolute bottom-2 left-2 bg-black/70 px-2.5 py-1 rounded-lg text-xs font-bold text-slate-100 z-20 flex items-center gap-1.5 max-w-[90%] truncate">
                        {user.isMuted && <MicOff className="w-3.5 h-3.5 text-red-400 shrink-0" />}
                        <span className="truncate">{user.displayName || 'Member'}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeUsers.length > 0 ? (
          <div
            className={`w-full p-6 grid gap-5 items-center justify-center bg-slate-950 z-10 transition-all duration-500 ${getDynamicGridClass(
              activeUsers.length
            )}`}
          >
            {activeUsers.slice(0, 9).map((user) => {
              const userId = getRawId(user.identifier);
              const isTalking = Boolean(speakingMap[userId]);
              return (
                <div
                  key={userId}
                  className={`relative bg-slate-900 rounded-2xl overflow-hidden shadow-2xl flex items-center justify-center w-full h-full transition-all ${
                    isTalking
                      ? 'ring-4 ring-ewc-mint border-2 border-ewc-mint'
                      : 'border border-white/10'
                  }`}
                >
                  <ParticipantStreamView
                    participant={user}
                    streamType="Video"
                    displayName={user.displayName}
                  />

                  {raisedHandsMap[userId] && (
                    <div className="absolute top-4 left-4 bg-amber-500 border border-amber-400 text-slate-950 px-4 py-2 rounded-xl flex items-center gap-2 font-black text-sm tracking-wide shadow-2xl z-30 animate-bounce">
                      <Hand className="w-5 h-5 fill-slate-950" />
                      <span>HAND RAISED</span>
                    </div>
                  )}

                  <div className="absolute bottom-4 left-4 bg-black/65 backdrop-blur-md px-4 py-1.5 rounded-xl text-base font-bold text-slate-100 z-20 flex items-center gap-3">
                    {user.isMuted && <MicOff className="w-4 h-4 text-red-500" />}
                    <span>{user.displayName || 'External Member'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center p-12 relative z-0">
            <Video className="w-12 h-12 text-ewc-mint mb-4 animate-pulse" />
            <p className="text-3xl text-slate-300 font-medium tracking-wide">
              Boardroom Connected — Waiting for Participants...
            </p>
            {meetingId && (
              <p className="text-xl text-slate-500 font-mono mt-4">
                Meeting ID: {meetingId} {passcode ? ` • Passcode: ${passcode}` : ''}
              </p>
            )}
          </div>
        )}

        {/* LIVE CAPTIONS */}
        {isCaptionsOn && captionLines.length > 0 && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 max-w-4xl w-[80%] bg-black/85 backdrop-blur-md border border-white/15 rounded-2xl px-6 py-4 z-50 shadow-2xl space-y-1">
            {captionLines.map((line, i) => (
              <p key={i} className="text-xl text-white leading-snug">
                <span className="font-bold text-ewc-mint mr-2">{line.speaker}:</span>
                <span>{line.text}</span>
              </p>
            ))}
          </div>
        )}

        {/* SELF-VIEW PIP */}
        <div
          className={`absolute bottom-6 right-6 w-72 h-44 bg-slate-900 border-2 border-white/20 rounded-2xl shadow-2xl z-40 overflow-hidden transition-all duration-300 ${
            isPipVisible ? 'opacity-100 scale-100' : 'opacity-0 scale-95 pointer-events-none'
          }`}
        >
          <div ref={localVideoRef} className="w-full h-full [&>div]:w-full [&>div]:h-full object-cover" />
        </div>
      </div>
    );
  }

  // =========================================================================
  // RENDER PHASE B2: TOUCHSCREEN CONSOLE
  // =========================================================================
  return (
    <div className="w-full h-full flex flex-col p-8 bg-slate-100 font-sans select-none box-border relative overflow-hidden">
      {/* TOP BAR */}
      <div className="w-full bg-white rounded-2xl border border-slate-200 p-5 mb-5 flex justify-between items-center shadow-sm shrink-0 gap-4">
        <div className="flex items-center gap-6 min-w-0">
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

              {/* LIVE TRANSMITTED VOICE LEVEL */}
              <div
                className="flex items-center gap-2 bg-slate-100 px-3 py-1 rounded-full border border-slate-200"
                title={`Active Mic: ${activeAudioInfo.micLabel}`}
              >
                {isLocalMicMuted ? (
                  <MicOff className="w-3.5 h-3.5 text-red-500" />
                ) : (
                  <Activity className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <div className="w-20 h-2 bg-slate-200 rounded-full overflow-hidden">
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
            </div>
          </div>

          {(meetingId || passcode) && <div className="h-8 w-[2px] bg-slate-200 shrink-0" />}
          <div className="flex items-center gap-6 shrink-0">
            {meetingId && (
              <div>
                <p className="text-[9px] uppercase font-black tracking-widest text-slate-400">
                  Meeting ID
                </p>
                <p className="text-lg font-mono font-black text-slate-700 tracking-wide mt-0.5">
                  {meetingId}
                </p>
              </div>
            )}
            {passcode && (
              <div>
                <p className="text-[9px] uppercase font-black tracking-widest text-slate-400">
                  Passcode
                </p>
                <p className="text-lg font-mono font-black text-slate-700 mt-0.5">{passcode}</p>
              </div>
            )}
          </div>
        </div>

        {/* ACTION BUTTONS */}
        <div className="flex items-center gap-2.5 shrink-0">
          {!isExternal && committeeName && (
            <button
              onClick={handleNotifyCommitteeChat}
              disabled={chatNotifyState !== 'idle'}
              className={`flex items-center gap-2 h-12 px-4 rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-sm cursor-pointer active:scale-95 border ${
                chatNotifyState === 'sent'
                  ? 'bg-emerald-600 border-emerald-700 text-white'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
              }`}
            >
              {chatNotifyState === 'sent' ? (
                <>
                  <Check className="w-4 h-4" /> Chat Notified
                </>
              ) : (
                <>
                  <MessageSquare className="w-4 h-4" />{' '}
                  {chatNotifyState === 'sending' ? 'Posting...' : 'Notify Chat'}
                </>
              )}
            </button>
          )}

          <button
            onClick={() => runAction('toggle-mic')}
            className={`flex items-center gap-2 h-12 px-4 rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-sm cursor-pointer active:scale-95 border ${
              isLocalMicMuted
                ? 'bg-red-600 border-red-700 text-white'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            {isLocalMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{isLocalMicMuted ? 'Muted' : 'Mic Live'}</span>
          </button>

          <button
            onClick={() => setIsDrawerOpen(true)}
            className="flex items-center gap-2.5 h-12 px-5 bg-slate-900 border border-slate-950 text-ewc-mint hover:bg-slate-800 rounded-xl font-black text-sm tracking-wide transition-all shadow-md cursor-pointer active:scale-95"
          >
            <Sliders className="w-4 h-4 text-ewc-mint" />
            <span>CONTROLS</span>
            {hasActiveOverrides && (
              <span className="w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(239,68,68,0.7)] ml-0.5 shrink-0" />
            )}
          </button>
        </div>
      </div>

      {/* ERROR BANNER */}
      {callError && (
        <div className="mb-5 bg-rose-50 border-2 border-rose-200 text-rose-900 rounded-2xl p-4 flex items-center justify-between gap-4 shrink-0">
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

      {/* IDLE ALONE SAFEGUARD */}
      {showIdleWarning && (
        <div className="mb-5 bg-amber-50 border-2 border-amber-300 text-amber-950 rounded-2xl p-4 flex items-center justify-between gap-4 shrink-0">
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
      <div className="flex-1 grid grid-cols-2 gap-8 min-h-0 w-full">
        {/* SECURITY LOBBY */}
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

        {/* ACTIVE PARTICIPANTS */}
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

      {/* SLIDE-OUT ROOM CONTROLS DRAWER */}
      {isDrawerOpen && (
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm z-[200] animate-in fade-in duration-200 flex justify-end">
          <div className="absolute inset-0" onClick={() => setIsDrawerOpen(false)} />
          <div className="w-[460px] h-full bg-slate-900 border-l border-slate-800 shadow-2xl p-8 flex flex-col justify-between text-white relative z-10 overflow-y-auto">
            <div>
              <div className="flex justify-between items-center border-b border-slate-800 pb-5 mb-6">
                <div className="flex items-center gap-3">
                  <Sliders className="w-6 h-6 text-ewc-mint" />
                  <h3 className="text-2xl font-black tracking-wide">Boardroom Panel</h3>
                </div>
                <button
                  onClick={() => setIsDrawerOpen(false)}
                  className="w-12 h-12 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-xl flex items-center justify-center cursor-pointer"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <div className="space-y-4">
                {/* AUDIO MIC + DEVICE PICKER (SAVES AS DEFAULT) */}
                <div className="space-y-2">
                  <p className="text-[10px] uppercase font-black text-slate-400 tracking-widest pl-1">
                    Audio Source Control
                  </p>
                  <button
                    onClick={() => runAction('toggle-mic')}
                    className={`flex items-center justify-center gap-3 w-full h-14 rounded-xl font-black text-sm shadow-lg border transition-all cursor-pointer ${
                      isLocalMicMuted
                        ? 'bg-red-500 border-red-600 text-white'
                        : 'bg-slate-800 border-slate-700 text-emerald-400'
                    }`}
                  >
                    {isLocalMicMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    {isLocalMicMuted ? 'UNMUTE BOARDROOM MIC' : 'MUTE BOARDROOM MIC'}
                  </button>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2.5 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400 font-bold uppercase text-[10px]">
                        Transmitted Voice Level
                      </span>
                      <span className="font-mono text-ewc-mint font-bold">
                        {isLocalMicMuted ? 'MUTED' : `${micLevel}%`}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-150 ${
                          isLocalMicMuted ? 'bg-red-500' : 'bg-emerald-400'
                        }`}
                        style={{ width: `${isLocalMicMuted ? 0 : Math.max(2, micLevel)}%` }}
                      />
                    </div>

                    {availableDevices.mics.length > 0 && (
                      <div>
                        <label className="block text-[10px] text-slate-500 uppercase font-bold mb-1">
                          Microphone ({activeAudioInfo.micLabel})
                        </label>
                        <select
                          onChange={(e) => runAction('select-mic', e.target.value)}
                          defaultValue=""
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 outline-none"
                        >
                          <option value="" disabled>
                            Switch &amp; Save Default Microphone...
                          </option>
                          {availableDevices.mics.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {availableDevices.speakers.length > 0 && (
                      <div>
                        <label className="block text-[10px] text-slate-500 uppercase font-bold mb-1">
                          Speaker ({activeAudioInfo.speakerLabel})
                        </label>
                        <select
                          onChange={(e) => runAction('select-speaker', e.target.value)}
                          defaultValue=""
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 outline-none"
                        >
                          <option value="" disabled>
                            Switch &amp; Save Default Speaker...
                          </option>
                          {availableDevices.speakers.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="pt-1">
                      <div className="flex justify-between text-[10px] text-slate-400 uppercase font-bold mb-1">
                        <span className="flex items-center gap-1">
                          <Volume2 className="w-3.5 h-3.5 text-ewc-mint" /> Call Volume
                        </span>
                        <span className="font-mono text-ewc-mint">{roomVolume}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={roomVolume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setRoomVolume(v);
                          onVolumeChange?.(v);
                        }}
                        className="w-full h-2.5 bg-slate-800 rounded-lg appearance-none accent-ewc-mint cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* CAMERA */}
                <div className="space-y-1.5">
                  <p className="text-[10px] uppercase font-black text-slate-400 tracking-widest pl-1">
                    Hardware Lens Capture
                  </p>
                  <button
                    onClick={() => runAction('toggle-camera')}
                    className={`flex items-center justify-center gap-3 w-full h-14 rounded-xl font-black text-sm shadow-lg border transition-all cursor-pointer ${
                      !isLocalVideoOn
                        ? 'bg-red-500 border-red-600 text-white'
                        : 'bg-slate-800 border-slate-700 text-emerald-400'
                    }`}
                  >
                    {isLocalVideoOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                    {isLocalVideoOn ? 'SHUT DOWN ROOM CAMERA' : 'TURN ON ROOM CAMERA'}
                  </button>
                </div>

                {/* DISPLAY & CAPTIONS */}
                <div className="space-y-2">
                  <p className="text-[10px] uppercase font-black text-slate-400 tracking-widest pl-1">
                    Wall TV Display &amp; Accessibility
                  </p>
                  <button
                    onClick={() => {
                      const next = !isPipVisible;
                      setIsPipVisible(next);
                      window.api?.togglePip?.(next);
                    }}
                    className={`flex items-center justify-center gap-3 w-full h-14 rounded-xl font-black text-sm border shadow-lg transition-all cursor-pointer ${
                      isPipVisible
                        ? 'bg-slate-800 border-slate-700 text-slate-200'
                        : 'bg-amber-500 border-amber-600 text-white'
                    }`}
                  >
                    {isPipVisible ? (
                      <ToggleRight className="w-6 h-6 text-emerald-400" />
                    ) : (
                      <ToggleLeft className="w-6 h-6 text-white" />
                    )}
                    {isPipVisible ? 'HIDE OWN CAMERA PREVIEW' : 'SHOW OWN CAMERA PREVIEW'}
                  </button>

                  <button
                    onClick={() => runAction('toggle-captions')}
                    className={`flex items-center justify-center gap-3 w-full h-14 rounded-xl font-black text-sm border shadow-lg transition-all cursor-pointer ${
                      isCaptionsOn
                        ? 'bg-ewc-blue border-ewc-light-blue text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-200'
                    }`}
                  >
                    <MessageSquare className="w-5 h-5" />
                    {isCaptionsOn ? 'TURN OFF LIVE CAPTIONS' : 'ENABLE LIVE CAPTIONS ON TV'}
                  </button>
                </div>

                {/* PRIVACY LOCKDOWN */}
                <div className="space-y-1.5 pt-3 border-t border-slate-800">
                  <p className="text-[10px] uppercase font-black text-slate-400 tracking-widest pl-1">
                    Executive Session Override
                  </p>
                  <button
                    onClick={() => runAction('toggle-privacy')}
                    className={`flex items-center justify-center gap-3 w-full h-14 rounded-xl font-black text-sm shadow-xl border transition-all cursor-pointer ${
                      isPrivacyActive
                        ? 'bg-red-600 border-red-700 text-white ring-4 ring-red-500/20'
                        : 'bg-red-950/20 border-red-900/40 text-red-400 hover:bg-red-950/40'
                    }`}
                  >
                    {isPrivacyActive ? <EyeOff className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
                    {isPrivacyActive ? 'DEACTIVATE PRIVACY MODE' : 'ENGAGE PRIVATE LOCKDOWN'}
                  </button>
                </div>
              </div>
            </div>

            <button
              onClick={() => setIsDrawerOpen(false)}
              className="w-full h-12 mt-6 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 rounded-xl font-black text-xs uppercase tracking-widest shadow-md transition-colors cursor-pointer shrink-0"
            >
              Close Controls
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeamsLobby;
