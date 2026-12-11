import { useEffect, useState, useRef } from 'react';
import { CallClient, LocalVideoStream, VideoStreamRenderer, Features } from '@azure/communication-calling';
import { AzureCommunicationTokenCredential } from '@azure/communication-common';
import { getRawId, pickBestHardwareDevice } from '../utils/hardwareDevices';
import useLocalMeetingRecorder from './useLocalMeetingRecorder';

const ALONE_TIMEOUT_MS = 30 * 60 * 1000;

export default function useTeamsCallEngine({
  screenRole,
  meetingUrl,
  meetingId,
  passcode,
  committeeName,
  kioskConfig = {},
}) {
  const [callError, setCallError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  const [activeUsers, setActiveUsers] = useState([]);
  const [isTeamsCloudRecording, setIsTeamsCloudRecording] = useState(false);
  const [isPipVisible, setIsPipVisible] = useState(true);
  const [isCaptionsOn, setIsCaptionsOn] = useState(false);
  const [captionLines, setCaptionLines] = useState([]);

  const [pinnedUserId, setPinnedUserId] = useState(null);
  const [raisedHandsMap, setRaisedHandsMap] = useState({});
  const [speakingMap, setSpeakingMap] = useState({});
  const [activeReactions, setActiveReactions] = useState([]);

  const aloneSinceRef = useRef(null);
  const callRef = useRef(null);
  const callClientRef = useRef(null);
  const localVideoRef = useRef(null);
  const localRendererRef = useRef(null);
  const localViewRef = useRef(null);
  const pinnedUserIdRef = useRef(null);
  const isCaptionsOnRef = useRef(false);
  const micLevelRef = useRef(0);
  const activeAudioInfoRef = useRef({
    micLabel: 'Detecting hardware...',
    speakerLabel: 'Detecting hardware...',
  });
  const kioskConfigRef = useRef(kioskConfig);

  useEffect(() => {
    kioskConfigRef.current = kioskConfig;
  }, [kioskConfig]);

  const recorder = useLocalMeetingRecorder({ committeeName, kioskConfigRef });

  // --- TV: LISTEN FOR PIP TOGGLE ---
  useEffect(() => {
    if (screenRole !== 'tv' || !window.api?.onPipToggled) return;
    const unsub = window.api.onPipToggled((isVisible) => setIsPipVisible(isVisible));
    return () => unsub?.();
  }, [screenRole]);

  // --- TV: MASTER ACS CALL + LOCAL DUAL-TRACK RECORDING ENGINE ---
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

    const applyConfiguredVolume = () => {
      const vol = Math.max(0, Math.min(1, Number(kioskConfigRef.current?.volume ?? 85) / 100));
      document.querySelectorAll('audio, video').forEach((el) => {
        if (!el.muted && Math.abs(el.volume - vol) > 0.01) {
          el.volume = vol;
        }
      });
    };

    const broadcastState = (newReactionObj = null, errorOverride = '') => {
      if (!isMounted) return;
      const call = callRef.current;

      const recPayload = recorder.actions.getRecordingPayload();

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
          ...recPayload,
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
        } catch {}
      }

      const currentSpeaking = {};
      participants.forEach((p) => {
        if (p?.displayName) recorder.actions.registerRemoteAttendee(p.displayName);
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

      const cloudRecActive = Boolean(recordingFeature?.isRecordingActive);
      const statusLabel =
        call.state === 'Connected'
          ? 'Active Meeting'
          : call.state === 'InLobby'
          ? 'Waiting in Teams Lobby...'
          : `System Status: ${call.state}`;

      setIsTeamsCloudRecording(cloudRecActive);
      setActiveUsers(activeParticipants);
      setRaisedHandsMap(currentRaisedHands);
      setSpeakingMap(currentSpeaking);

      window.api?.broadcastRoster?.({
        status: statusLabel,
        callError: errorOverride,
        lobbyUsers: lobbyMapped,
        activeUsers: activeMapped,
        isRecording: cloudRecActive,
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
        ...recPayload,
      });
    };

    const trackParticipant = (participant) => {
      if (!participant) return;
      if (participant.displayName) {
        recorder.actions.registerRemoteAttendee(participant.displayName);
      }

      const onChange = () => broadcastState();
      const onSpeakChange = () => {
        if (participant.isSpeaking) {
          recorder.actions.recordSpeakerActivity(participant.displayName || 'Remote Member');
        }
        broadcastState();
      };

      participant._ewcOnChange = onChange;
      participant._ewcOnSpeakChange = onSpeakChange;
      try {
        participant.on('videoStreamsUpdated', onChange);
        participant.on('stateChanged', onChange);
        participant.on('isMutedChanged', onChange);
        participant.on('isSpeakingChanged', onSpeakChange);
      } catch {}
    };

    const untrackParticipant = (participant) => {
      if (!participant) return;
      try {
        if (participant._ewcOnChange) {
          participant.off('videoStreamsUpdated', participant._ewcOnChange);
          participant.off('stateChanged', participant._ewcOnChange);
          participant.off('isMutedChanged', participant._ewcOnChange);
        }
        if (participant._ewcOnSpeakChange) {
          participant.off('isSpeakingChanged', participant._ewcOnSpeakChange);
        }
      } catch {}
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

        activeAudioInfoRef.current = {
          micLabel: selectedMic?.name || 'System Default Mic',
          speakerLabel: selectedSpeaker?.name || 'System Default Speaker',
        };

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

        try {
          recordingFeature = call.feature(Features.Recording);
          recordingFeature.on('isRecordingActiveChanged', () => broadcastState());
        } catch {}

        try {
          raiseHandFeature = call.feature(Features.RaiseHand);
          raiseHandFeature.on('raisedHandEvent', () => broadcastState());
          raiseHandFeature.on('loweredHandEvent', () => broadcastState());
        } catch {}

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
        } catch {}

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
        } catch {}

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
            }
          });
        } catch {}

        // --- REMOTE ACTIONS FROM TOUCHSCREEN ---
        if (window.api?.onCallActionTriggered) {
          unsubCallActions = window.api.onCallActionTriggered(async ({ action, data }) => {
            const currentCall = callRef.current;

            if (action === 'start-recording') {
              await recorder.actions.startRecording(currentCall?.remoteParticipants || []);
              broadcastState();
              return;
            }
            if (action === 'pause-recording') {
              recorder.actions.pauseRecording();
              broadcastState();
              return;
            }
            if (action === 'resume-recording') {
              recorder.actions.resumeRecording();
              broadcastState();
              return;
            }
            if (action === 'stop-recording') {
              await recorder.actions.stopRecording();
              broadcastState();
              return;
            }
            if (action === 'discard-recording') {
              await recorder.actions.discardRecording();
              broadcastState();
              return;
            }
            if (action === 'generate-ai-minutes') {
              await recorder.actions.generateMinutes(data, () => broadcastState());
              broadcastState();
              return;
            }
            if (action === 'save-vault-only') {
              await recorder.actions.saveVaultOnly(data, () => broadcastState());
              broadcastState();
              return;
            }
            if (action === 'keep-recording-local') {
              await recorder.actions.keepLocal();
              broadcastState();
              return;
            }
            if (action === 'export-recording-local') {
              await recorder.actions.exportLocal();
              return;
            }
            if (action === 'dismiss-ai-modal') {
              recorder.actions.dismissAiModal();
              broadcastState();
              return;
            }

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
                  window.api?.saveKioskConfig?.({ preferredSpeakerLabel: chosen.name });
                  setTimeout(applyConfiguredVolume, 400);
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
                  if (recorder.actions.isRecording()) {
                    recorder.actions.pauseRecording();
                  }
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

        call.on('stateChanged', () => {
          if (call.state === 'Connected') {
            call.remoteParticipants.forEach(trackParticipant);
            broadcastState();
            if (!rosterInterval) {
              rosterInterval = setInterval(() => {
                applyConfiguredVolume();
                broadcastState();
              }, 1000);
            }
            setTimeout(applyConfiguredVolume, 500);
            setTimeout(applyConfiguredVolume, 1500);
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
          setTimeout(applyConfiguredVolume, 400);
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
      recorder.actions.cleanupRecording();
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
  }, [meetingUrl, meetingId, passcode, committeeName, screenRole, retryNonce, recorder.actions]);

  return {
    activeUsers,
    pinnedUserId,
    activeReactions,
    localRecState: recorder.localRecState,
    localRecSeconds: recorder.localRecSeconds,
    isTeamsCloudRecording,
    callError,
    speakingMap,
    raisedHandsMap,
    isCaptionsOn,
    captionLines,
    isPipVisible,
    localVideoRef,
  };
}
