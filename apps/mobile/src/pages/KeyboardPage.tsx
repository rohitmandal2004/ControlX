import React, { useState } from 'react';
import { Send, Delete, CornerDownLeft, Plus, Trash2, Play } from 'lucide-react';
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

const MODIFIERS = ['ctrl', 'alt', 'shift', 'win'] as const;

export const KeyboardPage: React.FC = () => {
  const { sendCommand, touchpadPrefs } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);

  const [textInput, setTextInput] = useState('');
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
    if (!textInput) return;
    haptic(10);
    await sendCommand('keyboard.text', { text: textInput }).catch(() => {});
    setTextInput('');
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
    <div className="space-y-4">
      {/* Direct Text Transmission Bar */}
      <form onSubmit={sendText} className="surface-panel flex items-center gap-2 p-2.5">
        <input
          type="text"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder="Type text or special characters..."
          className="min-h-[44px] flex-1 bg-transparent px-2 text-sm text-[#F2F5F3] outline-none placeholder:text-[#64726C]"
        />
        <button
          type="submit"
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500 text-[#06120D] active:bg-emerald-600"
          aria-label="Send text"
        >
          <Send className="h-4.5 w-4.5" />
        </button>
      </form>

      {/* Modifiers & Special Keys */}
      <div className="surface-panel space-y-2.5 p-3">
        <div className="grid grid-cols-4 gap-2">
          {MODIFIERS.map((mod) => {
            const active = activeMods.includes(mod);
            return (
              <button
                key={mod}
                type="button"
                onClick={() => toggleMod(mod)}
                className={`min-h-[42px] rounded-xl border text-xs font-semibold uppercase transition-colors ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                    : 'border-white/10 bg-[#181F1C] text-[#9BA8A2]'
                }`}
              >
                {mod}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-5 gap-2">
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
              className="min-h-[40px] rounded-xl border border-white/[0.08] bg-[#181F1C] text-xs font-medium text-[#F2F5F3] active:bg-[#26322D]"
            >
              {k.label}
            </button>
          ))}
        </div>

        {/* Arrow Keys */}
        <div className="grid grid-cols-4 gap-2">
          {(['left', 'up', 'down', 'right'] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => pressKey(dir)}
              className="min-h-[40px] rounded-xl border border-white/[0.08] bg-[#181F1C] text-xs font-medium text-[#F2F5F3] capitalize active:bg-[#26322D]"
            >
              {dir}
            </button>
          ))}
        </div>
      </div>

      {/* Full QWERTY Touch Keyboard */}
      <div className="surface-panel space-y-2 p-2.5">
        {QWERTY_ROWS.map((row, idx) => (
          <div key={idx} className="flex justify-center gap-1">
            {row.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => pressKey(ch)}
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-white/[0.06] bg-[#181F1C] text-sm font-medium text-[#F2F5F3] uppercase active:bg-emerald-500/20 active:text-emerald-300"
              >
                {ch}
              </button>
            ))}
          </div>
        ))}
        <div className="grid grid-cols-5 gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => pressKey('backspace')}
            className="flex min-h-[44px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#181F1C] text-[#F2F5F3] active:bg-[#26322D]"
            aria-label="Backspace"
          >
            <Delete className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => pressKey('space')}
            className="col-span-3 flex min-h-[44px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#181F1C] text-xs font-medium text-[#9BA8A2] active:bg-[#26322D]"
          >
            Space
          </button>
          <button
            type="button"
            onClick={() => pressKey('enter')}
            className="flex min-h-[44px] items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300 active:bg-emerald-500/30"
            aria-label="Enter"
          >
            <CornerDownLeft className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Shortcuts & Custom Macros */}
      <div className="surface-panel space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wider text-[#9BA8A2] uppercase">Shortcuts & Macros</h2>
          <button
            type="button"
            onClick={() => setShowMacroForm((s) => !s)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Macro</span>
          </button>
        </div>

        {showMacroForm && (
          <form onSubmit={addMacro} className="space-y-2 rounded-xl border border-white/10 bg-[#0A0D0C] p-3">
            <input
              type="text"
              value={newMacroLabel}
              onChange={(e) => setNewMacroLabel(e.target.value)}
              placeholder="Button label (e.g. Email Signature)"
              className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#111614] px-3 text-xs text-[#F2F5F3] outline-none"
              required
            />
            <input
              type="text"
              value={newMacroText}
              onChange={(e) => setNewMacroText(e.target.value)}
              placeholder="Text to transmit"
              className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#111614] px-3 text-xs text-[#F2F5F3] outline-none"
              required
            />
            <button
              type="submit"
              className="min-h-[38px] w-full rounded-lg bg-emerald-500 text-xs font-semibold text-[#06120D]"
            >
              Save Macro
            </button>
          </form>
        )}

        <div className="grid grid-cols-3 gap-2">
          {macros.map((m) => (
            <div key={m.id} className="group relative flex">
              <button
                type="button"
                onClick={() => runMacro(m)}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#181F1C] px-2 text-xs font-medium text-[#F2F5F3] active:bg-emerald-500/20"
              >
                <Play className="h-3 w-3 text-emerald-400" />
                <span className="truncate">{m.label}</span>
              </button>
              {m.id.startsWith('m_') && (
                <button
                  type="button"
                  onClick={() => deleteMacro(m.id)}
                  className="absolute -top-1.5 -right-1.5 rounded-full bg-[#0A0D0C] p-1 text-zinc-400 hover:text-red-400"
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
