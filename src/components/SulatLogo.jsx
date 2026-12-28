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
      {/* Apple HIG monochrome squircle */}
      <rect width="64" height="64" rx="16" fill="#111111" />
      <rect
        x="0.5"
        y="0.5"
        width="63"
        height="63"
        rx="15.5"
        stroke="#FFFFFF"
        strokeOpacity="0.12"
      />
      {/* Option 6: Minimal Quill Curve tapering to ink drop */}
      <path
        d="M47 13C35 14 24 23 19 37L16.5 47.5L27 45C40 40 48 28 47 13Z"
        fill="#FFFFFF"
      />
      <path
        d="M16.5 47.5L43 18"
        stroke="#111111"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M34 27L42 26"
        stroke="#111111"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="15" cy="50.5" r="2.2" fill="#FFFFFF" opacity="0.55" />
    </svg>
  );
}
