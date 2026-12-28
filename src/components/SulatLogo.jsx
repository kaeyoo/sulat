import React from 'react';

export function SulatLogo({ size = 34 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Apple HIG continuous monochrome app icon squircle */}
      <rect x="4" y="4" width="56" height="56" rx="15" fill="#111111" />
      <rect
        x="5"
        y="5"
        width="54"
        height="54"
        rx="14"
        stroke="#FFFFFF"
        strokeOpacity="0.14"
        strokeWidth="1"
      />
      {/* Crisp white fountain-pen nib mark */}
      <path d="M32 14L43 33.5L37.5 46H26.5L21 33.5L32 14Z" fill="#FFFFFF" />
      <path d="M32 15.5V31.5" stroke="#111111" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="32" cy="33.5" r="2.7" fill="#111111" />
      <rect x="26.5" y="47.5" width="11" height="2.8" rx="1.4" fill="#AEAEB2" />
    </svg>
  );
}
