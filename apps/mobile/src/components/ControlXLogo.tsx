import React from 'react';

interface ControlXLogoProps {
  className?: string;
}

export const ControlXLogo: React.FC<ControlXLogoProps> = ({ className = 'h-11 w-11' }) => {
  return (
    <img
      src="/icon-512.png?v=3"
      alt="Click-It"
      draggable={false}
      className={`${className} rounded-[22%] object-cover select-none`}
    />
  );
};
