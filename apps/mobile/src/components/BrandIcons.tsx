import React from 'react';
import { Calculator, FileText, FolderOpen, Activity, Music2, Laptop } from 'lucide-react';

interface IconProps {
  className?: string;
}

export const WindowsLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M2 3.5l8.8-1.2v8.6H2V3.5zm9.9-1.4L22 .7v10.2H11.9V2.1zM2 12.1h8.8v8.6L2 19.5v-7.4zm9.9 0H22v10.2l-10.1-1.4v-8.8z" />
  </svg>
);

export const AppleLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M16.37 12.63c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.19-1.72-1.35-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.63 1.1 8.8.73 1.06 1.6 2.25 2.75 2.21 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.71.71 2.87.69 1.19-.02 1.94-1.08 2.66-2.14.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.28-.88-2.3-3.57zM14.18 6.17c.61-.74 1.02-1.77.91-2.8-.88.04-1.95.59-2.58 1.33-.56.65-1.05 1.7-.92 2.71.98.08 1.98-.5 2.59-1.24z" />
  </svg>
);

export const AndroidLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" fill="#3DDC84" className={className} aria-hidden="true">
    <path d="M17.6 9.48l1.84-3.18a.44.44 0 0 0-.16-.6.44.44 0 0 0-.6.16L16.82 9.1A11.35 11.35 0 0 0 12 8.05c-1.72 0-3.35.38-4.82 1.05L5.32 5.86a.44.44 0 0 0-.6-.16.44.44 0 0 0-.16.6L6.4 9.48C3.3 11.18 1.24 14.3 1 18h22c-.24-3.7-2.3-6.82-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
  </svg>
);

export const TailscaleLogo: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <circle cx="5" cy="5" r="2.2" opacity="0.35" />
    <circle cx="12" cy="5" r="2.2" opacity="0.35" />
    <circle cx="19" cy="5" r="2.2" opacity="0.35" />
    <circle cx="5" cy="12" r="2.2" />
    <circle cx="12" cy="12" r="2.2" />
    <circle cx="19" cy="12" r="2.2" />
    <circle cx="5" cy="19" r="2.2" opacity="0.35" />
    <circle cx="12" cy="19" r="2.2" />
    <circle cx="19" cy="19" r="2.2" opacity="0.35" />
  </svg>
);

export const ChromeLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#EA4335" />
    <path d="M12 12L20.66 7A10 10 0 0 1 12 22L12 12Z" fill="#FBBC05" />
    <path d="M12 12L12 22A10 10 0 0 1 3.34 7L12 12Z" fill="#34A853" />
    <circle cx="12" cy="12" r="4.6" fill="#FFFFFF" />
    <circle cx="12" cy="12" r="3.6" fill="#4285F4" />
  </svg>
);

export const EdgeLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="edge-g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#35C1F1" />
        <stop offset="55%" stopColor="#1B9CE2" />
        <stop offset="100%" stopColor="#0C59A4" />
      </linearGradient>
    </defs>
    <circle cx="12" cy="12" r="10" fill="url(#edge-g)" />
    <path d="M6.5 13.5c0-3.2 2.5-5.6 5.8-5.6 2.8 0 4.8 1.6 5.3 3.7H9.9c.3 1.7 1.7 2.8 3.6 2.8 1.5 0 2.7-.5 3.6-1.3l1.4 2c-1.3 1.3-3.1 2-5.2 2-4 0-6.8-2.6-6.8-3.6z" fill="#FFFFFF" />
  </svg>
);

export const FirefoxLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="ff-g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#FFBD4F" />
        <stop offset="50%" stopColor="#FF6611" />
        <stop offset="100%" stopColor="#E6166B" />
      </linearGradient>
    </defs>
    <circle cx="12" cy="12" r="10" fill="url(#ff-g)" />
    <circle cx="12.6" cy="12.8" r="4.8" fill="#5A33C7" />
    <path d="M16.5 6.8c2 1.6 3.1 4.2 2.5 7-1 4.3-5.2 6.8-9.3 5.5 2.4-.2 4.3-1.8 4.9-4.1.6-2.2-.3-4.6-2.1-5.8 1.5-.3 3.1-.1 4 1.1-.1-1.4-.5-2.6 0-3.7z" fill="#FFD56B" />
  </svg>
);

export const VSCodeLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M17.3 2.5L21.5 4.5v15l-4.2 2-9.5-7.4-3.7 2.8-1.6-.9v-8l1.6-.9 3.7 2.8 9.5-7.4zm0 4.6L11.1 12l6.2 4.9V7.1z" fill="#007ACC" />
    <path d="M17.3 2.5L21.5 4.5v15l-4.2 2V2.5z" fill="#1F9CF0" />
  </svg>
);

export const SpotifyLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#1DB954" />
    <path d="M7.3 9.7c3.1-.9 7.3-.7 9.9.9" fill="none" stroke="#000000" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M8.1 13c2.6-.7 6.1-.5 8.3.8" fill="none" stroke="#000000" strokeWidth="1.65" strokeLinecap="round" />
    <path d="M8.8 16c2.1-.5 4.9-.4 6.7.6" fill="none" stroke="#000000" strokeWidth="1.45" strokeLinecap="round" />
  </svg>
);

export const YouTubeLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="2" y="5" width="20" height="14" rx="4.2" fill="#FF0000" />
    <path d="M10 9.1l5.4 2.9L10 14.9V9.1z" fill="#FFFFFF" />
  </svg>
);

export const VlcLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M10.4 3h3.2l4.4 15.2H6L10.4 3z" fill="#FF8800" />
    <path d="M8.6 9.2h6.8l.9 3.1H7.7l.9-3.1z" fill="#FFFFFF" />
    <path d="M7 14.8h10l.7 2.4H6.3l.7-2.4z" fill="#FFFFFF" />
    <rect x="4" y="18" width="16" height="2.8" rx="1.2" fill="#FF8800" />
  </svg>
);

export const PowerPointLogo: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="13.5" cy="12" r="8" fill="#ED6C47" />
    <path d="M13.5 4a8 8 0 0 1 8 8h-8V4z" fill="#FF8F6B" />
    <rect x="3" y="6.5" width="11" height="11" rx="2.5" fill="#C43E1C" />
    <path d="M6.7 15V9h2.4c1.3 0 2.1.7 2.1 1.9 0 1.2-.8 2-2.2 2h-1V15H6.7zm1.3-3.1h.9c.6 0 1-.3 1-.9s-.4-.9-1-.9H8v1.8z" fill="#FFFFFF" />
  </svg>
);

export function renderHostOsLogo(os?: string | null, className = 'h-5 w-5'): React.ReactNode {
  const lower = (os || '').toLowerCase();
  if (lower.includes('darwin') || lower.includes('mac')) {
    return <AppleLogo className={className} />;
  }
  if (lower.includes('win')) {
    return <WindowsLogo className={className} />;
  }
  return <Laptop className={className} />;
}

export function renderAppBrandIcon(idOrName: string, className = 'h-5 w-5'): React.ReactNode {
  const key = (idOrName || '').toLowerCase();
  if (key.includes('chrome')) return <ChromeLogo className={className} />;
  if (key.includes('edge') || key.includes('safari')) return <EdgeLogo className={className} />;
  if (key.includes('firefox')) return <FirefoxLogo className={className} />;
  if (key.includes('vscode') || key.includes('code')) return <VSCodeLogo className={className} />;
  if (key.includes('spotify')) return <SpotifyLogo className={className} />;
  if (key.includes('youtube')) return <YouTubeLogo className={className} />;
  if (key.includes('vlc')) return <VlcLogo className={className} />;
  if (key.includes('powerpoint') || key.includes('keynote')) return <PowerPointLogo className={className} />;
  if (key.includes('calc')) return <Calculator className={`${className} text-[#FF9F0A]`} />;
  if (key.includes('notepad') || key.includes('textedit')) return <FileText className={`${className} text-[#64D2FF]`} />;
  if (key.includes('explorer') || key.includes('finder') || key.includes('files')) return <FolderOpen className={`${className} text-[#0A84FF]`} />;
  if (key.includes('taskmgr') || key.includes('activity')) return <Activity className={`${className} text-[#30D158]`} />;
  return <Music2 className={`${className} text-white`} />;
}
