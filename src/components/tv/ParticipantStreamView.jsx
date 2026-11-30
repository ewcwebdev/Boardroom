import React, { useEffect, useRef, useState } from 'react';
import { VideoStreamRenderer } from '@azure/communication-calling';
import { getInitials } from '../../utils/hardwareDevices';

// --- REMOTE PARTICIPANT STREAM TRACKER (Camera OR ScreenSharing) ---
export default function ParticipantStreamView({
  participant,
  streamType = 'Video',
  displayName,
}) {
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
}
