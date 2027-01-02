import React, { useEffect, useRef, useState } from 'react';
import { Send, Delete, CornerDownLeft, Plus, Trash2, Play, Zap, Mic, MicOff } from 'lucide-react';
import { useControlX } from '../contexts/ControlXContext';
import { useHaptics } from '../hooks/useHaptics';
import { IOSSegmentedControl } from '../components/IOSControls';

interface CustomMacro {
  id: string;
  label: string;
  text?: string;
  keys?: string[];
}

const MACRO_STORAGE_KEY = 'controlx.macros.v1';

const DEFAULT_WIN_MACROS: CustomMacro[] = [
  { id: 'copy', label: 'Copy', keys: ['ctrl', 'c'] },
  { id: 'paste', label: 'Paste', keys: ['ctrl', 'v'] },
  { id: 'undo', label: 'Undo', keys: ['ctrl', 'z'] },
  { id: 'alttab', label: 'Alt+Tab', keys: ['alt', 'tab'] },
  { id: 'desktop', label: 'Desktop', keys: ['win', 'd'] },
  { id: 'find', label: 'Find', keys: ['ctrl', 'f'] },
];

const DEFAULT_MAC_MACROS: CustomMacro[] = [
  { id: 'copy', label: '⌘ Copy', keys: ['cmd', 'c'] },
  { id: 'paste', label: '⌘ Paste', keys: ['cmd', 'v'] },
  { id: 'undo', label: '⌘ Undo', keys: ['cmd', 'z'] },
  { id: 'alttab', label: '⌘+Tab', keys: ['cmd', 'tab'] },
  { id: 'desktop', label: 'Spotlight', keys: ['cmd', 'space'] },
  { id: 'find', label: '⌘ Find', keys: ['cmd', 'f'] },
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

export const KeyboardPage: React.FC = () => {
  const { sendCommand, touchpadPrefs, isMacHost } = useControlX();
  const haptic = useHaptics(touchpadPrefs.haptics);

  const modifiers = isMacHost
    ? [
        { key: 'cmd', label: '⌘ Cmd' },
        { key: 'option', label: '⌥ Opt' },
        { key: 'ctrl', label: '⌃ Ctrl' },
        { key: 'shift', label: '⇧ Shift' },
      ]
    : [
        { key: 'ctrl', label: 'Ctrl' },
        { key: 'alt', label: 'Alt' },
        { key: 'shift', label: 'Shift' },
        { key: 'win', label: 'Win' },
      ];

  const [textInput, setTextInput] = useState('');
  const [liveMode, setLiveMode] = useState(true);
  const [padMode, setPadMode] = useState<'qwerty' | 'numpad'>('qwerty');
  const [showFnRow, setShowFnRow] = useState(false);
  const [activeMods, setActiveMods] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const [customMacros, setCustomMacros] = useState<CustomMacro[]>(() => {
    try {
      const saved = localStorage.getItem(MACRO_STORAGE_KEY);
      if (!saved) return [];
      const parsed: CustomMacro[] = JSON.parse(saved);
      const defaultIds = new Set(['copy', 'paste', 'undo', 'alttab', 'desktop', 'find']);
      return parsed.filter((m) => !defaultIds.has(m.id));
    } catch {
      return [];
    }
  });
  const macros = [...(isMacHost ? DEFAULT_MAC_MACROS : DEFAULT_WIN_MACROS), ...customMacros];

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const toggleVoiceDictation = () => {
    if (listening) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setListening(false);
      return;
    }
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNote('Voice dictation is not supported in this browser.');
      return;
    }
    setVoiceNote(null);
    haptic(12);
    try {
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = navigator.language || 'en-US';
      rec.onresult = (ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => {
        const spoken = ev.results?.[0]?.[0]?.transcript?.trim();
        if (spoken) {
          sendCommand('keyboard.text', { text: `${spoken} ` }).catch(() => {});
          setVoiceNote(`Dictated: "${spoken}"`);
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNote('Could not capture voice. Check microphone permission.');
      };
      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNote('Could not start voice dictation.');
    }
  };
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
      ...customMacros,
      { id: `m_${Date.now()}`, label: newMacroLabel.trim().slice(0, 20), text: newMacroText },
    ];
    setCustomMacros(next);
    localStorage.setItem(MACRO_STORAGE_KEY, JSON.stringify(next));
    setNewMacroLabel('');
    setNewMacroText('');
    setShowMacroForm(false);
  };

  const deleteMacro = (id: string) => {
    const next = customMacros.filter((m) => m.id !== id);
    setCustomMacros(next);
    localStorage.setItem(MACRO_STORAGE_KEY, JSON.stringify(next));
  };

  return (
    <div className="space-y-3.5">
      {/* Native Phone Keyboard Bar + Voice Dictation */}
      <form onSubmit={sendText} className="ios-card p-2">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={textInput}
            onChange={handleNativeInputChange}
            onKeyDown={handleNativeKeyDown}
            autoComplete="off"
            autoCorrect="off"
            placeholder={liveMode ? 'Tap to type or dictate...' : 'Type text then tap Send...'}
            className="min-h-[42px] min-w-0 flex-1 bg-transparent px-3 text-[15px] text-white outline-none placeholder:text-white/38"
          />
          <button
            type="button"
            onClick={toggleVoiceDictation}
            className={`ios-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
              listening ? 'bg-[#FF453A] text-white' : 'ios-glass-pill text-white/80'
            }`}
            aria-label={listening ? 'Stop voice dictation' : 'Voice dictation to laptop'}
            title="Speak to type on laptop"
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setLiveMode((m) => !m)}
            className={`ios-press inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-semibold ${
              liveMode ? 'bg-[#0A84FF]/18 text-[#0A84FF]' : 'bg-[#2C2C2E] text-white/65'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>{liveMode ? 'Live' : 'Batch'}</span>
          </button>
          {!liveMode && (
            <button
              type="submit"
              className="ios-btn-primary ios-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              aria-label="Send text"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
        {voiceNote && (
          <div className="px-3 pb-1 pt-1 text-[11.5px] text-[#64D2FF]">{voiceNote}</div>
        )}
      </form>

      {/* Modifiers & Function Keys */}
      <div className="ios-card space-y-2 p-2.5">
        <div className="grid grid-cols-4 gap-1.5">
          {modifiers.map((mod) => {
            const active = activeMods.includes(mod.key);
            return (
              <button
                key={mod.key}
                type="button"
                onClick={() => toggleMod(mod.key)}
                className={`ios-press flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] text-[12px] font-semibold ${
                  active ? 'ios-btn-primary' : 'ios-keycap-secondary text-white/85'
                }`}
              >
                {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                <span>{mod.label}</span>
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
              className="ios-keycap-secondary ios-press min-h-[36px] rounded-[9px] text-[12px] font-medium text-white"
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
              className="ios-keycap-secondary ios-press min-h-[36px] rounded-[9px] text-[12px] font-medium text-white capitalize"
            >
              {dir}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowFnRow((v) => !v)}
            className={`ios-press min-h-[36px] rounded-[9px] text-[12px] font-semibold ${
              showFnRow ? 'ios-btn-primary' : 'ios-keycap-secondary text-white/78'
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
                className="ios-keycap ios-press min-h-[34px] rounded-[8px] text-[11px] font-semibold text-white uppercase"
              >
                {fnKey}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Sculpted iOS Dark Keycap QWERTY / Numpad */}
      <div className="ios-card space-y-2.5 p-2.5">
        <IOSSegmentedControl
          size="sm"
          value={padMode}
          onChange={setPadMode}
          options={[
            { id: 'qwerty', label: 'ABC Keyboard' },
            { id: 'numpad', label: '123 Numpad' },
          ]}
        />

        {padMode === 'qwerty' ? (
          <div className="space-y-1.5">
            {QWERTY_ROWS.map((row, idx) => (
              <div key={idx} className="flex justify-center gap-1.5">
                {row.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => pressKey(ch)}
                    className="ios-keycap ios-press-strong flex min-h-[43px] flex-1 items-center justify-center rounded-[8px] text-[15.5px] font-medium text-white uppercase active:bg-[#0A84FF]"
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
                      className={`font-mono-num ios-press-strong flex min-h-[48px] items-center justify-center rounded-[10px] text-[18px] font-semibold active:bg-[#0A84FF] active:text-white ${
                        isOp ? 'ios-keycap-secondary text-[#0A84FF]' : 'ios-keycap text-white'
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
            className="ios-keycap-secondary ios-press flex min-h-[43px] items-center justify-center rounded-[8px] text-white"
            aria-label="Backspace"
          >
            <Delete className="h-4.5 w-4.5" />
          </button>
          <button
            type="button"
            onClick={() => pressKey(padMode === 'numpad' ? 'tab' : 'space')}
            className="ios-keycap ios-press col-span-3 flex min-h-[43px] items-center justify-center rounded-[8px] text-[13.5px] font-medium text-white/85"
          >
            {padMode === 'numpad' ? 'Tab' : 'space'}
          </button>
          <button
            type="button"
            onClick={() => pressKey('enter')}
            className="ios-btn-primary ios-press flex min-h-[43px] items-center justify-center rounded-[8px]"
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
            className="ios-press inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#0A84FF]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </div>

        {showMacroForm && (
          <form onSubmit={addMacro} className="space-y-2 rounded-[14px] bg-[#262629] p-3">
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
              className="ios-btn-primary ios-press min-h-[38px] w-full rounded-[10px] text-xs font-semibold"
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
                className="ios-keycap-secondary ios-press flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-[12px] px-2 text-[12.5px] font-semibold text-white"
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
