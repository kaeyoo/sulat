import { TEMPLATE_CHARS, TEMPLATE_GRID, getCustomFontDataUrl } from './fontEngine.js';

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

function renderHumanizedLineHtml(text, lineIndex, note) {
  if (!text) return '&nbsp;';
  const jitterStrength = (note.jitter || 0) / 100;
  const slantStrength = (note.slantVariance || 0) / 100;
  const pressureStrength = (note.pressureVariance || 0) / 100;
  const tokens = text.split(/(\s+)/);

  return tokens
    .map((tok, wIdx) => {
      if (/^\s+$/.test(tok)) {
        return tok.replace(/ /g, '&nbsp;');
      }
      const seed = (lineIndex + 1) * 997 + (wIdx + 1) * 131;
      const dy = ((seededUnit(seed) - 0.5) * 1.15 * jitterStrength).toFixed(2);
      const rot = ((seededUnit(seed + 11) - 0.5) * 2.1 * slantStrength).toFixed(2);
      const opacity = (1 - seededUnit(seed + 23) * 0.22 * pressureStrength).toFixed(2);
      return `<span style="display:inline-block;transform:translateY(${dy}mm) rotate(${rot}deg);opacity:${opacity};">${escapeHtml(tok)}</span>`;
    })
    .join('');
}

function renderCanvasElementsForPrint(elements, pageIndex, widthMm, heightMm, fontCss) {
  const items = (elements || []).filter((el) => (el.page ?? 0) === pageIndex);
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
        return `<text x="${el.x}" y="${el.y + 4}" fill="${color}" font-size="4.4" font-family="${escapeHtml(fontCss)}">${escapeHtml(el.text || '')}</text>`;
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
  inkOnly = true
}) {
  const { pages, linesPerPage } = paginateNoteLines(note, calibration, activeFont);
  const customFontDataUrl = activeFont?.isCustom ? getCustomFontDataUrl(activeFont.cssFamily) : null;
  const customFontRule = customFontDataUrl
    ? `@font-face { font-family: '${activeFont.cssFamily}'; src: url('${customFontDataUrl}') format('truetype'); }`
    : '';

  const fontCss = activeFont?.isCustom
    ? `'${activeFont.cssFamily}', cursive`
    : activeFont?.cssFamily || "'Kalam', cursive";

  const fontSizeMm = (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1);
  const wordGapEm = ((note.wordSpacing || 100) / 100) * 0.24;

  const pagesHtml = pages
    .map((lines, pageIdx) => {
      const rulesHtml =
        !inkOnly && paperPreset.ruled
          ? Array.from({ length: linesPerPage + 1 }, (_, i) => {
              const top = (calibration.marginTopMm + i * calibration.lineSpacingMm).toFixed(2);
              return `<div style="position:absolute;left:0;right:0;top:${top}mm;border-top:0.25mm solid #D1D1D6;"></div>`;
            }).join('') +
            `<div style="position:absolute;top:0;bottom:0;left:${calibration.marginLeftMm}mm;border-left:0.35mm solid #8E8E93;"></div>` +
            (paperPreset.doubleMargin
              ? `<div style="position:absolute;top:0;bottom:0;left:${(calibration.marginLeftMm + 1.4).toFixed(2)}mm;border-left:0.25mm solid #AEAEB2;"></div>`
              : '')
          : '';

      const headerHtml =
        note.showHeader && pageIdx === 0
          ? `<div style="position:absolute;left:${calibration.marginLeftMm + 2}mm;right:${calibration.marginRightMm}mm;top:${Math.max(4, calibration.marginTopMm - 15)}mm;display:flex;justify-content:space-between;font-size:${(fontSizeMm * 0.82).toFixed(2)}mm;line-height:1.15;">
              <div>
                <div>${escapeHtml(note.studentName ? `Name: ${note.studentName}` : '')}</div>
                <div>${escapeHtml(note.section ? `Section: ${note.section}` : '')}</div>
              </div>
              <div style="text-align:right;">
                <div>${escapeHtml(note.noteDate || '')}</div>
                <div>${escapeHtml(note.subject || '')}</div>
              </div>
            </div>`
          : '';

      const linesHtml = lines
        .map((lineText, lIdx) => {
          const baselineTopMm =
            calibration.marginTopMm +
            (lIdx + 1) * calibration.lineSpacingMm +
            (calibration.baselineShiftMm || 0) +
            (activeFont?.baselineBiasMm || 0);
          return `<div style="position:absolute;left:${calibration.marginLeftMm + 2.2}mm;right:${calibration.marginRightMm}mm;top:${(baselineTopMm - fontSizeMm * 0.92).toFixed(2)}mm;height:${calibration.lineSpacingMm}mm;line-height:${(fontSizeMm * 1.05).toFixed(2)}mm;white-space:nowrap;overflow:visible;">${renderHumanizedLineHtml(lineText, pageIdx * linesPerPage + lIdx, note)}</div>`;
        })
        .join('');

      const canvasSvg = renderCanvasElementsForPrint(
        canvasElements,
        pageIdx,
        calibration.paperWidthMm,
        calibration.paperHeightMm,
        fontCss
      );

      return `
        <div class="sheet" style="background:#ffffff;">
          ${rulesHtml}
          <div class="ink-layer" style="transform:translate(${calibration.offsetXMm}mm, ${calibration.offsetYMm}mm) scale(${(calibration.scaleX / 100).toFixed(4)}, ${(calibration.scaleY / 100).toFixed(4)}) rotate(${calibration.rotationDeg}deg);">
            ${headerHtml}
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
 * Export the current page (ruled lines + handwritten text + Excalidraw sketches) as a crisp high-res PNG!
 */
export function exportPageToPng({
  note,
  calibration,
  paperPreset,
  activeFont,
  lines,
  pageIndex,
  linesPerPage,
  canvasElements = []
}) {
  const dpiScale = 6; // 6 px per mm (~152 DPI crisp export)
  const w = Math.round(calibration.paperWidthMm * dpiScale);
  const h = Math.round(calibration.paperHeightMm * dpiScale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  if (paperPreset.ruled) {
    ctx.strokeStyle = '#D1D1D6';
    ctx.lineWidth = Math.max(1, 0.25 * dpiScale);
    for (let i = 0; i <= linesPerPage; i++) {
      const y = (calibration.marginTopMm + i * calibration.lineSpacingMm) * dpiScale;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#8E8E93';
    ctx.lineWidth = Math.max(1, 0.35 * dpiScale);
    ctx.beginPath();
    ctx.moveTo(calibration.marginLeftMm * dpiScale, 0);
    ctx.lineTo(calibration.marginLeftMm * dpiScale, h);
    ctx.stroke();
  }

  const fontCss = activeFont?.isCustom
    ? `'${activeFont.cssFamily}', cursive`
    : activeFont?.cssFamily || "'Kalam', cursive";
  const fontSizePx = (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1) * dpiScale;

  ctx.fillStyle = note.inkColor || '#111111';
  ctx.font = `${fontSizePx}px ${fontCss}`;
  ctx.textBaseline = 'alphabetic';

  if (note.showHeader && pageIndex === 0) {
    ctx.save();
    ctx.font = `${fontSizePx * 0.82}px ${fontCss}`;
    const hx = (calibration.marginLeftMm + 2) * dpiScale;
    const hy = Math.max(8, calibration.marginTopMm - 10) * dpiScale;
    if (note.studentName) ctx.fillText(`Name: ${note.studentName}`, hx, hy);
    if (note.section) ctx.fillText(`Section: ${note.section}`, hx, hy + fontSizePx * 0.95);
    ctx.textAlign = 'right';
    const rx = (calibration.paperWidthMm - calibration.marginRightMm) * dpiScale;
    if (note.noteDate) ctx.fillText(note.noteDate, rx, hy);
    if (note.subject) ctx.fillText(note.subject, rx, hy + fontSizePx * 0.95);
    ctx.restore();
  }

  lines.forEach((lineText, lIdx) => {
    const baseY =
      (calibration.marginTopMm +
        (lIdx + 1) * calibration.lineSpacingMm +
        (calibration.baselineShiftMm || 0) +
        (activeFont?.baselineBiasMm || 0)) *
      dpiScale;
    ctx.fillText(lineText, (calibration.marginLeftMm + 2.2) * dpiScale, baseY);
  });

  // Render Excalidraw canvas strokes & shapes onto PNG
  const pageEls = canvasElements.filter((el) => (el.page ?? 0) === pageIndex);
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
      ctx.font = `${4.4 * dpiScale}px ${fontCss}`;
      ctx.fillText(el.text || '', el.x * dpiScale, (el.y + 4) * dpiScale);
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
