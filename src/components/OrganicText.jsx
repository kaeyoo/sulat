import React from 'react';
import { computeCharTransform, computeWordTransform } from '../lib/printEngine.js';

function areOrganicPropsEqual(prev, next) {
  if (
    prev.text !== next.text ||
    prev.lineIndex !== next.lineIndex ||
    prev.pxPerMm !== next.pxPerMm ||
    prev.inkColor !== next.inkColor
  ) {
    return false;
  }
  const pv = prev.variantFamilies || [];
  const nv = next.variantFamilies || [];
  if (pv.length !== nv.length || pv[0] !== nv[0]) return false;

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
 * Strictly memoized organic handwriting renderer with:
 * - True multi-variant glyph shape switching (4 non-linearly warped font faces per custom font)
 * - Anti-repetition per character across the line (never draws the same letter shape twice in a row)
 * - Word-level organic baseline settle, subtle slope, and uneven word spacing
 * - Independent per-letter height, width, rotation, slant, baseline bounce, and pen ink pressure
 */
export const OrganicText = React.memo(function OrganicText({
  text,
  lineIndex = 0,
  note = {},
  pxPerMm = 2.6,
  variantFamilies = [],
  inkColor = '#111111'
}) {
  if (!text) return '\u00A0';
  const tokens = String(text).split(/(\s+)/);
  let charCursor = 0;
  let wordIndex = 0;
  const lastVariantByChar = new Map();
  const hasVariants = Array.isArray(variantFamilies) && variantFamilies.length > 1;
  const textDecoration =
    [note.textUnderline ? 'underline' : '', note.textStrike ? 'line-through' : '']
      .filter(Boolean)
      .join(' ') || 'none';

  return tokens.map((tok, tIdx) => {
    if (/^\s+$/.test(tok)) {
      charCursor += tok.length;
      const wGap = computeWordTransform(lineIndex, wordIndex, note).wordGapExtraEm;
      return (
        <span
          key={tIdx}
          style={{
            display: 'inline-block',
            marginRight: `${wGap}em`
          }}
        >
          {tok.replace(/ /g, '\u00A0')}
        </span>
      );
    }

    const wIdx = wordIndex++;
    const wTrans = computeWordTransform(lineIndex, wIdx, note);
    const chars = Array.from(tok);
    const wordLen = Math.max(1, chars.length - 1);

    return (
      <span
        key={tIdx}
        style={{
          display: 'inline-block',
          whiteSpace: 'nowrap',
          textDecoration
        }}
      >
        {chars.map((ch, cIdx) => {
          const prevCh = cIdx > 0 ? chars[cIdx - 1] : '';
          const nextCh = cIdx < chars.length - 1 ? chars[cIdx + 1] : '';
          const key = ch.toLowerCase();
          const lastVar = lastVariantByChar.has(key) ? lastVariantByChar.get(key) : -1;
          const t = computeCharTransform(
            lineIndex,
            charCursor++,
            note,
            ch,
            prevCh,
            nextCh,
            lastVar
          );
          lastVariantByChar.set(key, t.variantIdx);

          const progress = cIdx / wordLen - 0.5;
          const totalDyMm = wTrans.wordDyMm + progress * wTrans.wordSlopeMm + t.dyMm;
          const dyPx = totalDyMm * pxPerMm;
          const sx = t.scaleX * wTrans.wordScale;
          const sy = t.scaleY * wTrans.wordScale;
          const variantFont = hasVariants
            ? `'${variantFamilies[t.variantIdx % variantFamilies.length]}', '${variantFamilies[0]}', cursive`
            : undefined;
          const shadow =
            t.inkBleedPx > 0.08
              ? `0 0 ${t.inkBleedPx.toFixed(2)}px ${inkColor}`
              : undefined;

          return (
            <span
              key={cIdx}
              style={{
                display: 'inline-block',
                fontFamily: variantFont,
                fontWeight: t.fontWeight,
                marginRight: `${t.kernEm}em`,
                transform: `translateY(${dyPx.toFixed(2)}px) rotate(${t.rotDeg.toFixed(2)}deg) skewX(${t.skewDeg.toFixed(1)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
                transformOrigin: 'bottom center',
                opacity: t.opacity.toFixed(2),
                textShadow: shadow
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
