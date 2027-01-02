import React, { useId } from 'react';

interface ControlXLogoProps {
  className?: string;
}

export const ControlXLogo: React.FC<ControlXLogoProps> = ({ className = 'h-11 w-11' }) => {
  const uid = useId().replace(/:/g, '');
  const bgGrad = `${uid}-bg`;
  const rimGrad = `${uid}-rim`;
  const frameGrad = `${uid}-frame`;
  const screenGrad = `${uid}-screen`;
  const glossGrad = `${uid}-gloss`;
  const standGrad = `${uid}-stand`;
  const cursorGrad = `${uid}-cursor`;
  const cursorShadow = `${uid}-cshadow`;
  const screenShadow = `${uid}-sshadow`;
  const screenClip = `${uid}-sclip`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        {/* Anodized obsidian squircle surface */}
        <linearGradient id={bgGrad} x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#26262A" />
          <stop offset="50%" stopColor="#161619" />
          <stop offset="100%" stopColor="#0C0C0E" />
        </linearGradient>

        {/* Subtle top-lit metallic rim */}
        <linearGradient id={rimGrad} x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.26" />
          <stop offset="30%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.03" />
        </linearGradient>

        {/* Precision thin titanium display chassis */}
        <linearGradient id={frameGrad} x1="32" y1="11" x2="32" y2="41" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E5E5EA" />
          <stop offset="50%" stopColor="#B8B8BE" />
          <stop offset="100%" stopColor="#7C7C82" />
        </linearGradient>

        {/* Authentic Apple sapphire glass display */}
        <linearGradient id={screenGrad} x1="12" y1="12" x2="52" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#42AEFF" />
          <stop offset="48%" stopColor="#0A84FF" />
          <stop offset="100%" stopColor="#0052CC" />
        </linearGradient>

        {/* Soft diagonal glass reflection */}
        <linearGradient id={glossGrad} x1="11" y1="12" x2="35" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.05" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        {/* Machined aluminum stand */}
        <linearGradient id={standGrad} x1="32" y1="41" x2="32" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#98989D" />
          <stop offset="100%" stopColor="#5A5A5F" />
        </linearGradient>

        {/* Satin white precision cursor */}
        <linearGradient id={cursorGrad} x1="36" y1="26" x2="48" y2="51" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E5E5EA" />
        </linearGradient>

        {/* Soft depth shadow under display */}
        <filter id={screenShadow} x="5" y="9" width="54" height="38" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#000000" floodOpacity="0.45" />
        </filter>

        {/* Crisp elevation shadow under sculpted cursor */}
        <filter id={cursorShadow} x="29" y="22" width="28" height="35" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feDropShadow dx="0" dy="2.2" stdDeviation="2.4" floodColor="#000000" floodOpacity="0.52" />
        </filter>

        <clipPath id={screenClip}>
          <rect x="11.2" y="13.2" width="41.6" height="25.6" rx="3.8" />
        </clipPath>
      </defs>

      {/* Outer iOS Squircle */}
      <rect x="2" y="2" width="60" height="60" rx="14.5" fill={`url(#${bgGrad})`} />
      <rect x="2.6" y="2.6" width="58.8" height="58.8" rx="13.9" stroke={`url(#${rimGrad})`} strokeWidth="1.15" />

      {/* Minimal Studio Display Stand */}
      <path d="M29.4 40.5H34.6L35.4 46.8H28.6L29.4 40.5Z" fill={`url(#${standGrad})`} />
      <rect x="23" y="46.4" width="18" height="2.2" rx="1.1" fill="#A1A1A6" />

      {/* Display Chassis — thin modern bezel */}
      <g filter={`url(#${screenShadow})`}>
        <rect x="9.5" y="11.5" width="45" height="29" rx="5.4" fill={`url(#${frameGrad})`} />
        <rect x="10.6" y="12.6" width="42.8" height="26.8" rx="4.4" fill="#0B1320" />
      </g>

      {/* Luminous Display Glass & Concentric Tap Ripples */}
      <g clipPath={`url(#${screenClip})`}>
        <rect x="11.2" y="13.2" width="41.6" height="25.6" rx="3.8" fill={`url(#${screenGrad})`} />
        {/* Subtle diagonal glass sheen */}
        <path d="M11.2 13.2H37.5L22.5 38.8H11.2V13.2Z" fill={`url(#${glossGrad})`} />
        {/* Concentric touch/wireless ripples centered at cursor tip (36, 27) */}
        <circle cx="36" cy="27" r="2.1" fill="#FFFFFF" fillOpacity="0.9" />
        <circle cx="36" cy="27" r="5.8" stroke="#FFFFFF" strokeOpacity="0.62" strokeWidth="1.35" />
        <circle cx="36" cy="27" r="10.5" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="1.2" />
        <circle cx="36" cy="27" r="15.5" stroke="#FFFFFF" strokeOpacity="0.11" strokeWidth="1" />
        {/* Soft inner top-edge glass bevel */}
        <rect x="11.6" y="13.6" width="40.8" height="24.8" rx="3.4" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="0.8" />
      </g>

      {/* Refined Apple-style Precision Cursor */}
      <g filter={`url(#${cursorShadow})`}>
        <path
          d="M36.3 27.6C36.3 26.85 37.18 26.44 37.76 26.92L50.4 37.4C51.02 37.92 50.73 38.94 49.93 39.04L44.2 39.78L47.25 46.05C47.54 46.64 47.3 47.36 46.7 47.65L44.65 48.65C44.06 48.94 43.34 48.7 43.05 48.1L40.02 41.9L37.3 44.62C36.76 45.16 35.84 44.78 35.84 44.02L36.3 27.6Z"
          fill={`url(#${cursorGrad})`}
          stroke="#0A1220"
          strokeOpacity="0.72"
          strokeWidth="0.85"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
};
