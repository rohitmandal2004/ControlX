import React from 'react';

interface ControlXLogoProps {
  className?: string;
}

export const ControlXLogo: React.FC<ControlXLogoProps> = ({ className = 'h-9 w-9' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect x="2" y="2" width="60" height="60" rx="15" fill="#1C1C1E" stroke="#3A3A3C" strokeWidth="2" />
    {/* Desktop screen */}
    <rect x="11" y="13" width="38" height="26" rx="4.5" fill="#0A84FF" fillOpacity="0.14" stroke="#E5E5EA" strokeWidth="2.6" />
    {/* Monitor stand */}
    <path d="M24 44H35" stroke="#8E8E93" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M29.5 39V44" stroke="#8E8E93" strokeWidth="2.6" strokeLinecap="round" />
    {/* Click burst rays around pointer tip */}
    <path d="M35 19V23.2" stroke="#0A84FF" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M27.2 21.6L30.2 24.6" stroke="#0A84FF" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M25.2 29.2H29.4" stroke="#0A84FF" strokeWidth="2.6" strokeLinecap="round" />
    {/* Mouse pointer arrow clicking desktop */}
    <path
      d="M35 28.5L35 49.5L40.4 44.3L44.2 51.8L48 49.9L44.3 42.6L51 42L35 28.5Z"
      fill="#FFFFFF"
      stroke="#1C1C1E"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />
  </svg>
);
