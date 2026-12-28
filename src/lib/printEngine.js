import { TEMPLATE_CHARS, TEMPLATE_GRID, getCustomFontDataUrl } from './fontEngine.js';

/**
 * Deterministic PRNG per word/char index so handwriting humanization stays stable across renders & prints.
 */
export function seededUnit(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Compute how many lines fit on a physical page given the calibration profile.
 */
export function getLinesPerPage(calibration) {
  const printableHeight =
    calibration.paperHeightMm - calibration.marginTopMm - calibration.marginBottomMm;
  return Math.max(4, Math.floor(printableHeight / Math.max(4, calibration.lineSpacingMm)));
}

/**
 * Wrap note text cleanly onto physical ruled lines using accurate character-width estimation
 * based on fontSizePt, wordSpacing, and physical printable width in millimeters.
 */
export function paginateNoteLines(note, calibration) {
  const printableWidthMm = Math.max(
    45,
    calibration.paperWidthMm - calibration.marginLeftMm - calibration.marginRightMm
  );
  // 1 pt = 0.35278 mm. Typical handwritten character average width ≈ 0.44 * fontSizeMm
  const fontSizeMm = (note.fontSizePt || 14) * 0.35278;
  const avgCharMm = Math.max(1.5, fontSizeMm * 0.45 * ((note.wordSpacing || 100) / 100) * 0.94);
  const maxCharsPerLine = Math.max(16, Math.floor(printableWidthMm / avgCharMm));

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
      if (candidate.length > maxCharsPerLine && current.trim().length > 0) {
        logicalLines.push(current);
        // Slight hanging indent for bullet items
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

  return { pages, linesPerPage, maxCharsPerLine, totalLines: logicalLines.length };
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

  // Wait for custom fonts & Google fonts inside iframe before opening print dialog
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

/**
 * Print the user's handwritten notes with millimeter-exact calibration alignment!
 * inkOnly = true -> Prints PURE INK ONLY onto physical yellow pad / pad paper loaded in printer!
 * inkOnly = false -> Prints simulated ruled paper + handwritten ink (for bond paper / PDF export).
 */
export function printNotesDocument({ note, calibration, paperPreset, activeFont, inkOnly = true }) {
  const { pages, linesPerPage } = paginateNoteLines(note, calibration);
  const customFontDataUrl = activeFont?.isCustom ? getCustomFontDataUrl(activeFont.cssFamily) : null;
  const customFontRule = customFontDataUrl
    ? `@font-face { font-family: '${activeFont.cssFamily}'; src: url('${customFontDataUrl}') format('truetype'); }`
    : '';

  const fontSizeMm = (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1);
  const wordGapEm = ((note.wordSpacing || 100) / 100) * 0.24;

  const pagesHtml = pages
    .map((lines, pageIdx) => {
      const rulesHtml = !inkOnly && paperPreset.ruled
        ? Array.from({ length: linesPerPage + 1 }, (_, i) => {
            const top = (calibration.marginTopMm + i * calibration.lineSpacingMm).toFixed(2);
            return `<div style="position:absolute;left:0;right:0;top:${top}mm;border-top:0.25mm solid ${paperPreset.ruleColor};"></div>`;
          }).join('') +
          `<div style="position:absolute;top:0;bottom:0;left:${calibration.marginLeftMm}mm;border-left:0.35mm solid ${paperPreset.marginRuleColor};"></div>` +
          (paperPreset.doubleMargin
            ? `<div style="position:absolute;top:0;bottom:0;left:${(calibration.marginLeftMm + 1.4).toFixed(2)}mm;border-left:0.25mm solid ${paperPreset.marginRuleColor};"></div>`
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

      return `
        <div class="sheet" style="background:${inkOnly ? '#ffffff' : paperPreset.bgColor};">
          ${rulesHtml}
          <div class="ink-layer" style="transform:translate(${calibration.offsetXMm}mm, ${calibration.offsetYMm}mm) scale(${(calibration.scaleX / 100).toFixed(4)}, ${(calibration.scaleY / 100).toFixed(4)}) rotate(${calibration.rotationDeg}deg);">
            ${headerHtml}
            ${linesHtml}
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
      color: ${note.inkColor || '#1E1E1E'};
      font-family: ${activeFont?.isCustom ? `'${activeFont.cssFamily}', cursive` : activeFont?.cssFamily || "'Kalam', cursive"};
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
 * Print a minimal-ink precision Printer Alignment Calibration Test Sheet onto real physical paper!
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
        <div style="position:absolute;left:${calibration.marginLeftMm}mm;top:${y}mm;width:${(calibration.paperWidthMm - calibration.marginLeftMm - calibration.marginRightMm).toFixed(1)}mm;border-top:0.25mm dashed #8E351C;"></div>
        <div style="position:absolute;left:${(calibration.marginLeftMm + 2).toFixed(1)}mm;top:${(Number(y) - 4.4).toFixed(2)}mm;font-family:'Kalam',cursive;font-size:4.4mm;color:#1E1E1E;">
          Line ${lineNum} — Baseline check: The quick brown fox jumps cleanly on line ${lineNum}.
        </div>
        <div style="position:absolute;right:${calibration.marginRightMm}mm;top:${(Number(y) - 2.6).toFixed(2)}mm;font-family:monospace;font-size:2.4mm;color:#8E351C;">
          L${lineNum} |
        </div>
      `;
    })
    .join('');

  // Vertical millimeter ruler ticks (-5mm to +5mm around Line 1)
  const tickHtml = Array.from({ length: 11 }, (_, idx) => {
    const delta = idx - 5;
    const y = (calibration.marginTopMm + calibration.lineSpacingMm + delta).toFixed(2);
    const tickW = delta === 0 ? 7 : 4;
    return `
      <div style="position:absolute;left:${Math.max(2, calibration.marginLeftMm - tickW - 1)}mm;top:${y}mm;width:${tickW}mm;border-top:${delta === 0 ? '0.4mm solid #8E351C' : '0.2mm solid #2C3E50'};"></div>
      ${delta % 2 === 0 || delta === 0 ? `<div style="position:absolute;left:${Math.max(1, calibration.marginLeftMm - 14)}mm;top:${(Number(y) - 1.4).toFixed(2)}mm;font-family:monospace;font-size:2mm;color:#2C3E50;">${delta > 0 ? `+${delta}` : delta}</div>` : ''}
    `;
  }).join('');

  // 100mm physical scale verification bar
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
      <!-- Top Margin Crosshair at Red Margin x Line 1 -->
      <div style="position:absolute;left:${calibration.marginLeftMm}mm;top:${Math.max(2, calibration.marginTopMm - 6)}mm;height:${(calibration.paperHeightMm - calibration.marginTopMm - calibration.marginBottomMm + 8).toFixed(1)}mm;border-left:0.35mm solid #8E351C;"></div>
      <div style="position:absolute;left:${Math.max(4, calibration.marginLeftMm - 8)}mm;top:${calibration.marginTopMm}mm;width:16mm;border-top:0.35mm solid #8E351C;"></div>

      <!-- Calibration Metadata & 100mm Scale Ruler -->
      <div style="position:absolute;left:${calibration.marginLeftMm + 3}mm;top:${scaleBarY - 6}mm;font-family:monospace;font-size:2.6mm;color:#2C3E50;">
        SULAT CALIBRATION • ${escapeHtml(paperPreset.name)} (${calibration.paperWidthMm}×${calibration.paperHeightMm}mm) • Offset (${calibration.offsetXMm >= 0 ? '+' : ''}${calibration.offsetXMm}mm, ${calibration.offsetYMm >= 0 ? '+' : ''}${calibration.offsetYMm}mm) • Pitch ${calibration.lineSpacingMm}mm • Scale ${calibration.scaleX}%/${calibration.scaleY}% • Skew ${calibration.rotationDeg}°
      </div>
      <div style="position:absolute;left:${calibration.marginLeftMm + 3}mm;top:${scaleBarY}mm;width:100mm;height:2.4mm;border-bottom:0.35mm solid #2C3E50;border-left:0.35mm solid #2C3E50;border-right:0.35mm solid #2C3E50;">
        <span style="position:absolute;right:1mm;top:-2.8mm;font-family:monospace;font-size:2.1mm;color:#2C3E50;">← Measure with ruler: exactly 100 mm →</span>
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
 * Print the official Sulat A4 Handwriting Glyph Template Sheet (with 4 corner fiducials + non-photo cyan guides).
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
      padding: 12mm 12mm 12mm 12mm;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-bottom: 6mm;
      border-bottom: 0.4mm solid #2C3E50;
      padding-bottom: 3mm;
    }
    .title { font-family: Georgia, serif; font-size: 16pt; font-weight: 700; color: #2C3E50; }
    .sub { font-size: 8.5pt; color: #555; margin-top: 1mm; }
    .grid-wrap {
      position: relative;
      padding: 4.5mm;
    }
    .fid {
      position: absolute;
      width: 4.5mm;
      height: 4.5mm;
      background: #111111;
    }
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
    .cell {
      border: 0.35mm solid #8EC2E6;
      display: flex;
      flex-direction: column;
      background: #fff;
    }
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
    .cell-body {
      position: relative;
      flex: 1;
    }
    .guide-cap {
      position: absolute; left: 1.5mm; right: 1.5mm; top: 18%;
      border-top: 0.2mm dashed #C4E1F5;
    }
    .guide-x {
      position: absolute; left: 1.5mm; right: 1.5mm; top: 44%;
      border-top: 0.2mm dashed #C4E1F5;
    }
    .guide-base {
      position: absolute; left: 1.5mm; right: 1.5mm; top: 76%;
      border-top: 0.3mm solid #9AC9EA;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="title">Sulat — Handwriting Font Template</div>
        <div class="sub">Write each character inside its box with a dark black or navy pen, resting letters on the solid blue baseline. Keep the 4 black corner squares visible when scanning or photographing.</div>
      </div>
      <div style="font-size:8pt;color:#8E351C;font-weight:600;">A4 • 100% Scale</div>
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
