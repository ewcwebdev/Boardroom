import React from 'react';
import {
  AlertTriangle,
  Hand,
  MicOff,
  Monitor,
  Pause,
  Pin,
  Radio,
  Video,
} from 'lucide-react';
import ParticipantStreamView from './ParticipantStreamView';
import { formatDuration, getEmoji, getRawId } from '../../utils/hardwareDevices';

const getDynamicGridClass = (count) => {
  if (count <= 1) return 'grid-cols-1 max-w-6xl h-[82vh] mx-auto';
  if (count === 2) return 'grid-cols-2 max-w-7xl h-[78vh] mx-auto';
  if (count <= 4) return 'grid-cols-2 grid-rows-2 max-w-7xl h-[84vh] mx-auto';
  if (count <= 6) return 'grid-cols-3 grid-rows-2 max-w-[95vw] h-[85vh] mx-auto';
  return 'grid-cols-3 grid-rows-3 max-w-[96vw] h-[86vh] mx-auto';
};

export default function TvActiveCallView({
  activeUsers,
  pinnedUserId,
  activeReactions,
  localRecState,
  localRecSeconds,
  isTeamsCloudRecording,
  callError,
  speakingMap,
  raisedHandsMap,
  meetingId,
  passcode,
  isCaptionsOn,
  captionLines,
  isPipVisible,
  localVideoRef,
}) {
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

      {/* IN-CAMERA PAUSED BANNER */}
      {localRecState === 'paused' && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-amber-500 border-2 border-amber-300 text-slate-950 font-black tracking-widest text-sm uppercase px-6 py-2.5 rounded-full flex items-center gap-3 z-50 shadow-2xl">
          <Pause className="w-4 h-4 fill-slate-950" />
          <span>RECORDING PAUSED — IN-CAMERA SESSION</span>
        </div>
      )}

      {/* LIVE RECORDING INDICATOR */}
      {(localRecState === 'recording' || isTeamsCloudRecording) && (
        <div className="absolute top-4 right-6 bg-red-600 border border-red-400 text-white font-bold tracking-widest text-xs uppercase px-4 py-2 rounded-full flex items-center gap-2 z-50 animate-pulse shadow-lg">
          <Radio className="w-4 h-4" />
          <span>
            {localRecState === 'recording'
              ? `REC • ${formatDuration(localRecSeconds)}`
              : 'Live Recording'}
          </span>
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
