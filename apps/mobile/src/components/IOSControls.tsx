import React, { useState } from 'react';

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

interface IOSSegmentedOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
}

interface IOSSegmentedControlProps<T extends string> {
  options: Array<IOSSegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  size?: 'sm' | 'md';
}

export function IOSSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
}: IOSSegmentedControlProps<T>) {
  const heightCls = size === 'sm' ? 'min-h-[32px] text-[12px]' : 'min-h-[36px] text-[13px]';
  return (
    <div
      className="ios-segmented grid"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      role="tablist"
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`flex items-center justify-center gap-1.5 rounded-[8.5px] font-semibold tracking-[-0.01em] transition-colors duration-150 ${heightCls} ${
              active ? 'ios-segmented-active' : 'text-white/55 hover:text-white/75'
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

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
  const [dragging, setDragging] = useState(false);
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
      data-dragging={dragging ? 'true' : 'false'}
      onPointerDown={(e) => {
        setDragging(true);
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
        setDragging(false);
        const next = calcValue(e.currentTarget, e.clientX);
        onCommit?.(next);
      }}
      onPointerCancel={() => setDragging(false)}
      className="ios-cc-slider cursor-pointer"
    >
      <div
        className={`pointer-events-none absolute inset-y-0 left-0 ${fillClassName}`}
        style={{ width: `${pct}%` }}
      />
      <div className="pointer-events-none relative z-10 flex h-full items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          <span className={`transition-colors duration-100 ${pct > 16 ? 'text-black/85' : 'text-white/90'}`}>
            {icon}
          </span>
          <span
            className={`text-[14px] font-semibold tracking-[-0.015em] transition-colors duration-100 ${
              pct > 34 ? 'text-black/85' : 'text-white'
            }`}
          >
            {label}
          </span>
        </div>
        <span
          className={`font-mono-num text-[13.5px] font-semibold transition-colors duration-100 ${
            pct > 82 ? 'text-black/85' : 'text-white/85'
          }`}
        >
          {valueLabel}
        </span>
      </div>
    </div>
  );
};
