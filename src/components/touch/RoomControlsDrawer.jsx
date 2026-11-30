import React from 'react';
import {
  EyeOff,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Sliders,
  ToggleLeft,
  ToggleRight,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';

export default function RoomControlsDrawer({
  isOpen,
  onClose,
  isLocalMicMuted,
  micLevel,
  availableDevices,
  activeAudioInfo,
  roomVolume,
  onRoomVolumeChange,
  isLocalVideoOn,
  isPipVisible,
  onTogglePip,
  isCaptionsOn,
  isPrivacyActive,
  onRunAction,
}) {
  if (!isOpen) return null;

  return (
    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm z-[200] animate-in fade-in duration-200 flex justify-end">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="w-[460px] h-full bg-slate-900 border-l border-slate-800 shadow-2xl p-8 flex flex-col justify-between text-white relative z-10 overflow-y-auto">
        <div>
          <div className="flex justify-between items-center border-b border-slate-800 pb-5 mb-6">
            <div className="flex items-center gap-3">
              <Sliders className="w-6 h-6 text-ewc-mint" />
              <h3 className="text-2xl font-black tracking-wide">Boardroom Panel</h3>
            </div>
            <button
              onClick={onClose}
              className="w-12 h-12 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-xl flex items-center justify-center cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-[10px] uppercase font-black text-slate-400 tracking-widest pl-1">
                Audio Source Control
              </p>
              <button
                onClick={() => onRunAction('toggle-mic')}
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
                      onChange={(e) => onRunAction('select-mic', e.target.value)}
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
                      onChange={(e) => onRunAction('select-speaker', e.target.value)}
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
                    onChange={(e) => onRoomVolumeChange(Number(e.target.value))}
                    className="w-full h-2.5 bg-slate-800 rounded-lg appearance-none accent-ewc-mint cursor-pointer"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[10px] uppercase font-black text-slate-400 tracking-widest pl-1">
                Hardware Lens Capture
              </p>
              <button
                onClick={() => onRunAction('toggle-camera')}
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

            <div className="space-y-2">
              <p className="text-[10px] uppercase font-black text-slate-400 tracking-widest pl-1">
                Wall TV Display &amp; Accessibility
              </p>
              <button
                onClick={onTogglePip}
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
                onClick={() => onRunAction('toggle-captions')}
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

            <div className="space-y-1.5 pt-3 border-t border-slate-800">
              <p className="text-[10px] uppercase font-black text-slate-400 tracking-widest pl-1">
                Executive Session Override
              </p>
              <button
                onClick={() => onRunAction('toggle-privacy')}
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
          onClick={onClose}
          className="w-full h-12 mt-6 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 rounded-xl font-black text-xs uppercase tracking-widest shadow-md transition-colors cursor-pointer shrink-0"
        >
          Close Controls
        </button>
      </div>
    </div>
  );
}
