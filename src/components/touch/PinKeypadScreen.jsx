import React from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Check, Delete, X } from 'lucide-react';

export default function PinKeypadScreen({
  committeeName,
  pinEntry,
  pinError,
  verifyingPin,
  onPinChange,
  onClearError,
  onVerify,
  onCancel,
}) {
  return (
    <motion.div
      key="pin"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.3, ease: 'easeOut' } }}
      exit={{ opacity: 0, y: -15, transition: { duration: 0.2, ease: 'easeIn' } }}
      className="absolute inset-0 p-16 flex flex-col items-center justify-center"
    >
      <button
        onClick={onCancel}
        className="absolute top-12 right-12 p-4 text-slate-400 hover:bg-slate-100 rounded-full cursor-pointer"
      >
        <X className="w-10 h-10" />
      </button>
      <h2 className="text-4xl font-semibold text-slate-700 mb-3">{committeeName}</h2>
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
              onClearError();
              if (key === 'Back') onPinChange(pinEntry.slice(0, -1));
              else if (key === 'Enter') onVerify();
              else if (pinEntry.length < 4) onPinChange((prev) => prev + key);
            }}
            className={`py-8 text-3xl font-medium rounded-2xl active:scale-95 transition-all select-none cursor-pointer flex items-center justify-center disabled:opacity-50 ${
              key === 'Enter'
                ? 'bg-ewc-blue text-white hover:bg-ewc-dark'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
            }`}
          >
            {key === 'Back' ? (
              <Delete className="w-8 h-8" />
            ) : key === 'Enter' ? (
              <Check className="w-8 h-8" />
            ) : (
              key
            )}
          </button>
        ))}
      </div>
    </motion.div>
  );
}
