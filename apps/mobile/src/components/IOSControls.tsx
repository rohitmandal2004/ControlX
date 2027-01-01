import React from 'react';

interface IOSSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}

export const IOSSwitch: React.FC<IOSSwitchProps> = ({ checked, onChange, ariaLabel }) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className="ios-switch"
    >
      <span className="ios-switch-thumb" />
    </button>
  );
};

interface IOSControlSliderProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
  icon: React.ReactNode;
  label: string;
  valueLabel: string;
  fillClassName?: string;
}

export const IOSControlSlider: React.FC<IOSControlSliderProps> = ({
  value,
  min = 0,
  max = 100,
  onChange,
  onCommit,
  icon,
  label,
  valueLabel,
  fillClassName = 'bg-white',
}) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  const calcValue = (el: HTMLDivElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(min + ratio * (max - min));
  };

  return (
    <div
      role="slider"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const next = calcValue(e.currentTarget, e.clientX);
        if (next !== value) onChange(next);
      }}
      onPointerMove={(e) => {
        if (e.buttons === 0 && e.pressure === 0) return;
        const next = calcValue(e.currentTarget, e.clientX);
        if (next !== value) onChange(next);
      }}
      onPointerUp={(e) => {
        const next = calcValue(e.currentTarget, e.clientX);
        onCommit?.(next);
      }}
      className="ios-cc-slider cursor-pointer"
    >
      <div
        className={`pointer-events-none absolute inset-y-0 left-0 ${fillClassName}`}
        style={{ width: `${pct}%` }}
      />
      <div className="pointer-events-none relative z-10 flex h-full items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          <span className={pct > 18 ? 'text-black/85' : 'text-white/90'}>{icon}</span>
          <span className={`text-[13px] font-semibold ${pct > 36 ? 'text-black/85' : 'text-white'}`}>
            {label}
          </span>
        </div>
        <span
          className={`font-mono-num text-[13px] font-semibold ${
            pct > 84 ? 'text-black/85' : 'text-white/85'
          }`}
        >
          {valueLabel}
        </span>
      </div>
    </div>
  );
};
