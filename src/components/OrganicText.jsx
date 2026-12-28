import React from 'react';
import { computeCharTransform } from '../lib/printEngine.js';

function areOrganicPropsEqual(prev, next) {
  if (
    prev.text !== next.text ||
    prev.lineIndex !== next.lineIndex ||
    prev.pxPerMm !== next.pxPerMm
  ) {
    return false;
  }
  const pn = prev.note || {};
  const nn = next.note || {};
  return (
    pn.letterSkew === nn.letterSkew &&
    pn.sizeVariance === nn.sizeVariance &&
    pn.jitter === nn.jitter &&
    pn.slantVariance === nn.slantVariance &&
    pn.pressureVariance === nn.pressureVariance &&
    pn.charSpacing === nn.charSpacing &&
    Boolean(pn.textUnderline) === Boolean(nn.textUnderline) &&
    Boolean(pn.textStrike) === Boolean(nn.textStrike)
  );
}

/**
 * Strictly memoized organic handwriting text renderer.
 * Compares only visual typography primitives so unrelated Studio updates
 * (title edits, tool switches, canvas dragging, guides) skip 100% of re-renders.
 */
export const OrganicText = React.memo(function OrganicText({
  text,
  lineIndex = 0,
  note = {},
  pxPerMm = 2.6
}) {
  if (!text) return '\u00A0';
  const tokens = String(text).split(/(\s+)/);
  let charCursor = 0;
  const textDecoration =
    [note.textUnderline ? 'underline' : '', note.textStrike ? 'line-through' : '']
      .filter(Boolean)
      .join(' ') || 'none';

  return tokens.map((tok, wIdx) => {
    if (/^\s+$/.test(tok)) {
      charCursor += tok.length;
      return <React.Fragment key={wIdx}>{tok.replace(/ /g, '\u00A0')}</React.Fragment>;
    }
    const chars = Array.from(tok);
    return (
      <span
        key={wIdx}
        style={{
          display: 'inline-block',
          whiteSpace: 'nowrap',
          textDecoration
        }}
      >
        {chars.map((ch, cIdx) => {
          const prevCh = cIdx > 0 ? chars[cIdx - 1] : '';
          const nextCh = cIdx < chars.length - 1 ? chars[cIdx + 1] : '';
          const t = computeCharTransform(lineIndex, charCursor++, note, ch, prevCh, nextCh);
          const dyPx = t.dyMm * pxPerMm;
          return (
            <span
              key={cIdx}
              style={{
                display: 'inline-block',
                marginRight: `${t.kernEm}em`,
                transform: `translateY(${dyPx.toFixed(2)}px) rotate(${t.rotDeg.toFixed(2)}deg) skewX(${t.skewDeg.toFixed(1)}deg) scale(${t.scaleX.toFixed(3)}, ${t.scaleY.toFixed(3)})`,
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
}, areOrganicPropsEqual);
