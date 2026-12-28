import React, { useEffect, useState } from 'react';
import { SulatLogo } from './SulatLogo.jsx';

/**
 * Authentic iOS-style animated app launch splash screen.
 * Scales the Minimal Quill Curve app icon with an Apple spring curve,
 * draws a subtle calligraphic ink rule, reveals the wordmark, and dissolves cleanly.
 */
export function LaunchSplash({ onDone }) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const exitTimer = setTimeout(() => setExiting(true), 1150);
    const doneTimer = setTimeout(() => onDone?.(), 1580);
    return () => {
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
    };
  }, [onDone]);

  return (
    <div
      className={`ios-launch-splash ${exiting ? 'exiting' : ''}`}
      onClick={() => {
        setExiting(true);
        setTimeout(() => onDone?.(), 220);
      }}
      role="presentation"
    >
      <div className="ios-splash-inner">
        <div className="ios-splash-icon">
          <SulatLogo size={76} />
        </div>
        <div className="ios-splash-title">Sulat</div>
        <svg
          className="ios-splash-stroke"
          width="112"
          height="14"
          viewBox="0 0 112 14"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 9C28 6.5 58 6.5 108 8.5"
            stroke="#111111"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
        <div className="ios-splash-sub">Handwriting &amp; Ruled Paper Studio</div>
      </div>
    </div>
  );
}
