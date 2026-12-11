import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { cleanIpcErrorMessage, pickBestHardwareDevice } from '../utils/hardwareDevices';

export default function useLocalMeetingRecorder({ committeeName, kioskConfigRef }) {
  const [localRecState, setLocalRecState] = useState('idle');
  const [localRecSeconds, setLocalRecSeconds] = useState(0);
  const [localRecMode, setLocalRecMode] = useState('');
  const [localRecResult, setLocalRecResult] = useState(null);
  const [localRecError, setLocalRecError] = useState('');

  const committeeNameRef = useRef(committeeName);
  useEffect(() => {
    committeeNameRef.current = committeeName;
  }, [committeeName]);

  const mediaRecorderRef = useRef(null);
  const recAudioCtxRef = useRef(null);
  const recStreamsRef = useRef([]);
  const recTimerRef = useRef(null);
  const localRecIdRef = useRef('');
  const localRecStateRef = useRef('idle');
  const localRecSecondsRef = useRef(0);
  const localRecModeRef = useRef('');
  const localRecResultRef = useRef(null);
  const localRecErrorRef = useRef('');
  const speakerLogRef = useRef([]);
  const seenRemoteAttendeesRef = useRef(new Set());
  const lastSpeakerStampRef = useRef({ speaker: '', sec: -10 });
  const chunkFlushChainRef = useRef(Promise.resolve());

  const updateLocalRecState = useCallback((nextState, extra = {}) => {
    localRecStateRef.current = nextState;
    setLocalRecState(nextState);
    if (extra.seconds !== undefined) {
      localRecSecondsRef.current = extra.seconds;
      setLocalRecSeconds(extra.seconds);
    }
    if (extra.mode !== undefined) {
      localRecModeRef.current = extra.mode;
      setLocalRecMode(extra.mode);
    }
    if (extra.result !== undefined) {
      localRecResultRef.current = extra.result;
      setLocalRecResult(extra.result);
    }
    if (extra.error !== undefined) {
      localRecErrorRef.current = extra.error;
      setLocalRecError(extra.error);
    }
  }, []);

  const cleanupRecorderResources = useCallback(() => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    recStreamsRef.current.forEach((s) => {
      try {
        s.getTracks().forEach((t) => t.stop());
      } catch {}
    });
    recStreamsRef.current = [];
    if (recAudioCtxRef.current) {
      recAudioCtxRef.current.close().catch(() => {});
      recAudioCtxRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  const startRecording = useCallback(
    async (remoteParticipants = []) => {
      if (localRecStateRef.current === 'recording' || localRecStateRef.current === 'paused') {
        return;
      }

      try {
        speakerLogRef.current = [];
        lastSpeakerStampRef.current = { speaker: '', sec: -10 };
        seenRemoteAttendeesRef.current = new Set();
        chunkFlushChainRef.current = Promise.resolve();

        (remoteParticipants || []).forEach((p) => {
          if (p?.displayName) seenRemoteAttendeesRef.current.add(p.displayName);
        });

        const { recordingId } = await window.api.recordingStart({
          committeeName: committeeNameRef.current || 'Committee',
        });
        localRecIdRef.current = recordingId;

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const micDevices = allDevices.filter((d) => d.kind === 'audioinput');
        const chosenMic = pickBestHardwareDevice(
          micDevices,
          kioskConfigRef.current?.preferredMicLabel,
          'audio'
        );

        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: chosenMic?.deviceId
            ? { deviceId: { exact: chosenMic.deviceId } }
            : true,
        });
        recStreamsRef.current.push(micStream);

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const audioCtx = new AudioCtx();
        recAudioCtxRef.current = audioCtx;
        const dest = audioCtx.createMediaStreamDestination();

        const micSource = audioCtx.createMediaStreamSource(micStream);
        micSource.connect(dest);

        let modeLabel = 'Room Mic Only';
        try {
          const loopbackStream = await navigator.mediaDevices.getDisplayMedia({
            audio: true,
            video: true,
          });
          loopbackStream.getVideoTracks().forEach((t) => t.stop());
          const loopbackAudioTracks = loopbackStream.getAudioTracks();
          if (loopbackAudioTracks.length > 0) {
            const audioOnlyStream = new MediaStream(loopbackAudioTracks);
            recStreamsRef.current.push(audioOnlyStream);
            const remoteSource = audioCtx.createMediaStreamSource(audioOnlyStream);
            remoteSource.connect(dest);
            modeLabel = 'Room + Remote Audio';
          }
        } catch (loopErr) {
          console.warn('System loopback audio unavailable, recording room mic only:', loopErr);
        }

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';

        const recorder = new MediaRecorder(dest.stream, {
          mimeType,
          audioBitsPerSecond: 32000,
        });
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0 && localRecIdRef.current) {
            const recId = localRecIdRef.current;
            const blob = event.data;
            chunkFlushChainRef.current = chunkFlushChainRef.current.then(async () => {
              try {
                const buf = await blob.arrayBuffer();
                await window.api.recordingAppendChunk(recId, buf);
              } catch (chunkErr) {
                console.error('Failed to flush recording chunk:', chunkErr);
              }
            });
          }
        };

        recorder.start(10000);

        updateLocalRecState('recording', {
          seconds: 0,
          mode: modeLabel,
          result: null,
          error: '',
        });

        recTimerRef.current = setInterval(() => {
          if (localRecStateRef.current === 'recording') {
            localRecSecondsRef.current += 1;
            setLocalRecSeconds(localRecSecondsRef.current);
          }
        }, 1000);
      } catch (err) {
        console.error('Failed to start local recording:', err);
        cleanupRecorderResources();
        updateLocalRecState('error', {
          error: err?.message || 'Could not start boardroom audio recording.',
        });
      }
    },
    [kioskConfigRef, updateLocalRecState, cleanupRecorderResources]
  );

  const pauseRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state === 'recording') {
      try {
        rec.pause();
        updateLocalRecState('paused');
      } catch (err) {
        console.warn('Pause recording error:', err);
      }
    }
  }, [updateLocalRecState]);

  const resumeRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state === 'paused') {
      try {
        rec.resume();
        updateLocalRecState('recording');
      } catch (err) {
        console.warn('Resume recording error:', err);
      }
    }
  }, [updateLocalRecState]);

  const stopRecording = useCallback(async () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;

    await new Promise((resolve) => {
      const finish = () => resolve();
      rec.addEventListener('stop', finish, { once: true });
      try {
        if (rec.state !== 'inactive') rec.stop();
        else resolve();
      } catch {
        resolve();
      }
    });

    await chunkFlushChainRef.current;
    cleanupRecorderResources();
    updateLocalRecState('ready', { error: '' });
  }, [cleanupRecorderResources, updateLocalRecState]);

  const discardRecording = useCallback(async () => {
    if (localRecIdRef.current) {
      await window.api.recordingDiscard(localRecIdRef.current);
      localRecIdRef.current = '';
    }
    updateLocalRecState('idle', { seconds: 0, mode: '', result: null, error: '' });
  }, [updateLocalRecState]);

  const buildUploadPayload = useCallback(
    ({ meetingId, createNew, meetingTitle, checkedInNames } = {}) => {
      const extraNames = Array.isArray(checkedInNames) ? checkedInNames : [];
      const mergedAttendees = Array.from(
        new Set([...Array.from(seenRemoteAttendeesRef.current), ...extraNames])
      );
      return {
        recordingId: localRecIdRef.current,
        committeeName: committeeNameRef.current || 'Committee',
        meetingId: createNew ? '' : meetingId || '',
        createNew: Boolean(createNew),
        meetingTitle: meetingTitle || '',
        speakerLog: speakerLogRef.current,
        remoteAttendees: mergedAttendees,
      };
    },
    []
  );

  const generateMinutes = useCallback(
    async (opts = {}, onBeforeUpload) => {
      if (!localRecIdRef.current) return;
      updateLocalRecState('generating', { error: '', result: null });
      onBeforeUpload?.();
      try {
        const res = await window.api.recordingGenerateMinutes(buildUploadPayload(opts));
        if (res && res.vaultSaved && !res.success) {
          localRecIdRef.current = '';
          updateLocalRecState('vault_saved', {
            result: res,
            error: res.error || 'AI minutes generation timed out or failed.',
          });
          return;
        }
        localRecIdRef.current = '';
        updateLocalRecState('done', { result: res, error: '' });
      } catch (genErr) {
        const msg = cleanIpcErrorMessage(genErr) || 'AI minutes generation failed.';
        updateLocalRecState('error', { error: msg });
      }
    },
    [buildUploadPayload, updateLocalRecState]
  );

  const saveVaultOnly = useCallback(
    async (opts = {}, onBeforeUpload) => {
      if (!localRecIdRef.current) return;
      updateLocalRecState('generating', { error: '', result: null });
      onBeforeUpload?.();
      try {
        const res = await window.api.recordingSaveVaultOnly(buildUploadPayload(opts));
        localRecIdRef.current = '';
        updateLocalRecState('vault_saved', { result: res, error: '' });
      } catch (saveErr) {
        const msg = cleanIpcErrorMessage(saveErr) || 'Could not upload audio to SharePoint Vault.';
        updateLocalRecState('error', { error: msg });
      }
    },
    [buildUploadPayload, updateLocalRecState]
  );

  const keepLocal = useCallback(async () => {
    if (localRecIdRef.current) {
      await window.api?.recordingKeepLocal?.(localRecIdRef.current);
      localRecIdRef.current = '';
    }
    updateLocalRecState('idle', { seconds: 0, mode: '', result: null, error: '' });
  }, [updateLocalRecState]);

  const exportLocal = useCallback(async () => {
    if (!localRecIdRef.current) return { exported: false };
    return await window.api.recordingExportLocal({ recordingId: localRecIdRef.current });
  }, []);

  const dismissAiModal = useCallback(() => {
    updateLocalRecState('idle', { seconds: 0, mode: '', result: null, error: '' });
  }, [updateLocalRecState]);

  const recordSpeakerActivity = useCallback((displayName) => {
    if (localRecStateRef.current !== 'recording') return;
    const speakerName = displayName || 'Remote Member';
    const sec = localRecSecondsRef.current;
    const prev = lastSpeakerStampRef.current;
    if (prev.speaker !== speakerName || sec - prev.sec >= 5) {
      speakerLogRef.current.push({ elapsedSec: sec, speaker: speakerName });
      lastSpeakerStampRef.current = { speaker: speakerName, sec };
    }
  }, []);

  const registerRemoteAttendee = useCallback((displayName) => {
    if (displayName) {
      seenRemoteAttendeesRef.current.add(displayName);
    }
  }, []);

  const cleanupRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    cleanupRecorderResources();
    if (localRecIdRef.current) {
      const orphanedId = localRecIdRef.current;
      localRecIdRef.current = '';
      // Preserve un-uploaded recording on disk so it can be recovered/uploaded from System Admin Center
      window.api?.recordingKeepLocal?.(orphanedId)?.catch?.(() => {});
    }
  }, [cleanupRecorderResources]);

  const getRecordingPayload = useCallback(
    () => ({
      localRecState: localRecStateRef.current,
      localRecSeconds: localRecSecondsRef.current,
      localRecMode: localRecModeRef.current,
      localRecResult: localRecResultRef.current,
      localRecError: localRecErrorRef.current,
    }),
    []
  );

  const isRecording = useCallback(() => localRecStateRef.current === 'recording', []);

  const actions = useMemo(
    () => ({
      startRecording,
      pauseRecording,
      resumeRecording,
      stopRecording,
      discardRecording,
      generateMinutes,
      saveVaultOnly,
      keepLocal,
      exportLocal,
      dismissAiModal,
      recordSpeakerActivity,
      registerRemoteAttendee,
      cleanupRecording,
      getRecordingPayload,
      isRecording,
    }),
    [
      startRecording,
      pauseRecording,
      resumeRecording,
      stopRecording,
      discardRecording,
      generateMinutes,
      saveVaultOnly,
      keepLocal,
      exportLocal,
      dismissAiModal,
      recordSpeakerActivity,
      registerRemoteAttendee,
      cleanupRecording,
      getRecordingPayload,
      isRecording,
    ]
  );

  useEffect(() => () => actions.cleanupRecording(), [actions]);

  return {
    localRecState,
    localRecSeconds,
    localRecMode,
    localRecResult,
    localRecError,
    actions,
  };
}
