import {
  TEMPLATE_CHARS,
  TEMPLATE_GRID,
  getCustomFontDataUrl,
  getCustomFontVariantFamilies,
  getCustomFontVariantDataUrls
} from './fontEngine.js';

/**
 * Deterministic PRNG per word/char index so handwriting humanization stays stable across renders & prints.
 */
export function seededUnit(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Compute how many lines fit on a physical page given the effective margins & ruling pitch.
 */
export function getLinesPerPage(calibration) {
  const printableHeight =
    calibration.paperHeightMm - calibration.marginTopMm - calibration.marginBottomMm;
  return Math.max(4, Math.floor(printableHeight / Math.max(4, calibration.lineSpacingMm)));
}

let measureCtx = null;
function getMeasureContext() {
  if (typeof document === 'undefined') return null;
  if (!measureCtx) {
    const c = document.createElement('canvas');
    measureCtx = c.getContext('2d');
  }
  return measureCtx;
}

/**
 * Measure and wrap note text cleanly onto physical ruled lines so text NEVER overflows the right margin!
 * Uses real browser Canvas text metrics scaled to physical millimeters with safety padding.
 */
export function paginateNoteLines(note, calibration, activeFont = null) {
  // Leave 4mm inside left/right boundaries so handwritten loops never touch or spill over margins
  const printableWidthMm = Math.max(
    36,
    calibration.paperWidthMm - calibration.marginLeftMm - calibration.marginRightMm - 5.5
  );
  const fontSizeMm = (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1);
  const wordSpacingScale = (note.wordSpacing || 100) / 100;

  const ctx = getMeasureContext();
  const fontFamily = activeFont?.isCustom
    ? `'${activeFont.cssFamily}', 'Kalam', cursive`
    : activeFont?.cssFamily || "'Kalam', cursive";

  // Measure using 10px = 1mm virtual scale for high precision
  const measureScale = 10;
  if (ctx) {
    ctx.font = `${(fontSizeMm * measureScale).toFixed(2)}px ${fontFamily}`;
  }

  const measureLineMm = (str) => {
    if (!str) return 0;
    if (ctx) {
      const basePx = ctx.measureText(str).width;
      const spaceCount = (str.match(/ /g) || []).length;
      const extraSpacePx = spaceCount * Math.max(0, wordSpacingScale - 1) * fontSizeMm * 0.26 * measureScale;
      // Slight 1.04 safety factor accounts for per-word jitter/rotation & browser font variance
      return ((basePx + extraSpacePx) / measureScale) * 1.04;
    }
    return str.length * fontSizeMm * 0.49 * wordSpacingScale;
  };

  const logicalLines = [];
  const paragraphs = (note.content || '').replace(/\r\n/g, '\n').split('\n');

  for (const para of paragraphs) {
    if (para.trim() === '') {
      logicalLines.push('');
      continue;
    }
    const leadingSpaces = para.match(/^\s+/)?.[0] || '';
    const words = para.trim().split(/\s+/);
    let current = leadingSpaces;

    for (const word of words) {
      const candidate = current.trim().length === 0 ? `${leadingSpaces}${word}` : `${current} ${word}`;
      if (measureLineMm(candidate) > printableWidthMm && current.trim().length > 0) {
        logicalLines.push(current);
        const isBullet = /^[-•*]\s/.test(para.trim());
        current = isBullet ? `  ${word}` : word;
      } else {
        current = candidate;
      }
    }
    if (current.length > 0) {
      logicalLines.push(current);
    }
  }

  const linesPerPage = getLinesPerPage(calibration);
  const pages = [];
  if (logicalLines.length === 0) {
    pages.push(['']);
  } else {
    for (let i = 0; i < logicalLines.length; i += linesPerPage) {
      pages.push(logicalLines.slice(i, i + linesPerPage));
    }
  }

  return { pages, linesPerPage, totalLines: logicalLines.length };
}

/**
 * Open a hidden iframe with exact millimeter @page rules and trigger browser print dialog.
 */
function triggerIframePrint(htmlString) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(htmlString);
  doc.close();

  const runPrint = () => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2500);
    }
  };

  if (iframe.contentWindow.document.fonts && iframe.contentWindow.document.fonts.ready) {
    iframe.contentWindow.document.fonts.ready.then(() => setTimeout(runPrint, 220));
  } else {
    setTimeout(runPrint, 450);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Avalanche 32-bit integer hash returning an uncorrelated [0, 1) float per independent channel.
 * Eliminates periodic sine waves and modulo-2 alternating patterns so every character is truly unique.
 */
function hashChannel(lineIndex, charIndex, code, prevCode, nextCode, channel) {
  let h = 0x811c9dc5 ^ (channel * 0x9e3779b1);
  h = Math.imul(h ^ (lineIndex + 17), 0x01000193);
  h = Math.imul(h ^ (charIndex + 31), 0x01000193);
  h = Math.imul(h ^ (code + 131), 0x01000193);
  h = Math.imul(h ^ (prevCode + 257), 0x01000193);
  h = Math.imul(h ^ (nextCode + 521), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Organic per-line left-margin wander so consecutive lines never start at the exact same pixel column.
 */
export function computeLineIndentMm(lineIndex, note = {}) {
  const jitterStrength = Math.max(0.22, (note.jitter ?? 44) / 100);
  const u =
    hashChannel(lineIndex, 0, 79, 13, 29, 21) +
    hashChannel(lineIndex, 1, 97, 19, 37, 22) -
    1;
  return Number((u * 1.35 * jitterStrength).toFixed(2));
}

/**
 * Word-level human flow: each word has its own tiny baseline settle, subtle upward/downward slope,
 * slight size breath, and uneven gap to the next word.
 */
export function computeWordTransform(lineIndex, wordIndex, note = {}) {
  const jitterStrength = Math.max(0.22, (note.jitter ?? 44) / 100);
  const sizeStrength = Math.max(0.24, (note.sizeVariance ?? 52) / 100);
  const bell = (a, b) =>
    hashChannel(lineIndex, wordIndex, 53, 17, 11, a) +
    hashChannel(lineIndex, wordIndex, 89, 23, 19, b) -
    1;

  const wordDyMm = bell(31, 32) * 0.42 * jitterStrength;
  const wordSlopeMm = bell(33, 34) * 0.44 * jitterStrength;
  const wordScale = Math.max(0.92, Math.min(1.08, 1 + bell(35, 36) * 0.08 * sizeStrength));
  const wordGapExtraEm = Number((bell(37, 38) * 0.14 * jitterStrength).toFixed(3));
  return { wordDyMm, wordSlopeMm, wordScale, wordGapExtraEm };
}

/**
 * Compute truly inconsistent, unmistakably human per-character handwriting transforms:
 * - Zero periodic waves and zero alternating big/small patterns
 * - Picks one of 4 non-linearly warped glyph variants (never repeating lastVariantForChar!)
 * - Strong independent horizontal (scaleX) & vertical (scaleY) glyph variation
 * - Distinct per-letter rotation, slant, baseline bounce, uneven kerning, ink pressure & ink bleed
 */
export function computeCharTransform(
  lineIndex,
  charIndex,
  note = {},
  char = '',
  prevChar = '',
  nextChar = '',
  lastVariantForChar = -1
) {
  const code = char ? char.charCodeAt(0) : 65;
  const prevCode = prevChar ? prevChar.charCodeAt(0) : 0;
  const nextCode = nextChar ? nextChar.charCodeAt(0) : 0;
  const isRepeat = Boolean(char && prevChar && char.toLowerCase() === prevChar.toLowerCase());

  // Independent uncorrelated draws per visual axis (each in [-1, 1])
  const bell = (chA, chB) =>
    hashChannel(lineIndex, charIndex, code, prevCode, nextCode, chA) +
    hashChannel(lineIndex, charIndex, code, prevCode, nextCode, chB) -
    1;

  const uDy = bell(1, 2);
  const uRot = bell(3, 4);
  const uSkew = bell(5, 6);
  const uScaleY = bell(7, 8);
  const uScaleX = bell(9, 10);
  const uKern = bell(11, 12);
  const uPress = hashChannel(lineIndex, charIndex, code, prevCode, nextCode, 13);
  const uRepeatSign = hashChannel(lineIndex, charIndex, code, prevCode, nextCode, 14) > 0.5 ? 1 : -1;
  const uVarRaw = Math.floor(hashChannel(lineIndex, charIndex, code, prevCode, nextCode, 15) * 4);
  const uWeight = hashChannel(lineIndex, charIndex, code, prevCode, nextCode, 16);

  // Guarantee consecutive occurrences of the same character on a line use a DIFFERENT glyph shape!
  let variantIdx = uVarRaw % 4;
  if (variantIdx === lastVariantForChar) {
    variantIdx = (variantIdx + 1 + (uRepeatSign > 0 ? 1 : 0)) % 4;
  }

  // Enforce a real human inconsistency floor so letters never look copy-pasted
  const jitterStrength = Math.max(0.24, (note.jitter ?? 44) / 100);
  const slantStrength = Math.max(0.26, (note.slantVariance ?? 42) / 100);
  const pressureStrength = Math.max(0.2, (note.pressureVariance ?? 36) / 100);
  const sizeStrength = Math.max(0.28, (note.sizeVariance ?? 52) / 100);
  const baseSkew = Number(note.letterSkew ?? -5);
  const baseCharSpacingEm = Number(note.charSpacing ?? 0);

  // Visible independent per-letter baseline bounce
  const dyMm =
    uDy * 0.92 * jitterStrength +
    (isRepeat ? uRepeatSign * 0.34 * Math.max(0.5, jitterStrength) : 0);

  // Visible independent per-letter rotation & slant
  const rotDeg =
    uRot * 6.8 * slantStrength + (isRepeat ? -uRepeatSign * 2.4 : 0);
  const skewDeg =
    baseSkew +
    uSkew * 9.2 * slantStrength +
    (isRepeat ? uRepeatSign * 3.2 : 0);

  // Visible independent height (scaleY) & width (scaleX) variation
  const repeatKickY = isRepeat ? uRepeatSign * 0.1 : 0;
  const repeatKickX = isRepeat ? -uRepeatSign * 0.085 : 0;
  const scaleY = Math.max(
    0.74,
    Math.min(1.28, 1 + uScaleY * 0.28 * sizeStrength + repeatKickY)
  );
  const scaleX = Math.max(
    0.76,
    Math.min(1.25, 1 + uScaleX * 0.22 * sizeStrength + repeatKickX)
  );
  const scale = (scaleX + scaleY) * 0.5;

  // Uneven natural letter kerning + user Character Spacing (Tracking)
  const kernEm = Number(
    (baseCharSpacingEm + uKern * 0.072 * Math.max(0.5, jitterStrength)).toFixed(3)
  );

  // Authentic ballpen pressure: opacity + subtle ink-bleed thickness + occasional weight shift
  const opacity = Math.max(0.62, Math.min(1, 1 - uPress * 0.34 * pressureStrength));
  const inkBleedPx =
    uPress < 0.36 ? Number(((0.36 - uPress) * 1.15 * pressureStrength).toFixed(2)) : 0;
  const fontWeight = uWeight > 0.72 ? 600 : uWeight < 0.22 ? 300 : 400;

  return {
    dyMm,
    rotDeg,
    skewDeg,
    scale,
    scaleX,
    scaleY,
    kernEm,
    opacity,
    inkBleedPx,
    fontWeight,
    variantIdx
  };
}

function renderHumanizedLineHtml(text, lineIndex, note, variantFamilies = []) {
  if (!text) return '&nbsp;';
  const tokens = text.split(/(\s+)/);
  let charCursor = 0;
  let wordIndex = 0;
  const lastVariantByChar = new Map();
  const hasVariants = Array.isArray(variantFamilies) && variantFamilies.length > 1;
  const inkColor = escapeHtml(note.inkColor || '#111111');
  const textDeco =
    [note.textUnderline ? 'underline' : '', note.textStrike ? 'line-through' : '']
      .filter(Boolean)
      .join(' ') || 'none';

  return tokens
    .map((tok) => {
      if (/^\s+$/.test(tok)) {
        charCursor += tok.length;
        const wGap = computeWordTransform(lineIndex, wordIndex, note).wordGapExtraEm;
        return `<span style="display:inline-block;margin-right:${wGap}em;">${tok.replace(/ /g, '&nbsp;')}</span>`;
      }
      const wIdx = wordIndex++;
      const wTrans = computeWordTransform(lineIndex, wIdx, note);
      const chars = Array.from(tok);
      const wordLen = Math.max(1, chars.length - 1);
      const charsHtml = chars
        .map((ch, i) => {
          const prevCh = i > 0 ? chars[i - 1] : '';
          const nextCh = i < chars.length - 1 ? chars[i + 1] : '';
          const key = ch.toLowerCase();
          const lastVar = lastVariantByChar.has(key) ? lastVariantByChar.get(key) : -1;
          const t = computeCharTransform(lineIndex, charCursor++, note, ch, prevCh, nextCh, lastVar);
          lastVariantByChar.set(key, t.variantIdx);

          const progress = i / wordLen - 0.5;
          const totalDyMm = wTrans.wordDyMm + progress * wTrans.wordSlopeMm + t.dyMm;
          const sx = t.scaleX * wTrans.wordScale;
          const sy = t.scaleY * wTrans.wordScale;
          const famCss = hasVariants
            ? `font-family:'${variantFamilies[t.variantIdx % variantFamilies.length]}','${variantFamilies[0]}',cursive;`
            : '';
          const shadowCss =
            t.inkBleedPx > 0.08 ? `text-shadow:0 0 ${t.inkBleedPx}px ${inkColor};` : '';
          return `<span style="display:inline-block;${famCss}font-weight:${t.fontWeight};margin-right:${t.kernEm}em;transform:translateY(${totalDyMm.toFixed(2)}mm) rotate(${t.rotDeg.toFixed(2)}deg) skewX(${t.skewDeg.toFixed(1)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)});transform-origin:bottom center;opacity:${t.opacity.toFixed(2)};${shadowCss}">${escapeHtml(ch)}</span>`;
        })
        .join('');
      return `<span style="display:inline-block;white-space:nowrap;text-decoration:${textDeco};">${charsHtml}</span>`;
    })
    .join('');
}

function renderCanvasElementsForPrint(elements, pageIndex, widthMm, heightMm, fontCss) {
  const items = (elements || []).filter(
    (el) => el.type !== 'style_meta' && (el.page ?? 0) === pageIndex
  );
  if (items.length === 0) return '';

  const svgParts = items
    .map((el) => {
      const color = escapeHtml(el.color || '#111111');
      const w = Number(el.widthMm || 0.65);
      if (el.type === 'pen' || el.type === 'highlighter') {
        const pts = el.points || [];
        if (!pts.length) return '';
        const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
        const op = el.type === 'highlighter' ? 0.16 : 0.92;
        return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}" />`;
      }
      if (el.type === 'rect') {
        const x = Math.min(el.x1, el.x2);
        const y = Math.min(el.y1, el.y2);
        const rw = Math.abs(el.x2 - el.x1);
        const rh = Math.abs(el.y2 - el.y1);
        return `<rect x="${x}" y="${y}" width="${rw}" height="${rh}" rx="1.1" fill="none" stroke="${color}" stroke-width="${w}" />`;
      }
      if (el.type === 'ellipse') {
        const cx = (el.x1 + el.x2) / 2;
        const cy = (el.y1 + el.y2) / 2;
        const rx = Math.abs(el.x2 - el.x1) / 2;
        const ry = Math.abs(el.y2 - el.y1) / 2;
        return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${color}" stroke-width="${w}" />`;
      }
      if (el.type === 'arrow') {
        const dx = el.x2 - el.x1;
        const dy = el.y2 - el.y1;
        const angle = Math.atan2(dy, dx);
        const head = Math.max(3.2, Math.min(6.5, Math.hypot(dx, dy) * 0.22));
        const ax1 = el.x2 - head * Math.cos(angle - Math.PI / 6);
        const ay1 = el.y2 - head * Math.sin(angle - Math.PI / 6);
        const ax2 = el.x2 - head * Math.cos(angle + Math.PI / 6);
        const ay2 = el.y2 - head * Math.sin(angle + Math.PI / 6);
        return `<g fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="M ${el.x1} ${el.y1} L ${el.x2} ${el.y2}" /><path d="M ${ax1} ${ay1} L ${el.x2} ${el.y2} L ${ax2} ${ay2}" /></g>`;
      }
      if (el.type === 'callout') {
        const fsMm = ((el.fontSizePt || 14) * 0.35278).toFixed(2);
        const lines = String(el.text || '').split('\n');
        return lines
          .map(
            (ln, idx) =>
              `<text x="${el.x}" y="${(el.y + Number(fsMm) * (idx + 1) * 1.15).toFixed(2)}" fill="${color}" font-size="${fsMm}" font-family="${escapeHtml(fontCss)}">${escapeHtml(ln)}</text>`
          )
          .join('');
      }
      return '';
    })
    .join('');

  return `<svg viewBox="0 0 ${widthMm} ${heightMm}" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;">${svgParts}</svg>`;
}

/**
 * Print handwritten notes + Excalidraw sketches with millimeter-exact calibration alignment.
 */
export function printNotesDocument({
  note,
  calibration,
  paperPreset,
  activeFont,
  canvasElements = [],
  customPaperUrl = null,
  paperSmudge = 65,
  inkOnly = true
}) {
  const { pages, linesPerPage } = paginateNoteLines(note, calibration, activeFont);
  const variantDataUrls = activeFont?.isCustom
    ? getCustomFontVariantDataUrls(activeFont.cssFamily)
    : [];
  const variantFamilies = variantDataUrls.map((v) => v.cssFamily);
  const customFontRule =
    variantDataUrls.length > 0
      ? variantDataUrls
          .map(
            (v) =>
              `@font-face { font-family: '${v.cssFamily}'; src: url('${v.dataUrl}') format('truetype'); }`
          )
          .join('\n')
      : activeFont?.isCustom && getCustomFontDataUrl(activeFont.cssFamily)
        ? `@font-face { font-family: '${activeFont.cssFamily}'; src: url('${getCustomFontDataUrl(activeFont.cssFamily)}') format('truetype'); }`
        : '';

  const fontCss = activeFont?.isCustom
    ? `'${activeFont.cssFamily}', cursive`
    : activeFont?.cssFamily || "'Kalam', cursive";

  const fontSizeMm = (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1);
  const wordGapEm = ((note.wordSpacing || 100) / 100) * 0.24;
  const smudgeOp = Math.max(0, Math.min(1, paperSmudge / 100));

  const pagesHtml = pages
    .map((lines, pageIdx) => {
      const customBgHtml =
        !inkOnly && customPaperUrl
          ? `<img src="${customPaperUrl}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:fill;" />`
          : '';

      const smudgeHtml =
        !inkOnly && !customPaperUrl && smudgeOp > 0.02
          ? `<div style="position:absolute;inset:0;opacity:${smudgeOp};background:
              radial-gradient(ellipse 46% 24% at 78% 72%, rgba(168,142,84,0.16), transparent 72%),
              radial-gradient(ellipse 32% 18% at 22% 38%, rgba(120,104,72,0.11), transparent 70%),
              radial-gradient(ellipse 40% 22% at 62% 18%, rgba(140,122,74,0.10), transparent 68%),
              radial-gradient(circle at 92% 94%, rgba(145,118,62,0.18), transparent 44%),
              linear-gradient(180deg, rgba(162,130,68,0.14) 0%, transparent 4.5%, transparent 96%, rgba(132,110,64,0.09) 100%);
            "></div>`
          : '';

      const showRedMargin = paperPreset.hasRedMargin !== false;
      const padBrand = paperPreset.padBrand || 'none';
      const topGlueHtml =
        !inkOnly && !customPaperUrl && paperPreset.topGlueColor
          ? `<div style="position:absolute;top:0;left:0;right:0;height:1.2mm;background:${paperPreset.topGlueColor};opacity:0.86;"></div>`
          : '';

      const rulesHtml =
        !inkOnly && !customPaperUrl && paperPreset.ruled
          ? Array.from({ length: linesPerPage + 1 }, (_, i) => {
              const top = (calibration.marginTopMm + i * calibration.lineSpacingMm).toFixed(2);
              const isEdgeDot = paperPreset.dottedEdgeRules && (i === 0 || i === linesPerPage);
              return `<div style="position:absolute;left:0;right:0;top:${top}mm;border-top:0.25mm solid ${paperPreset.ruleColor};"></div>${
                isEdgeDot
                  ? `<div style="position:absolute;left:6mm;right:6mm;top:${(Number(top) + (i === 0 ? 0.55 : -0.75)).toFixed(2)}mm;border-top:0.32mm dotted ${paperPreset.ruleColor};opacity:0.75;"></div>`
                  : ''
              }`;
            }).join('') +
            (showRedMargin
              ? `<div style="position:absolute;top:0;bottom:0;left:${calibration.marginLeftMm}mm;border-left:0.35mm solid ${paperPreset.marginRuleColor};"></div>` +
                (paperPreset.doubleMargin
                  ? `<div style="position:absolute;top:0;bottom:0;left:${(calibration.marginLeftMm + 1.4).toFixed(2)}mm;border-left:0.25mm solid ${paperPreset.marginRuleColor};"></div>`
                  : '')
              : '')
          : '';

      // Authentic Victory & Valiant paper-printed boxes, watermarks & brand logos (hidden on Ink Only print)
      let brandPaperHtml = '';
      if (!inkOnly && !customPaperUrl && padBrand === 'victory') {
        const boxTop = Math.max(5.5, calibration.marginTopMm - 19.5).toFixed(2);
        const boxRight = Math.max(7, calibration.marginRightMm - 2).toFixed(2);
        const brandBottom = Math.max(4.5, calibration.marginBottomMm * 0.32).toFixed(2);
        brandPaperHtml = `
          <div style="position:absolute;left:${boxRight}mm;top:${boxTop}mm;width:54mm;height:13.2mm;border:0.32mm solid ${paperPreset.ruleColor};opacity:0.09;transform:scaleX(-1);pointer-events:none;font-family:Arial,sans-serif;font-size:2.9mm;color:${paperPreset.ruleColor};">
            <div style="height:50%;border-bottom:0.28mm solid ${paperPreset.ruleColor};padding:0.9mm 1.8mm;">NO.:</div>
            <div style="height:50%;padding:0.9mm 1.8mm;">DATE:</div>
          </div>
          <div style="position:absolute;right:${boxRight}mm;top:${boxTop}mm;width:54mm;height:13.2mm;border:0.32mm solid #447A76;font-family:'Helvetica Neue',Arial,sans-serif;font-size:2.9mm;letter-spacing:0.03em;color:#3E7571;">
            <div style="height:50%;border-bottom:0.28mm solid #447A76;display:flex;align-items:center;padding:0 2mm;">NO.:</div>
            <div style="height:50%;display:flex;align-items:center;padding:0 2mm;">DATE:</div>
          </div>
          <div style="position:absolute;left:0;right:0;bottom:${brandBottom}mm;display:flex;align-items:center;justify-content:center;gap:1.6mm;color:#3B8492;pointer-events:none;">
            <svg width="5.2mm" height="5.2mm" viewBox="0 0 28 28" fill="none">
              <path d="M5 6 C8 12 10 18 13.5 24 C17 17 20 11 23 5 C19.5 8 16.5 12 14 17 C11.5 12 9 8.5 5 6 Z" fill="#3B8492"/>
              <path d="M9.5 4.5 C12 9 13 13 14.2 17 C16 12 18.2 7.5 20.5 4.2" stroke="#3B8492" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            <span style="font-family:Georgia,'Times New Roman',serif;font-size:4.2mm;font-weight:700;letter-spacing:0.06em;">VICTORY</span>
          </div>
        `;
      } else if (!inkOnly && !customPaperUrl && padBrand === 'valiant') {
        const dateTop = Math.max(7.5, calibration.marginTopMm - 11.5).toFixed(2);
        const dateRight = Math.max(12, calibration.marginRightMm).toFixed(2);
        const brandBottom = Math.max(4, calibration.marginBottomMm * 0.28).toFixed(2);
        brandPaperHtml = `
          <div style="position:absolute;right:${dateRight}mm;top:${dateTop}mm;display:flex;align-items:baseline;gap:1.6mm;font-family:'Helvetica Neue',Arial,sans-serif;font-size:3.1mm;color:#4C7838;">
            <span>Date :</span>
            <span style="display:inline-block;width:44mm;border-bottom:0.28mm solid #5B833E;"></span>
          </div>
          <div style="position:absolute;right:${dateRight}mm;bottom:${brandBottom}mm;display:flex;flex-direction:column;align-items:flex-end;pointer-events:none;">
            <span style="font-family:'Arial Black','Helvetica Neue',sans-serif;font-size:4.1mm;font-weight:800;letter-spacing:0.04em;line-height:1;color:#2D7A3C;">VALIANT</span>
            <span style="display:block;width:100%;height:1.1mm;margin-top:0.45mm;background:linear-gradient(90deg,#3C8B42 0%,#5CA84A 100%);border-radius:0.3mm;"></span>
          </div>
        `;
      }

      // Handwritten values placed inside Victory NO./DATE box or Valiant Date line (prints even in Ink Only mode!)
      let brandInkHtml = '';
      if (padBrand === 'victory' && (note.padNo || note.noteDate)) {
        const boxTop = Math.max(5.5, calibration.marginTopMm - 19.5);
        const boxRight = Math.max(7, calibration.marginRightMm - 2);
        brandInkHtml = `
          <div style="position:absolute;right:${boxRight}mm;top:${boxTop}mm;width:54mm;height:13.2mm;font-size:${(fontSizeMm * 0.78).toFixed(2)}mm;line-height:1;">
            <div style="height:50%;display:flex;align-items:center;padding-left:11.5mm;">${escapeHtml(note.padNo || '')}</div>
            <div style="height:50%;display:flex;align-items:center;padding-left:13.5mm;">${escapeHtml(note.noteDate || '')}</div>
          </div>
        `;
      } else if (padBrand === 'valiant' && note.noteDate) {
        const dateTop = Math.max(7.5, calibration.marginTopMm - 12.6);
        const dateRight = Math.max(12, calibration.marginRightMm);
        brandInkHtml = `
          <div style="position:absolute;right:${dateRight}mm;top:${dateTop}mm;width:43mm;text-align:center;font-size:${(fontSizeMm * 0.78).toFixed(2)}mm;line-height:1;">
            ${escapeHtml(note.noteDate || '')}
          </div>
        `;
      }

      const headerHtml =
        note.showHeader && pageIdx === 0
          ? `<div style="position:absolute;left:${(showRedMargin ? calibration.marginLeftMm + 2 : Math.max(10, calibration.marginLeftMm * 0.5)).toFixed(1)}mm;right:${padBrand === 'victory' || padBrand === 'valiant' ? 72 : calibration.marginRightMm}mm;top:${Math.max(4, calibration.marginTopMm - 15)}mm;display:flex;justify-content:space-between;font-size:${(fontSizeMm * 0.82).toFixed(2)}mm;line-height:1.15;">
              <div>
                <div>${escapeHtml(note.studentName ? `Name: ${note.studentName}` : '')}</div>
                <div>${escapeHtml(note.section ? `Section: ${note.section}` : '')}</div>
              </div>
              <div style="text-align:right;">
                <div>${padBrand === 'victory' || padBrand === 'valiant' ? '' : escapeHtml(note.noteDate || '')}</div>
                <div>${escapeHtml(note.subject || '')}</div>
              </div>
            </div>`
          : '';

      const linesHtml = lines
        .map((lineText, lIdx) => {
          const globalLineIdx = pageIdx * linesPerPage + lIdx;
          const baselineTopMm =
            calibration.marginTopMm +
            (lIdx + 1) * calibration.lineSpacingMm +
            (calibration.baselineShiftMm || 0) +
            (activeFont?.baselineBiasMm || 0);
          const indentMm = computeLineIndentMm(globalLineIdx, note);
          return `<div style="position:absolute;left:${(calibration.marginLeftMm + 2.2 + indentMm).toFixed(2)}mm;right:${calibration.marginRightMm}mm;top:${(baselineTopMm - fontSizeMm * 0.92).toFixed(2)}mm;height:${calibration.lineSpacingMm}mm;line-height:${(fontSizeMm * 1.05).toFixed(2)}mm;text-align:${note.textAlign || 'left'};white-space:nowrap;overflow:visible;">${renderHumanizedLineHtml(lineText, globalLineIdx, note, variantFamilies)}</div>`;
        })
        .join('');

      const canvasSvg = renderCanvasElementsForPrint(
        canvasElements,
        pageIdx,
        calibration.paperWidthMm,
        calibration.paperHeightMm,
        fontCss
      );

      const sheetBg = inkOnly ? '#ffffff' : paperPreset.bgColor;

      return `
        <div class="sheet" style="background:${sheetBg};">
          ${customBgHtml}
          ${topGlueHtml}
          ${smudgeHtml}
          ${rulesHtml}
          ${brandPaperHtml}
          <div class="ink-layer" style="transform:translate(${calibration.offsetXMm}mm, ${calibration.offsetYMm}mm) scale(${(calibration.scaleX / 100).toFixed(4)}, ${(calibration.scaleY / 100).toFixed(4)}) rotate(${calibration.rotationDeg}deg);">
            ${headerHtml}
            ${brandInkHtml}
            ${linesHtml}
            ${canvasSvg}
          </div>
        </div>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(note.title || 'Sulat Notes')}</title>
  <link href="https://fonts.googleapis.com/css2?family=Caveat:wght@400;500;600&family=Indie+Flower&family=Kalam:wght@300;400;700&display=swap" rel="stylesheet" />
  <style>
    ${customFontRule}
    @page {
      size: ${calibration.paperWidthMm}mm ${calibration.paperHeightMm}mm;
      margin: 0;
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; }
    .sheet {
      position: relative;
      width: ${calibration.paperWidthMm}mm;
      height: ${calibration.paperHeightMm}mm;
      overflow: hidden;
      page-break-after: always;
    }
    .sheet:last-child { page-break-after: auto; }
    .ink-layer {
      position: absolute;
      inset: 0;
      transform-origin: top left;
      color: ${note.inkColor || '#111111'};
      font-family: ${fontCss};
      font-size: ${fontSizeMm.toFixed(2)}mm;
      word-spacing: ${wordGapEm.toFixed(3)}em;
    }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`;

  triggerIframePrint(html);
}

/**
 * Export the current page (realistic paper + smudges or custom uploaded paper + handwritten text + sketches) as PNG.
 */
export async function exportPageToPng({
  note,
  calibration,
  paperPreset,
  activeFont,
  lines,
  pageIndex,
  linesPerPage,
  canvasElements = [],
  customPaperUrl = null,
  paperSmudge = 65
}) {
  const dpiScale = 6;
  const w = Math.round(calibration.paperWidthMm * dpiScale);
  const h = Math.round(calibration.paperHeightMm * dpiScale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = paperPreset.bgColor || '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  const showRedMargin = paperPreset.hasRedMargin !== false;
  const padBrand = paperPreset.padBrand || 'none';

  if (customPaperUrl) {
    await new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.drawImage(img, 0, 0, w, h);
        resolve();
      };
      img.onerror = resolve;
      img.src = customPaperUrl;
    });
  } else {
    if (paperPreset.topGlueColor) {
      ctx.fillStyle = paperPreset.topGlueColor;
      ctx.fillRect(0, 0, w, 1.2 * dpiScale);
    }

    // Organic paper smudges & aged warmth
    const s = Math.max(0, Math.min(1, paperSmudge / 100));
    if (s > 0.02) {
      const smudges = [
        [w * 0.78, h * 0.72, w * 0.34, `rgba(165, 138, 76, ${0.18 * s})`],
        [w * 0.24, h * 0.36, w * 0.26, `rgba(115, 100, 68, ${0.12 * s})`],
        [w * 0.62, h * 0.18, w * 0.28, `rgba(142, 124, 72, ${0.11 * s})`],
        [w * 0.9, h * 0.92, w * 0.24, `rgba(148, 120, 62, ${0.16 * s})`]
      ];
      smudges.forEach(([cx, cy, rad, col]) => {
        const grad = ctx.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
        grad.addColorStop(0, col);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      });
    }

    if (paperPreset.ruled) {
      ctx.strokeStyle = paperPreset.ruleColor;
      ctx.lineWidth = Math.max(1, 0.25 * dpiScale);
      for (let i = 0; i <= linesPerPage; i++) {
        const y = (calibration.marginTopMm + i * calibration.lineSpacingMm) * dpiScale;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();

        if (paperPreset.dottedEdgeRules && (i === 0 || i === linesPerPage)) {
          ctx.save();
          ctx.setLineDash([1.5, 16]);
          ctx.lineWidth = Math.max(1.2, 0.35 * dpiScale);
          const dotY = y + (i === 0 ? 0.7 : -0.8) * dpiScale;
          ctx.beginPath();
          ctx.moveTo(6 * dpiScale, dotY);
          ctx.lineTo(w - 6 * dpiScale, dotY);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (showRedMargin) {
        ctx.strokeStyle = paperPreset.marginRuleColor;
        ctx.lineWidth = Math.max(1, 0.35 * dpiScale);
        ctx.beginPath();
        ctx.moveTo(calibration.marginLeftMm * dpiScale, 0);
        ctx.lineTo(calibration.marginLeftMm * dpiScale, h);
        ctx.stroke();
        if (paperPreset.doubleMargin) {
          ctx.lineWidth = Math.max(1, 0.22 * dpiScale);
          ctx.beginPath();
          ctx.moveTo((calibration.marginLeftMm + 1.4) * dpiScale, 0);
          ctx.lineTo((calibration.marginLeftMm + 1.4) * dpiScale, h);
          ctx.stroke();
        }
      }
    }

    // Authentic Victory & Valiant PNG Brand Chrome
    if (padBrand === 'victory') {
      const boxW = 54 * dpiScale;
      const boxH = 13.2 * dpiScale;
      const boxX = w - Math.max(7, calibration.marginRightMm - 2) * dpiScale - boxW;
      const boxY = Math.max(5.5, calibration.marginTopMm - 19.5) * dpiScale;
      ctx.save();
      ctx.strokeStyle = '#447A76';
      ctx.fillStyle = '#3E7571';
      ctx.lineWidth = Math.max(1.2, 0.32 * dpiScale);
      ctx.strokeRect(boxX, boxY, boxW, boxH);
      ctx.beginPath();
      ctx.moveTo(boxX, boxY + boxH * 0.5);
      ctx.lineTo(boxX + boxW, boxY + boxH * 0.5);
      ctx.stroke();
      ctx.font = `500 ${2.9 * dpiScale}px "Helvetica Neue", Arial, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText('NO.:', boxX + 2 * dpiScale, boxY + boxH * 0.26);
      ctx.fillText('DATE:', boxX + 2 * dpiScale, boxY + boxH * 0.76);

      // Center Bottom VICTORY Mark
      const footerY = h - Math.max(6.5, calibration.marginBottomMm * 0.44) * dpiScale;
      ctx.fillStyle = '#3B8492';
      ctx.font = `700 ${4.2 * dpiScale}px Georgia, "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.fillText('VICTORY', w * 0.5 + 3.2 * dpiScale, footerY);
      // V-emblem to the left of VICTORY
      const vx = w * 0.5 - 11.5 * dpiScale;
      ctx.beginPath();
      ctx.moveTo(vx - 2.4 * dpiScale, footerY - 2.4 * dpiScale);
      ctx.lineTo(vx, footerY + 2.2 * dpiScale);
      ctx.lineTo(vx + 2.6 * dpiScale, footerY - 2.6 * dpiScale);
      ctx.lineTo(vx + 1.2 * dpiScale, footerY - 2.2 * dpiScale);
      ctx.lineTo(vx, footerY + 0.3 * dpiScale);
      ctx.lineTo(vx - 1.1 * dpiScale, footerY - 2.1 * dpiScale);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (padBrand === 'valiant') {
      const rightPad = Math.max(12, calibration.marginRightMm) * dpiScale;
      const dateY = Math.max(9.5, calibration.marginTopMm - 9.2) * dpiScale;
      ctx.save();
      ctx.fillStyle = '#4C7838';
      ctx.strokeStyle = '#5B833E';
      ctx.font = `500 ${3.1 * dpiScale}px "Helvetica Neue", Arial, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('Date :', w - rightPad - 45 * dpiScale, dateY);
      ctx.lineWidth = Math.max(1.2, 0.28 * dpiScale);
      ctx.beginPath();
      ctx.moveTo(w - rightPad - 43.5 * dpiScale, dateY + 0.4 * dpiScale);
      ctx.lineTo(w - rightPad, dateY + 0.4 * dpiScale);
      ctx.stroke();

      // Bottom-Right VALIANT Mark
      const footY = h - Math.max(6.2, calibration.marginBottomMm * 0.42) * dpiScale;
      ctx.fillStyle = '#2D7A3C';
      ctx.font = `800 ${4.1 * dpiScale}px "Arial Black", "Helvetica Neue", sans-serif`;
      ctx.textAlign = 'right';
      const labelW = ctx.measureText('VALIANT').width;
      ctx.fillText('VALIANT', w - rightPad, footY);
      ctx.fillStyle = '#489844';
      ctx.fillRect(w - rightPad - labelW, footY + 0.9 * dpiScale, labelW, 1.15 * dpiScale);
      ctx.restore();
    }
  }

  const fontCss = activeFont?.isCustom
    ? `'${activeFont.cssFamily}', cursive`
    : activeFont?.cssFamily || "'Kalam', cursive";
  const fontSizePx = (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1) * dpiScale;

  ctx.fillStyle = note.inkColor || '#111111';
  ctx.font = `${fontSizePx}px ${fontCss}`;
  ctx.textBaseline = 'alphabetic';

  // Handwritten values inside Victory box or Valiant Date line
  if (padBrand === 'victory' && (note.padNo || note.noteDate)) {
    const boxW = 54 * dpiScale;
    const boxH = 13.2 * dpiScale;
    const boxX = w - Math.max(7, calibration.marginRightMm - 2) * dpiScale - boxW;
    const boxY = Math.max(5.5, calibration.marginTopMm - 19.5) * dpiScale;
    ctx.save();
    ctx.font = `${fontSizePx * 0.78}px ${fontCss}`;
    ctx.textBaseline = 'middle';
    if (note.padNo) ctx.fillText(note.padNo, boxX + 11.5 * dpiScale, boxY + boxH * 0.27);
    if (note.noteDate) ctx.fillText(note.noteDate, boxX + 13.5 * dpiScale, boxY + boxH * 0.77);
    ctx.restore();
  } else if (padBrand === 'valiant' && note.noteDate) {
    const rightPad = Math.max(12, calibration.marginRightMm) * dpiScale;
    const dateY = Math.max(9.2, calibration.marginTopMm - 9.5) * dpiScale;
    ctx.save();
    ctx.font = `${fontSizePx * 0.78}px ${fontCss}`;
    ctx.textAlign = 'center';
    ctx.fillText(note.noteDate, w - rightPad - 21.5 * dpiScale, dateY);
    ctx.restore();
  }

  if (note.showHeader && pageIndex === 0) {
    ctx.save();
    ctx.font = `${fontSizePx * 0.82}px ${fontCss}`;
    const hx = (showRedMargin ? calibration.marginLeftMm + 2 : Math.max(10, calibration.marginLeftMm * 0.5)) * dpiScale;
    const hy = Math.max(8, calibration.marginTopMm - 10) * dpiScale;
    if (note.studentName) ctx.fillText(`Name: ${note.studentName}`, hx, hy);
    if (note.section) ctx.fillText(`Section: ${note.section}`, hx, hy + fontSizePx * 0.95);
    ctx.textAlign = 'right';
    const rx = (calibration.paperWidthMm - (padBrand === 'victory' || padBrand === 'valiant' ? 72 : calibration.marginRightMm)) * dpiScale;
    if (note.noteDate && padBrand !== 'victory' && padBrand !== 'valiant') ctx.fillText(note.noteDate, rx, hy);
    if (note.subject) ctx.fillText(note.subject, rx, hy + fontSizePx * 0.95);
    ctx.restore();
  }

  const pngVariantFamilies = activeFont?.isCustom
    ? getCustomFontVariantFamilies(activeFont.cssFamily)
    : [];
  const hasPngVariants = pngVariantFamilies.length > 1;

  lines.forEach((lineText, lIdx) => {
    const globalLineIdx = pageIndex * linesPerPage + lIdx;
    const indentMm = computeLineIndentMm(globalLineIdx, note);
    const baseY =
      (calibration.marginTopMm +
        (lIdx + 1) * calibration.lineSpacingMm +
        (calibration.baselineShiftMm || 0) +
        (activeFont?.baselineBiasMm || 0)) *
      dpiScale;
    const leftBoundX = (calibration.marginLeftMm + 2.2 + indentMm) * dpiScale;
    const rightBoundX = (calibration.paperWidthMm - calibration.marginRightMm) * dpiScale;
    const lineSpanW = Math.max(20, rightBoundX - leftBoundX);
    const extraSpacePx = Math.max(0, ((note.wordSpacing || 100) - 100) / 100) * fontSizePx * 0.24;
    const charArr = Array.from(lineText);
    const lastVariantByChar = new Map();

    // Split into word spans for word-level baseline settle & slope
    let wordIdx = 0;
    let totalW = 0;
    const metrics = [];
    let i = 0;
    while (i < charArr.length) {
      if (charArr[i] === ' ') {
        const wGap = computeWordTransform(globalLineIdx, wordIdx, note).wordGapExtraEm;
        const adv = ctx.measureText(' ').width + extraSpacePx + wGap * fontSizePx;
        totalW += adv;
        metrics.push({ isSpace: true, adv });
        i++;
        continue;
      }
      let end = i;
      while (end < charArr.length && charArr[end] !== ' ') end++;
      const wTrans = computeWordTransform(globalLineIdx, wordIdx++, note);
      const wordLen = Math.max(1, end - i - 1);
      for (let k = i; k < end; k++) {
        const ch = charArr[k];
        const prevCh = k > i ? charArr[k - 1] : '';
        const nextCh = k < end - 1 ? charArr[k + 1] : '';
        const key = ch.toLowerCase();
        const lastVar = lastVariantByChar.has(key) ? lastVariantByChar.get(key) : -1;
        const t = computeCharTransform(globalLineIdx, k, note, ch, prevCh, nextCh, lastVar);
        lastVariantByChar.set(key, t.variantIdx);

        const famCss = hasPngVariants
          ? `'${pngVariantFamilies[t.variantIdx % pngVariantFamilies.length]}', '${pngVariantFamilies[0]}', cursive`
          : fontCss;
        const charFont = `${t.fontWeight} ${fontSizePx}px ${famCss}`;
        ctx.font = charFont;
        const chW = ctx.measureText(ch).width;
        const sx = t.scaleX * wTrans.wordScale;
        const sy = t.scaleY * wTrans.wordScale;
        const progress = (k - i) / wordLen - 0.5;
        const totalDyMm = wTrans.wordDyMm + progress * wTrans.wordSlopeMm + t.dyMm;
        const adv = chW * (0.94 + sx * 0.06) + t.kernEm * fontSizePx;
        totalW += adv;
        metrics.push({ isSpace: false, ch, chW, adv, t, sx, sy, totalDyMm, charFont });
      }
      i = end;
    }

    let cursorX = leftBoundX;
    if (note.textAlign === 'center') {
      cursorX = leftBoundX + Math.max(0, (lineSpanW - totalW) * 0.5);
    } else if (note.textAlign === 'right') {
      cursorX = Math.max(leftBoundX, rightBoundX - totalW);
    }
    const lineStartX = cursorX;

    metrics.forEach((m) => {
      if (m.isSpace) {
        cursorX += m.adv;
        return;
      }
      ctx.save();
      ctx.font = m.charFont;
      ctx.translate(cursorX + m.chW * 0.5, baseY + m.totalDyMm * dpiScale);
      ctx.rotate((m.t.rotDeg * Math.PI) / 180);
      ctx.transform(1, 0, Math.tan((m.t.skewDeg * Math.PI) / 180), 1, 0, 0);
      ctx.scale(m.sx, m.sy);
      ctx.globalAlpha = m.t.opacity;
      if (m.t.inkBleedPx > 0.08) {
        ctx.shadowColor = note.inkColor || '#111111';
        ctx.shadowBlur = m.t.inkBleedPx * 2.2;
      }
      ctx.fillText(m.ch, -m.chW * 0.5, 0);
      ctx.restore();
      cursorX += m.adv;
    });

    if (totalW > 2 && (note.textUnderline || note.textStrike)) {
      ctx.save();
      ctx.strokeStyle = note.inkColor || '#111111';
      ctx.lineWidth = Math.max(1.2, fontSizePx * 0.055);
      if (note.textUnderline) {
        ctx.beginPath();
        ctx.moveTo(lineStartX, baseY + fontSizePx * 0.14);
        ctx.lineTo(lineStartX + totalW, baseY + fontSizePx * 0.14);
        ctx.stroke();
      }
      if (note.textStrike) {
        ctx.beginPath();
        ctx.moveTo(lineStartX, baseY - fontSizePx * 0.28);
        ctx.lineTo(lineStartX + totalW, baseY - fontSizePx * 0.28);
        ctx.stroke();
      }
      ctx.restore();
    }
  });

  // Render Excalidraw canvas strokes & shapes onto PNG
  const pageEls = canvasElements.filter(
    (el) => el.type !== 'style_meta' && (el.page ?? 0) === pageIndex
  );
  for (const el of pageEls) {
    ctx.save();
    ctx.strokeStyle = el.color || '#111111';
    ctx.fillStyle = el.color || '#111111';
    ctx.lineWidth = (el.widthMm || 0.65) * dpiScale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (el.type === 'pen' || el.type === 'highlighter') {
      ctx.globalAlpha = el.type === 'highlighter' ? 0.16 : 0.92;
      const pts = el.points || [];
      if (pts.length) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0] * dpiScale, pts[0][1] * dpiScale);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i][0] * dpiScale, pts[i][1] * dpiScale);
        }
        ctx.stroke();
      }
    } else if (el.type === 'rect') {
      ctx.strokeRect(
        Math.min(el.x1, el.x2) * dpiScale,
        Math.min(el.y1, el.y2) * dpiScale,
        Math.abs(el.x2 - el.x1) * dpiScale,
        Math.abs(el.y2 - el.y1) * dpiScale
      );
    } else if (el.type === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(
        ((el.x1 + el.x2) / 2) * dpiScale,
        ((el.y1 + el.y2) / 2) * dpiScale,
        (Math.abs(el.x2 - el.x1) / 2) * dpiScale,
        (Math.abs(el.y2 - el.y1) / 2) * dpiScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    } else if (el.type === 'arrow') {
      const x1 = el.x1 * dpiScale;
      const y1 = el.y1 * dpiScale;
      const x2 = el.x2 * dpiScale;
      const y2 = el.y2 * dpiScale;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(18, Math.min(36, Math.hypot(x2 - x1, y2 - y1) * 0.22));
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.moveTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    } else if (el.type === 'callout') {
      const boxFontPx = (el.fontSizePt || 14) * 0.35278 * dpiScale;
      ctx.font = `${boxFontPx}px ${fontCss}`;
      const calloutLines = String(el.text || '').split('\n');
      calloutLines.forEach((ln, idx) => {
        ctx.fillText(ln, el.x * dpiScale, el.y * dpiScale + boxFontPx * (idx + 1) * 1.15);
      });
    }
    ctx.restore();
  }

  const link = document.createElement('a');
  const safeName = (note.title || 'sulat-note').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
  link.download = `${safeName}_page${pageIndex + 1}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Print a minimal-ink precision Printer Alignment Calibration Test Sheet onto real physical paper.
 */
export function printCalibrationSheet({ calibration, paperPreset }) {
  const linesPerPage = getLinesPerPage(calibration);
  const checkLines = [1, 5, 10, 15, 20, 25, Math.min(30, linesPerPage)].filter(
    (n, idx, arr) => n <= linesPerPage && arr.indexOf(n) === idx
  );

  const checkMarksHtml = checkLines
    .map((lineNum) => {
      const y = (
        calibration.marginTopMm +
        lineNum * calibration.lineSpacingMm +
        (calibration.baselineShiftMm || 0)
      ).toFixed(2);
      return `
        <div style="position:absolute;left:${calibration.marginLeftMm}mm;top:${y}mm;width:${(calibration.paperWidthMm - calibration.marginLeftMm - calibration.marginRightMm).toFixed(1)}mm;border-top:0.25mm dashed #111111;"></div>
        <div style="position:absolute;left:${(calibration.marginLeftMm + 2).toFixed(1)}mm;top:${(Number(y) - 4.4).toFixed(2)}mm;font-family:'Kalam',cursive;font-size:4.4mm;color:#111111;">
          Line ${lineNum} — Baseline check: The quick brown fox jumps cleanly on line ${lineNum}.
        </div>
        <div style="position:absolute;right:${calibration.marginRightMm}mm;top:${(Number(y) - 2.6).toFixed(2)}mm;font-family:monospace;font-size:2.4mm;color:#111111;">
          L${lineNum} |
        </div>
      `;
    })
    .join('');

  const tickHtml = Array.from({ length: 11 }, (_, idx) => {
    const delta = idx - 5;
    const y = (calibration.marginTopMm + calibration.lineSpacingMm + delta).toFixed(2);
    const tickW = delta === 0 ? 7 : 4;
    return `
      <div style="position:absolute;left:${Math.max(2, calibration.marginLeftMm - tickW - 1)}mm;top:${y}mm;width:${tickW}mm;border-top:${delta === 0 ? '0.4mm solid #111111' : '0.2mm solid #58585E'};"></div>
      ${delta % 2 === 0 || delta === 0 ? `<div style="position:absolute;left:${Math.max(1, calibration.marginLeftMm - 14)}mm;top:${(Number(y) - 1.4).toFixed(2)}mm;font-family:monospace;font-size:2mm;color:#111111;">${delta > 0 ? `+${delta}` : delta}</div>` : ''}
    `;
  }).join('');

  const scaleBarY = Math.max(8, calibration.marginTopMm - 12);

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Sulat Printer Alignment Calibration Sheet</title>
  <link href="https://fonts.googleapis.com/css2?family=Kalam:wght@400&display=swap" rel="stylesheet" />
  <style>
    @page {
      size: ${calibration.paperWidthMm}mm ${calibration.paperHeightMm}mm;
      margin: 0;
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; }
    .cal-page {
      position: relative;
      width: ${calibration.paperWidthMm}mm;
      height: ${calibration.paperHeightMm}mm;
      overflow: hidden;
    }
    .cal-transform {
      position: absolute;
      inset: 0;
      transform-origin: top left;
      transform: translate(${calibration.offsetXMm}mm, ${calibration.offsetYMm}mm) scale(${(calibration.scaleX / 100).toFixed(4)}, ${(calibration.scaleY / 100).toFixed(4)}) rotate(${calibration.rotationDeg}deg);
    }
  </style>
</head>
<body>
  <div class="cal-page">
    <div class="cal-transform">
      <div style="position:absolute;left:${calibration.marginLeftMm}mm;top:${Math.max(2, calibration.marginTopMm - 6)}mm;height:${(calibration.paperHeightMm - calibration.marginTopMm - calibration.marginBottomMm + 8).toFixed(1)}mm;border-left:0.35mm solid #111111;"></div>
      <div style="position:absolute;left:${Math.max(4, calibration.marginLeftMm - 8)}mm;top:${calibration.marginTopMm}mm;width:16mm;border-top:0.35mm solid #111111;"></div>
      <div style="position:absolute;left:${calibration.marginLeftMm + 3}mm;top:${scaleBarY - 6}mm;font-family:monospace;font-size:2.6mm;color:#111111;">
        SULAT CALIBRATION • ${escapeHtml(paperPreset.name)} (${calibration.paperWidthMm}×${calibration.paperHeightMm}mm) • Offset (${calibration.offsetXMm >= 0 ? '+' : ''}${calibration.offsetXMm}mm, ${calibration.offsetYMm >= 0 ? '+' : ''}${calibration.offsetYMm}mm) • Pitch ${calibration.lineSpacingMm}mm • Scale ${calibration.scaleX}%/${calibration.scaleY}% • Skew ${calibration.rotationDeg}°
      </div>
      <div style="position:absolute;left:${calibration.marginLeftMm + 3}mm;top:${scaleBarY}mm;width:100mm;height:2.4mm;border-bottom:0.35mm solid #111111;border-left:0.35mm solid #111111;border-right:0.35mm solid #111111;">
        <span style="position:absolute;right:1mm;top:-2.8mm;font-family:monospace;font-size:2.1mm;color:#111111;">← Measure with ruler: exactly 100 mm →</span>
      </div>
      ${tickHtml}
      ${checkMarksHtml}
    </div>
  </div>
</body>
</html>`;

  triggerIframePrint(html);
}

/**
 * Print the official Sulat A4 Handwriting Glyph Template Sheet.
 */
export function printGlyphTemplate() {
  const cellsHtml = TEMPLATE_CHARS.map((ch) => {
    return `
      <div class="cell">
        <div class="cell-head">${escapeHtml(ch)}</div>
        <div class="cell-body">
          <div class="guide-cap"></div>
          <div class="guide-x"></div>
          <div class="guide-base"></div>
        </div>
      </div>
    `;
  }).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Sulat — Printable Handwriting Glyph Template</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; font-family: system-ui, -apple-system, sans-serif; }
    .sheet {
      position: relative;
      width: 210mm;
      height: 297mm;
      padding: 12mm;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-bottom: 6mm;
      border-bottom: 0.4mm solid #111111;
      padding-bottom: 3mm;
    }
    .title { font-size: 15pt; font-weight: 700; color: #111111; }
    .sub { font-size: 8.5pt; color: #555; margin-top: 1mm; }
    .grid-wrap { position: relative; padding: 4.5mm; }
    .fid { position: absolute; width: 4.5mm; height: 4.5mm; background: #111111; }
    .fid.tl { top: 0; left: 0; }
    .fid.tr { top: 0; right: 0; }
    .fid.bl { bottom: 0; left: 0; }
    .fid.br { bottom: 0; right: 0; }
    .grid {
      display: grid;
      grid-template-columns: repeat(${TEMPLATE_GRID.cols}, 1fr);
      grid-template-rows: repeat(${TEMPLATE_GRID.rows}, 1fr);
      gap: 1.8mm;
      width: 100%;
      height: 244mm;
    }
    .cell { border: 0.35mm solid #8EC2E6; display: flex; flex-direction: column; background: #fff; }
    .cell-head {
      height: 22%;
      background: #E2F1FB;
      color: #4D98C8;
      font-size: 9pt;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      border-bottom: 0.25mm solid #A8D1EE;
    }
    .cell-body { position: relative; flex: 1; }
    .guide-cap { position: absolute; left: 1.5mm; right: 1.5mm; top: 18%; border-top: 0.2mm dashed #C4E1F5; }
    .guide-x { position: absolute; left: 1.5mm; right: 1.5mm; top: 44%; border-top: 0.2mm dashed #C4E1F5; }
    .guide-base { position: absolute; left: 1.5mm; right: 1.5mm; top: 76%; border-top: 0.3mm solid #9AC9EA; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="title">Sulat — Handwriting Font Template</div>
        <div class="sub">Write each character inside its box with a dark black pen, resting letters on the solid blue baseline. Keep the 4 black corner squares visible when scanning or photographing.</div>
      </div>
      <div style="font-size:8pt;color:#111111;font-weight:600;">A4 • 100% Scale</div>
    </div>
    <div class="grid-wrap">
      <div class="fid tl"></div>
      <div class="fid tr"></div>
      <div class="fid bl"></div>
      <div class="fid br"></div>
      <div class="grid">${cellsHtml}</div>
    </div>
  </div>
</body>
</html>`;

  triggerIframePrint(html);
}
