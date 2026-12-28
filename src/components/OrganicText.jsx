import React from 'react';
import { computeCharTransform } from '../lib/printEngine.js';

/**
 * Reusable organic handwriting text renderer used across ALL paper surfaces
 * (Notes Studio body, inline headers, draggable callouts, Font Studio preview,
 * and Printer Calibration test lines) so inputted letters NEVER render mechanically identical.
 */
export function OrganicText({ text, lineIndex = 0, note = {}, pxPerMm = 2.6 }) {
  if (!text) return '\u00A0';
  const tokens = String(text).split(/(\s+)/);
  let charCursor = 0;

  return tokens.map((tok, wIdx) => {
    if (/^\s+$/.test(tok)) {
      charCursor += tok.length;
      return <React.Fragment key={wIdx}>{tok.replace(/ /g, '\u00A0')}</React.Fragment>;
    }
    const chars = Array.from(tok);
    return (
      <span key={wIdx} style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>
        {chars.map((ch, cIdx) => {
          const prevCh = cIdx > 0 ? chars[cIdx - 1] : '';
          const t = computeCharTransform(lineIndex, charCursor++, note, ch, prevCh);
          const dyPx = t.dyMm * pxPerMm;
          return (
            <span
              key={cIdx}
              style={{
                display: 'inline-block',
                marginRight: `${t.kernEm}em`,
                transform: `translateY(${dyPx.toFixed(2)}px) rotate(${t.rotDeg.toFixed(2)}deg) skewX(${t.skewDeg.toFixed(1)}deg) scale(${t.scale.toFixed(3)})`,
                transformOrigin: 'bottom center',
                opacity: t.opacity.toFixed(2)
              }}
            >
              {ch}
            </span>
          );
        })}
      </span>
    );
  });
}
