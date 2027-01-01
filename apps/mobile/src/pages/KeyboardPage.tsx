import React, { useState } from 'react';
import { Send, Delete, CornerDownLeft, Plus, Trash2, Play, Zap } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { useHaptics } from '../hooks/useHaptics';

interface CustomMacro {
  id: string;
  label: string;
  text?: string;
  keys?: string[];
}

const MACRO_STORAGE_KEY = 'controlx.macros.v1';

const DEFAULT_MACROS: CustomMacro[] = [
  { id: 'copy', label: 'Copy', keys: ['ctrl', 'c'] },
  { id: 'paste', label: 'Paste', keys: ['ctrl', 'v'] },
  { id: 'undo', label: 'Undo', keys: ['ctrl', 'z'] },
  { id: 'alttab', label: 'Alt+Tab', keys: ['alt', 'tab'] },
  { id: 'desktop', label: 'Desktop', keys: ['win', 'd'] },
  { id: 'find', label: 'Find', keys: ['ctrl', 'f'] },
];

const QWERTY_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const NUMPAD_ROWS = [
  ['7', '8', '9', '/'],
  ['4', '5', '6', '*'],
  ['1', '2', '3', '-'],
  ['0', '.', '=', '+'],
];

const MODIFIERS = ['ctrl', 'alt', 'shift', 'win'] as const;

export const KeyboardPage: React.FC = () => {
  const { sendCommand, touchpadPrefs } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);

  const [textInput, setTextInput] = useState('');
  const [liveMode, setLiveMode] = useState(true);
  const [padMode, setPadMode] = useState<'qwerty' | 'numpad'>('qwerty');
  const [showFnRow, setShowFnRow] = useState(false);
  const [activeMods, setActiveMods] = useState<string[]>([]);
  const [macros, setMacros] = useState<CustomMacro[]>(() => {
    try {
      const saved = localStorage.getItem(MACRO_STORAGE_KEY);
      return saved ? JSON.parse(saved) : DEFAULT_MACROS;
    } catch {
      return DEFAULT_MACROS;
    }
  });
  const [newMacroLabel, setNewMacroLabel] = useState('');
  const [newMacroText, setNewMacroText] = useState('');
  const [showMacroForm, setShowMacroForm] = useState(false);

  const toggleMod = (mod: string) => {
    haptic(8);
    setActiveMods((prev) => (prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod]));
  };

  const pressKey = async (key: string) => {
    haptic(8);
    const mods = [...activeMods];
    setActiveMods([]);
    await sendCommand('keyboard.key', { key, modifiers: mods }).catch(() => {});
  };

  const sendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput) {
      if (liveMode) {
        haptic(8);
        await sendCommand('keyboard.key', { key: 'enter', modifiers: [] }).catch(() => {});
      }
      return;
    }
    haptic(10);
    await sendCommand('keyboard.text', { text: textInput }).catch(() => {});
    setTextInput('');
  };

  const handleNativeInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (!liveMode) {
      setTextInput(val);
      return;
    }
    if (val.length > 0) {
      sendCommand('keyboard.text', { text: val }).catch(() => {});
      setTextInput('');
    }
  };

  const handleNativeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!liveMode) return;
    if (e.key === 'Backspace' && textInput.length === 0) {
      e.preventDefault();
      sendCommand('keyboard.key', { key: 'backspace', modifiers: [] }).catch(() => {});
    } else if (e.key === 'Enter') {
      e.preventDefault();
      sendCommand('keyboard.key', { key: 'enter', modifiers: [] }).catch(() => {});
    }
  };

  const runMacro = async (macro: CustomMacro) => {
    haptic(12);
    if (macro.keys && macro.keys.length > 0) {
      await sendCommand('keyboard.shortcut', { keys: macro.keys }).catch(() => {});
    } else if (macro.text) {
      await sendCommand('keyboard.text', { text: macro.text }).catch(() => {});
    }
  };

  const addMacro = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMacroLabel.trim() || !newMacroText.trim()) return;
    const next = [
      ...macros,
      { id: `m_${Date.now()}`, label: newMacroLabel.trim().slice(0, 20), text: newMacroText },
    ];
    setMacros(next);
    localStorage.setItem(MACRO_STORAGE_KEY, JSON.stringify(next));
    setNewMacroLabel('');
    setNewMacroText('');
    setShowMacroForm(false);
  };

  const deleteMacro = (id: string) => {
    const next = macros.filter((m) => m.id !== id);
    setMacros(next);
    localStorage.setItem(MACRO_STORAGE_KEY, JSON.stringify(next));
  };

  return (
    <div className="space-y-3.5">
      {/* Native Phone Keyboard Bar */}
      <form onSubmit={sendText} className="ios-card p-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={textInput}
            onChange={handleNativeInputChange}
            onKeyDown={handleNativeKeyDown}
            autoComplete="off"
            autoCorrect="off"
            placeholder={liveMode ? 'Tap to type with phone keyboard...' : 'Type text then tap Send...'}
            className="min-h-[42px] flex-1 bg-transparent px-2.5 text-[15px] text-white outline-none placeholder:text-white/38"
          />
          <button
            type="button"
            onClick={() => setLiveMode((m) => !m)}
            className={`ios-press inline-flex h-9 items-center gap-1 rounded-full px-3 text-[12px] font-semibold ${
              liveMode ? 'bg-[#0A84FF]/20 text-[#0A84FF]' : 'bg-[#2C2C2E] text-white/65'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>{liveMode ? 'Live' : 'Batch'}</span>
          </button>
          {!liveMode && (
            <button
              type="submit"
              className="ios-press flex h-9 w-9 items-center justify-center rounded-full bg-[#0A84FF] text-white"
              aria-label="Send text"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
      </form>

      {/* Modifiers & Function Keys */}
      <div className="ios-card space-y-2 p-2.5">
        <div className="grid grid-cols-4 gap-1.5">
          {MODIFIERS.map((mod) => {
            const active = activeMods.includes(mod);
            return (
              <button
                key={mod}
                type="button"
                onClick={() => toggleMod(mod)}
                className={`ios-press min-h-[38px] rounded-[10px] text-[12px] font-semibold uppercase ${
                  active ? 'bg-[#0A84FF] text-white' : 'bg-[#2C2C2E] text-white/80'
                }`}
              >
                {mod}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {[
            { label: 'Esc', key: 'escape' },
            { label: 'Tab', key: 'tab' },
            { label: 'Del', key: 'delete' },
            { label: 'Home', key: 'home' },
            { label: 'End', key: 'end' },
          ].map((k) => (
            <button
              key={k.key}
              type="button"
              onClick={() => pressKey(k.key)}
              className="ios-press min-h-[36px] rounded-[9px] bg-[#2C2C2E] text-[12px] font-medium text-white"
            >
              {k.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {(['left', 'up', 'down', 'right'] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => pressKey(dir)}
              className="ios-press min-h-[36px] rounded-[9px] bg-[#2C2C2E] text-[12px] font-medium text-white capitalize"
            >
              {dir}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowFnRow((v) => !v)}
            className={`ios-press min-h-[36px] rounded-[9px] text-[12px] font-semibold ${
              showFnRow ? 'bg-[#0A84FF] text-white' : 'bg-[#2C2C2E] text-white/75'
            }`}
          >
            F1–12
          </button>
        </div>

        {showFnRow && (
          <div className="grid grid-cols-6 gap-1.5 pt-0.5">
            {Array.from({ length: 12 }, (_, i) => `f${i + 1}`).map((fnKey) => (
              <button
                key={fnKey}
                type="button"
                onClick={() => pressKey(fnKey)}
                className="ios-press min-h-[34px] rounded-[8px] bg-[#3A3A3C] text-[11px] font-semibold text-white uppercase"
              >
                {fnKey}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Clean iOS Dark Keycap QWERTY / Numpad */}
      <div className="ios-card space-y-2 p-2.5">
        <div className="grid grid-cols-2 rounded-[10px] bg-[#2C2C2E] p-[3px]">
          <button
            type="button"
            onClick={() => setPadMode('qwerty')}
            className={`min-h-[32px] rounded-[7px] text-[12px] font-semibold transition-colors ${
              padMode === 'qwerty' ? 'bg-[#3A3A3C] text-white' : 'text-white/55'
            }`}
          >
            ABC Keyboard
          </button>
          <button
            type="button"
            onClick={() => setPadMode('numpad')}
            className={`min-h-[32px] rounded-[7px] text-[12px] font-semibold transition-colors ${
              padMode === 'numpad' ? 'bg-[#3A3A3C] text-white' : 'text-white/55'
            }`}
          >
            123 Numpad
          </button>
        </div>

        {padMode === 'qwerty' ? (
          <div className="space-y-1.5">
            {QWERTY_ROWS.map((row, idx) => (
              <div key={idx} className="flex justify-center gap-1">
                {row.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => pressKey(ch)}
                    className="ios-press flex min-h-[42px] flex-1 items-center justify-center rounded-[8px] bg-[#3A3A3C] text-[15px] font-medium text-white uppercase active:bg-[#0A84FF]"
                  >
                    {ch}
                  </button>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-1.5">
            {NUMPAD_ROWS.map((row, idx) => (
              <div key={idx} className="grid grid-cols-4 gap-1.5">
                {row.map((ch) => {
                  const isOp = ['/', '*', '-', '+'].includes(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => pressKey(ch)}
                      className={`font-mono-num ios-press flex min-h-[48px] items-center justify-center rounded-[10px] text-[18px] font-semibold active:bg-[#0A84FF] active:text-white ${
                        isOp ? 'bg-[#2C2C2E] text-[#0A84FF]' : 'bg-[#3A3A3C] text-white'
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-5 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => pressKey('backspace')}
            className="ios-press flex min-h-[42px] items-center justify-center rounded-[8px] bg-[#2C2C2E] text-white"
            aria-label="Backspace"
          >
            <Delete className="h-4.5 w-4.5" />
          </button>
          <button
            type="button"
            onClick={() => pressKey(padMode === 'numpad' ? 'tab' : 'space')}
            className="ios-press col-span-3 flex min-h-[42px] items-center justify-center rounded-[8px] bg-[#3A3A3C] text-[13px] font-medium text-white/80"
          >
            {padMode === 'numpad' ? 'Tab' : 'space'}
          </button>
          <button
            type="button"
            onClick={() => pressKey('enter')}
            className="ios-press flex min-h-[42px] items-center justify-center rounded-[8px] bg-[#0A84FF] text-white"
            aria-label="Enter"
          >
            <CornerDownLeft className="h-4.5 w-4.5" />
          </button>
        </div>
      </div>

      {/* Shortcuts & Custom Macros */}
      <div className="ios-card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="ios-section-label">Shortcuts &amp; Macros</h2>
          <button
            type="button"
            onClick={() => setShowMacroForm((s) => !s)}
            className="ios-press inline-flex items-center gap-1 text-[12px] font-semibold text-[#0A84FF]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </div>

        {showMacroForm && (
          <form onSubmit={addMacro} className="space-y-2 rounded-[14px] bg-[#2C2C2E] p-3">
            <input
              type="text"
              value={newMacroLabel}
              onChange={(e) => setNewMacroLabel(e.target.value)}
              placeholder="Button label"
              className="min-h-[38px] w-full rounded-[10px] bg-[#1C1C1E] px-3 text-xs text-white outline-none focus:ring-2 focus:ring-[#0A84FF]"
              required
            />
            <input
              type="text"
              value={newMacroText}
              onChange={(e) => setNewMacroText(e.target.value)}
              placeholder="Text to transmit"
              className="min-h-[38px] w-full rounded-[10px] bg-[#1C1C1E] px-3 text-xs text-white outline-none focus:ring-2 focus:ring-[#0A84FF]"
              required
            />
            <button
              type="submit"
              className="ios-press min-h-[38px] w-full rounded-[10px] bg-[#0A84FF] text-xs font-semibold text-white"
            >
              Save Macro
            </button>
          </form>
        )}

        <div className="grid grid-cols-3 gap-2">
          {macros.map((m) => (
            <div key={m.id} className="relative flex">
              <button
                type="button"
                onClick={() => runMacro(m)}
                className="ios-press flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-[12px] bg-[#2C2C2E] px-2 text-[12px] font-semibold text-white"
              >
                <Play className="h-3 w-3 text-[#0A84FF]" />
                <span className="truncate">{m.label}</span>
              </button>
              {m.id.startsWith('m_') && (
                <button
                  type="button"
                  onClick={() => deleteMacro(m.id)}
                  className="absolute -top-1.5 -right-1.5 rounded-full bg-[#1C1C1E] p-1 text-white/55 hover:text-[#FF453A]"
                  aria-label="Delete macro"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
