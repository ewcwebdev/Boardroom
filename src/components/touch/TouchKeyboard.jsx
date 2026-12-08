import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Delete, Eye, EyeOff, Keyboard, CornerDownLeft, ArrowBigUp, Space } from 'lucide-react';

const ELIGIBLE_INPUT_TYPES = new Set(['', 'text', 'password', 'url', 'email', 'search']);

function isEligibleInput(el) {
  if (!el || !el.isConnected) return false;
  if (el.disabled || el.readOnly) return false;
  if (el.getAttribute('data-no-qwerty') === 'true') return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = String(el.type || 'text').toLowerCase();
    return ELIGIBLE_INPUT_TYPES.has(type);
  }
  return false;
}

function setNativeInputValue(el, nextValue) {
  const isTextArea = el.tagName?.toUpperCase() === 'TEXTAREA';
  const proto = isTextArea ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

const LETTER_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['SHIFT', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'BACKSPACE'],
];

const SYMBOL_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  [':', '/', '?', '&', '=', '-', '_', '.', '@', '#'],
  ['ABC', '!', '$', '%', '+', '~', '(', ')', '*', 'BACKSPACE'],
];

export default function TouchKeyboard() {
  const [activeEl, setActiveEl] = useState(null);
  const [previewText, setPreviewText] = useState('');
  const [placeholderText, setPlaceholderText] = useState('Text Input');
  const [isPassword, setIsPassword] = useState(false);
  const [revealPassword, setRevealPassword] = useState(false);
  const [isShift, setIsShift] = useState(false);
  const [layoutMode, setLayoutMode] = useState('letters'); // 'letters' | 'symbols'

  const containerRef = useRef(null);
  const activeElRef = useRef(null);

  const syncFromElement = useCallback((el) => {
    if (!el) return;
    setPreviewText(el.value || '');
    setPlaceholderText(el.getAttribute('placeholder') || 'Text Input');
    const isPwd = el.tagName?.toUpperCase() === 'INPUT' && String(el.type || '').toLowerCase() === 'password';
    setIsPassword(isPwd);
    if (!isPwd) setRevealPassword(false);
  }, []);

  const hideKeyboard = useCallback((shouldBlur = true) => {
    const current = activeElRef.current;
    activeElRef.current = null;
    setActiveEl(null);
    setIsShift(false);
    setRevealPassword(false);
    if (shouldBlur && current && document.activeElement === current) {
      current.blur();
    }
  }, []);

  useEffect(() => {
    const activateTarget = (target) => {
      if (!isEligibleInput(target)) return;
      activeElRef.current = target;
      setActiveEl(target);
      syncFromElement(target);
      setTimeout(() => {
        if (target.isConnected) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 60);
    };

    const onFocusIn = (e) => {
      if (containerRef.current?.contains(e.target)) return;
      if (isEligibleInput(e.target)) {
        activateTarget(e.target);
      } else {
        hideKeyboard(false);
      }
    };

    const onClick = (e) => {
      if (containerRef.current?.contains(e.target)) return;
      if (isEligibleInput(e.target)) {
        activateTarget(e.target);
      } else if (activeElRef.current) {
        hideKeyboard(false);
      }
    };

    const onInput = (e) => {
      if (e.target === activeElRef.current) {
        syncFromElement(e.target);
      }
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);

    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('click', onClick);
      document.removeEventListener('input', onInput);
    };
  }, [hideKeyboard, syncFromElement]);

  // Close automatically if the focused element is unmounted (e.g. drawer/modal closes)
  useEffect(() => {
    if (!activeEl) return;
    const interval = setInterval(() => {
      if (!activeElRef.current || !activeElRef.current.isConnected || activeElRef.current.disabled) {
        hideKeyboard(false);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [activeEl, hideKeyboard]);

  if (!activeEl) return null;

  const preventBlur = (e) => {
    e.preventDefault();
  };

  const insertText = (text) => {
    const el = activeElRef.current;
    if (!el || !el.isConnected) return;
    const val = el.value || '';
    const start = typeof el.selectionStart === 'number' ? el.selectionStart : val.length;
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : val.length;
    const nextVal = val.slice(0, start) + text + val.slice(end);
    setNativeInputValue(el, nextVal);
    const nextPos = start + text.length;
    try {
      el.setSelectionRange(nextPos, nextPos);
    } catch {}
    syncFromElement(el);
  };

  const handleBackspace = () => {
    const el = activeElRef.current;
    if (!el || !el.isConnected) return;
    const val = el.value || '';
    const start = typeof el.selectionStart === 'number' ? el.selectionStart : val.length;
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : val.length;
    let nextVal = val;
    let nextPos = start;

    if (start !== end) {
      nextVal = val.slice(0, start) + val.slice(end);
      nextPos = start;
    } else if (start > 0) {
      nextVal = val.slice(0, start - 1) + val.slice(end);
      nextPos = start - 1;
    }

    setNativeInputValue(el, nextVal);
    try {
      el.setSelectionRange(nextPos, nextPos);
    } catch {}
    syncFromElement(el);
  };

  const handleClear = () => {
    const el = activeElRef.current;
    if (!el || !el.isConnected) return;
    setNativeInputValue(el, '');
    try {
      el.setSelectionRange(0, 0);
    } catch {}
    syncFromElement(el);
  };

  const handleEnter = () => {
    const el = activeElRef.current;
    if (el && el.isConnected) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    }
    hideKeyboard(true);
  };

  const rows = layoutMode === 'letters' ? LETTER_ROWS : SYMBOL_ROWS;
  const displayPreview = isPassword && !revealPassword ? '•'.repeat(previewText.length) : previewText;

  return (
    <div
      ref={containerRef}
      onPointerDown={preventBlur}
      onMouseDown={preventBlur}
      className="fixed inset-x-0 bottom-0 z-[300] bg-slate-900/98 border-t-2 border-slate-700 shadow-2xl p-3 text-white select-none"
    >
      <div className="max-w-5xl mx-auto space-y-2">
        {/* PREVIEW STRIP */}
        <div className="flex items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Keyboard className="w-4 h-4 text-ewc-mint shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
                {placeholderText}
              </p>
              <p className="text-sm font-mono text-white truncate min-h-[20px]">
                {displayPreview || <span className="text-slate-600 italic">Empty</span>}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isPassword && (
              <button
                type="button"
                onPointerDown={preventBlur}
                onMouseDown={preventBlur}
                onClick={() => setRevealPassword((v) => !v)}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                {revealPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {revealPassword ? 'Hide' : 'Show'}
              </button>
            )}
            <button
              type="button"
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onClick={handleClear}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-bold text-slate-200 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onClick={() => hideKeyboard(true)}
              className="px-3.5 py-2 bg-ewc-blue hover:bg-ewc-dark rounded-lg text-xs font-black uppercase tracking-wider text-white cursor-pointer"
            >
              Hide Keyboard
            </button>
          </div>
        </div>

        {/* KEYBOARD ROWS */}
        <div className="space-y-1.5">
          {rows.map((row, rIdx) => (
            <div key={rIdx} className="flex justify-center gap-1.5">
              {row.map((key) => {
                if (key === 'SHIFT') {
                  return (
                    <button
                      key="SHIFT"
                      type="button"
                      onPointerDown={preventBlur}
                      onMouseDown={preventBlur}
                      onClick={() => setIsShift((v) => !v)}
                      className={`px-4 h-12 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 active:scale-95 transition cursor-pointer ${
                        isShift
                          ? 'bg-ewc-mint text-slate-950 ring-2 ring-ewc-mint'
                          : 'bg-slate-700 hover:bg-slate-600 text-slate-100'
                      }`}
                    >
                      <ArrowBigUp className={`w-5 h-5 ${isShift ? 'fill-slate-950' : ''}`} />
                      <span>Shift</span>
                    </button>
                  );
                }
                if (key === 'ABC') {
                  return (
                    <button
                      key="ABC"
                      type="button"
                      onPointerDown={preventBlur}
                      onMouseDown={preventBlur}
                      onClick={() => setLayoutMode('letters')}
                      className="px-4 h-12 rounded-xl font-black text-sm bg-slate-700 hover:bg-slate-600 text-ewc-mint active:scale-95 transition cursor-pointer"
                    >
                      ABC
                    </button>
                  );
                }
                if (key === 'BACKSPACE') {
                  return (
                    <button
                      key="BACKSPACE"
                      type="button"
                      onPointerDown={preventBlur}
                      onMouseDown={preventBlur}
                      onClick={handleBackspace}
                      className="px-5 h-12 rounded-xl font-bold text-sm bg-slate-700 hover:bg-slate-600 text-rose-300 flex items-center justify-center active:scale-95 transition cursor-pointer"
                    >
                      <Delete className="w-5 h-5" />
                    </button>
                  );
                }

                const label = layoutMode === 'letters' && isShift ? key.toUpperCase() : key;
                return (
                  <button
                    key={key}
                    type="button"
                    onPointerDown={preventBlur}
                    onMouseDown={preventBlur}
                    onClick={() => {
                      insertText(label);
                      if (layoutMode === 'letters' && isShift) setIsShift(false);
                    }}
                    className="flex-1 max-w-[82px] h-12 rounded-xl font-bold text-lg bg-slate-800 hover:bg-slate-700 active:bg-slate-600 text-white active:scale-95 transition cursor-pointer shadow-sm"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}

          {/* BOTTOM ACTION ROW */}
          <div className="flex justify-center gap-1.5">
            <button
              type="button"
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onClick={() => setLayoutMode((m) => (m === 'letters' ? 'symbols' : 'letters'))}
              className="w-24 h-12 rounded-xl font-black text-sm bg-slate-700 hover:bg-slate-600 text-ewc-mint active:scale-95 transition cursor-pointer"
            >
              {layoutMode === 'letters' ? '123' : 'ABC'}
            </button>
            <button
              type="button"
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onClick={() => insertText('-')}
              className="w-16 h-12 rounded-xl font-bold text-lg bg-slate-800 hover:bg-slate-700 text-white active:scale-95 transition cursor-pointer"
            >
              -
            </button>
            <button
              type="button"
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onClick={() => insertText('/')}
              className="w-16 h-12 rounded-xl font-bold text-lg bg-slate-800 hover:bg-slate-700 text-white active:scale-95 transition cursor-pointer"
            >
              /
            </button>
            <button
              type="button"
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onClick={() => insertText(' ')}
              className="flex-1 max-w-md h-12 rounded-xl font-bold text-sm bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center gap-2 active:scale-95 transition cursor-pointer"
            >
              <Space className="w-4 h-4" />
              <span>Space</span>
            </button>
            <button
              type="button"
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onClick={() => insertText('.')}
              className="w-16 h-12 rounded-xl font-bold text-lg bg-slate-800 hover:bg-slate-700 text-white active:scale-95 transition cursor-pointer"
            >
              .
            </button>
            <button
              type="button"
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onClick={handleEnter}
              className="w-28 h-12 rounded-xl font-black text-sm bg-ewc-blue hover:bg-ewc-dark text-white flex items-center justify-center gap-1.5 active:scale-95 transition cursor-pointer"
            >
              <CornerDownLeft className="w-4 h-4" />
              <span>Enter</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
