import React, { useState, useEffect, useRef } from 'react';
import { Delete, Users, X } from 'lucide-react';
import { formatMeetingIdDisplay } from '../../utils/hardwareDevices';

export default function ExternalMeetingDrawer({
  isOpen,
  onClose,
  isConnecting,
  connectingTarget,
  onJoinExternal,
}) {
  const [externalMeetingId, setExternalMeetingId] = useState('');
  const [externalPasscode, setExternalPasscode] = useState('');
  const [showTouchNumpad, setShowTouchNumpad] = useState(true);
  const submittedRef = useRef(false);

  useEffect(() => {
    if (!isOpen && submittedRef.current) {
      submittedRef.current = false;
      setExternalMeetingId('');
      setExternalPasscode('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = () => {
    const cleanId = externalMeetingId.replace(/\s/g, '');
    if (!cleanId) return;
    submittedRef.current = true;
    onJoinExternal({
      meetingId: cleanId,
      passcode: externalPasscode.trim(),
    });
  };

  return (
    <div className="absolute inset-0 bg-black/40 backdrop-blur-sm z-[100] flex justify-end animate-in fade-in duration-200">
      <div className="absolute inset-0" onClick={onClose} />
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
              onClick={onClose}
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
                data-no-qwerty={showTouchNumpad ? 'true' : undefined}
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
          onClick={handleSubmit}
        >
          {isConnecting && connectingTarget === 'external' ? 'Connecting...' : 'Join Meeting'}
        </button>
      </div>
    </div>
  );
}
