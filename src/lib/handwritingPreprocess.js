/**
 * Computer-vision preprocessing and line segmentation tailored for real
 * handwritten notes (yellow pads, ruled notebooks, CamScanner PDFs, phone photos).
 *
 * Pipeline:
 * 1. Load at high resolution (up to 2600px) so tiny handwritten lines remain legible.
 * 2. Remove red/pink vertical margin lines & faint cyan/blue ruled lines by color.
 * 3. Normalize uneven paper illumination via fast 2D integral-image local background.
 * 4. Remove gray/dark horizontal ruled notebook lines while preserving crossing ink strokes.
 * 5. Auto-crop scanner borders & corner watermarks (e.g. CamScanner badge).
 * 6. Auto-deskew tilted pages (-4.5° to +4.5°) using horizontal projection sharpness.
 * 7. Segment into individual lines, split merged ascender/descender lines & 2-column bands,
 *    and split extra-wide dense lines at natural word gaps so TrOCR's 384px encoder reads
 *    every word at full crispness.
 */

function loadHtmlImage(fileOrUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image for OCR.'));

    if (typeof fileOrUrl === 'string') {
      img.src = fileOrUrl;
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('Could not read uploaded image file.'));
      reader.readAsDataURL(fileOrUrl);
    }
  });
}

/**
 * Fast 2D summed-area table (integral image) over a Float32/Uint8 array of size w * h.
 */
function buildIntegral(gray, w, h) {
  const stride = w + 1;
  const sat = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const srcRow = y * w;
    const dstRow = (y + 1) * stride;
    const prevRow = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += gray[srcRow + x];
      sat[dstRow + x + 1] = sat[prevRow + x + 1] + rowSum;
    }
  }
  return sat;
}

function boxMean(sat, w, h, x, y, r) {
  const stride = w + 1;
  const x0 = Math.max(0, x - r);
  const y0 = Math.max(0, y - r);
  const x1 = Math.min(w, x + r + 1);
  const y1 = Math.min(h, y + r + 1);
  const area = (x1 - x0) * (y1 - y0);
  if (area <= 0) return 255;
  const sum =
    sat[y1 * stride + x1] -
    sat[y0 * stride + x1] -
    sat[y1 * stride + x0] +
    sat[y0 * stride + x0];
  return sum / area;
}

/**
 * Normalize paper background, remove red margin lines & ruled lines,
 * and return a crisp grayscale-on-white canvas.
 */
function cleanHandwrittenCanvas(img) {
  const maxDim = 2600;
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(1, natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Step 1: Detect red/pink vertical margin columns & suppress faint colored rulings
  const redColCount = new Int32Array(w);
  const gray = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const i = (rowOff + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];

      // Red/pink margin line pixel
      const isRedMargin = r > 125 && r - g > 28 && r - b > 24;
      if (isRedMargin) {
        redColCount[x]++;
        gray[rowOff + x] = 250;
        continue;
      }

      // Faint light-blue / cyan notebook ruling line (preserves darker blue pen ink)
      if (b > r + 15 && b > 170 && g > 160 && r > 115) {
        gray[rowOff + x] = 252;
        continue;
      }

      // Weighted luminance emphasizing blue/black ink contrast against warm yellow pads
      gray[rowOff + x] = 0.34 * r + 0.56 * g + 0.1 * b;
    }
  }

  // Erase persistent vertical red margin line columns completely
  const redThreshold = Math.max(25, h * 0.18);
  for (let x = 0; x < w; x++) {
    if (redColCount[x] >= redThreshold) {
      const xStart = Math.max(0, x - 2);
      const xEnd = Math.min(w - 1, x + 2);
      for (let xx = xStart; xx <= xEnd; xx++) {
        for (let y = 0; y < h; y++) {
          const idx = y * w + xx;
          // Preserve very dark black ink crossing the red margin line
          if (gray[idx] > 95) {
            gray[idx] = 255;
          }
        }
      }
    }
  }

  // Step 2: Fast local illumination normalization using integral image
  const sat = buildIntegral(gray, w, h);
  const bgRadius = Math.max(18, Math.min(44, Math.round(Math.min(w, h) * 0.025)));
  const norm = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const gVal = gray[rowOff + x];
      const localMean = boxMean(sat, w, h, x, y, bgRadius);
      // Local paper white sits slightly above mean (since ink pulls mean down)
      const localPaper = Math.max(90, Math.min(255, localMean * 1.07));
      const ratio = gVal / localPaper;

      // Smooth S-like ink boost: background (>= 0.90) snaps cleanly to 255, ink strokes stay sharp & smooth
      let outVal;
      if (ratio >= 0.90) {
        outVal = 255;
      } else if (ratio <= 0.48) {
        outVal = Math.max(0, Math.round((ratio / 0.48) * 52));
      } else {
        const t = (ratio - 0.48) / (0.90 - 0.48);
        outVal = Math.round(52 + t * t * 203);
      }
      norm[rowOff + x] = outVal;
    }
  }

  // Step 3: Stroke-preserving horizontal ruled-line removal
  // Detects thin horizontal rows with long continuous dark runs (> 26% of page width)
  const minRunForRule = Math.max(90, Math.round(w * 0.24));
  const ruledRows = new Uint8Array(h);

  for (let y = 2; y < h - 2; y++) {
    const rowOff = y * w;
    let curRun = 0;
    let maxRun = 0;
    let darkCount = 0;
    for (let x = 0; x < w; x++) {
      if (norm[rowOff + x] < 215) {
        darkCount++;
        curRun++;
        if (curRun > maxRun) maxRun = curRun;
      } else {
        curRun = 0;
      }
    }
    if (maxRun >= minRunForRule || darkCount > w * 0.62) {
      ruledRows[y] = 1;
    }
  }

  // Lift ruled-line pixels ONLY where vertical letter strokes do not cross above/below
  for (let y = 3; y < h - 3; y++) {
    if (!ruledRows[y]) continue;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      if (norm[rowOff + x] >= 230) continue;
      // Check ink 3px above and 3px below (skipping adjacent ruled rows)
      const above = Math.min(norm[(y - 3) * w + x], norm[(y - 2) * w + x]);
      const below = Math.min(norm[(y + 2) * w + x], norm[(y + 3) * w + x]);
      const hasVerticalCrossing = above < 195 || below < 195;
      if (!hasVerticalCrossing) {
        norm[rowOff + x] = 255;
      }
    }
  }

  // Write cleaned grayscale pixels back to canvas
  for (let i = 0; i < w * h; i++) {
    const v = norm[i];
    const p = i * 4;
    d[p] = v;
    d[p + 1] = v;
    d[p + 2] = v;
    d[p + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);

  return { canvas, norm, w, h };
}

/**
 * Estimate page tilt angle (-4.5° to +4.5°) via horizontal projection variance.
 */
function estimateDeskewAngle(norm, w, h) {
  const dsW = Math.min(360, w);
  const scale = dsW / w;
  const dsH = Math.max(40, Math.round(h * scale));

  // Build compact ink point list (sampled for speed)
  const ptsX = [];
  const ptsY = [];
  const stepX = Math.max(1, Math.round(1 / scale));
  const stepY = Math.max(1, Math.round(1 / scale));
  const marginX = Math.round(w * 0.04);
  const marginY = Math.round(h * 0.03);

  for (let y = marginY; y < h - marginY; y += stepY) {
    const rowOff = y * w;
    for (let x = marginX; x < w - marginX; x += stepX) {
      if (norm[rowOff + x] < 175) {
        ptsX.push(x * scale - dsW * 0.5);
        ptsY.push(y * scale - dsH * 0.5);
      }
    }
  }

  if (ptsX.length < 120) return 0;

  let bestAngle = 0;
  let bestScore = -1;
  const bins = new Int32Array(dsH + 40);

  for (let deg = -4.5; deg <= 4.501; deg += 0.75) {
    const rad = (deg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    bins.fill(0);

    for (let i = 0; i < ptsX.length; i++) {
      const ry = Math.round(ptsX[i] * sinA + ptsY[i] * cosA + dsH * 0.5 + 20);
      if (ry >= 0 && ry < bins.length) {
        bins[ry]++;
      }
    }

    // Sharp horizontal text lines produce high sum of squared row counts
    let score = 0;
    for (let b = 0; b < bins.length; b++) {
      score += bins[b] * bins[b];
    }
    if (score > bestScore) {
      bestScore = score;
      bestAngle = deg;
    }
  }

  return Math.abs(bestAngle) >= 0.75 ? -bestAngle : 0;
}

function rotateCanvas(srcCanvas, angleDeg) {
  if (!angleDeg || Math.abs(angleDeg) < 0.5) return srcCanvas;
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate((angleDeg * Math.PI) / 180);
  ctx.drawImage(srcCanvas, -w / 2, -h / 2);
  return out;
}

function extractGrayArray(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    gray[i] = data[i * 4];
  }
  return { gray, w, h };
}

/**
 * Recursively split an over-tall band (touching ascenders/descenders from 2+ lines)
 * at its deepest horizontal ink valley.
 */
function splitTallBand(rowInk, y0, y1, targetHeight) {
  const bandH = y1 - y0 + 1;
  if (bandH <= targetHeight * 1.72 || bandH < 24) {
    return [{ y0, y1 }];
  }

  // Search middle 28%..72% for lowest ink valley
  const searchStart = y0 + Math.floor(bandH * 0.28);
  const searchEnd = y0 + Math.ceil(bandH * 0.72);
  let minVal = Infinity;
  let splitY = Math.floor((y0 + y1) / 2);

  for (let y = searchStart; y <= searchEnd; y++) {
    const val = rowInk[y] + (rowInk[y - 1] || 0) * 0.5 + (rowInk[y + 1] || 0) * 0.5;
    if (val < minVal) {
      minVal = val;
      splitY = y;
    }
  }

  if (splitY - y0 < 8 || y1 - splitY < 8) {
    return [{ y0, y1 }];
  }

  return [
    ...splitTallBand(rowInk, y0, splitY, targetHeight),
    ...splitTallBand(rowInk, splitY + 1, y1, targetHeight)
  ];
}

/**
 * Split a long single-line horizontal span into balanced word-aligned chunks
 * so TrOCR's 384px vision encoder never crushes tiny handwriting on wide pages.
 */
function splitLongLineIntoChunks(colInk, x0, x1, lineH, maxAspect = 11.5) {
  const width = x1 - x0 + 1;
  const aspect = width / Math.max(12, lineH);
  if (aspect <= maxAspect || width < 260) {
    return [{ x0, x1 }];
  }

  // Find widest pure-white (or lowest-ink) gap near the center (35%..65%)
  const searchL = x0 + Math.floor(width * 0.34);
  const searchR = x0 + Math.ceil(width * 0.66);

  let bestGapStart = -1;
  let bestGapLen = 0;
  let curStart = -1;

  for (let x = searchL; x <= searchR; x++) {
    if (colInk[x] === 0) {
      if (curStart === -1) curStart = x;
    } else if (curStart !== -1) {
      const len = x - curStart;
      if (len > bestGapLen) {
        bestGapLen = len;
        bestGapStart = curStart;
      }
      curStart = -1;
    }
  }
  if (curStart !== -1) {
    const len = searchR - curStart + 1;
    if (len > bestGapLen) {
      bestGapLen = len;
      bestGapStart = curStart;
    }
  }

  let splitX;
  if (bestGapStart !== -1 && bestGapLen >= 2) {
    splitX = bestGapStart + Math.floor(bestGapLen / 2);
  } else {
    // Fallback: lowest-ink column near midpoint
    let minInk = Infinity;
    splitX = Math.floor((x0 + x1) / 2);
    for (let x = searchL; x <= searchR; x++) {
      if (colInk[x] < minInk) {
        minInk = colInk[x];
        splitX = x;
      }
    }
  }

  // Trim tight around ink on each half
  let leftEnd = splitX;
  while (leftEnd > x0 && colInk[leftEnd] === 0) leftEnd--;
  let rightStart = splitX + 1;
  while (rightStart < x1 && colInk[rightStart] === 0) rightStart++;

  if (leftEnd - x0 < 16 || x1 - rightStart < 16) {
    return [{ x0, x1 }];
  }

  return [
    ...splitLongLineIntoChunks(colInk, x0, leftEnd, lineH, maxAspect),
    ...splitLongLineIntoChunks(colInk, rightStart, x1, lineH, maxAspect)
  ];
}

/**
 * Detect individual handwritten text lines, handle 2-column sections,
 * and crop crisp padded line chunks for OCR.
 */
function segmentTextLines(canvas) {
  const { gray, w, h } = extractGrayArray(canvas);
  const borderX = Math.max(4, Math.round(w * 0.015));
  const borderY = Math.max(4, Math.round(h * 0.012));

  // 1. Horizontal ink projection
  const rowInk = new Int32Array(h);
  for (let y = borderY; y < h - borderY; y++) {
    const rowOff = y * w;
    let count = 0;
    for (let x = borderX; x < w - borderX; x++) {
      if (gray[rowOff + x] < 185) count++;
    }
    rowInk[y] = count;
  }

  // Light 3-row smoothing to bridge tiny horizontal gaps inside broken letters
  const smoothRow = new Float32Array(h);
  for (let y = 1; y < h - 1; y++) {
    smoothRow[y] = rowInk[y - 1] * 0.25 + rowInk[y] * 0.5 + rowInk[y + 1] * 0.25;
  }

  // Adaptive row ink threshold
  const nonZero = [];
  for (let y = borderY; y < h - borderY; y++) {
    if (smoothRow[y] > 1) nonZero.push(smoothRow[y]);
  }
  if (nonZero.length === 0) return [];
  nonZero.sort((a, b) => a - b);
  const medInk = nonZero[Math.floor(nonZero.length * 0.5)] || 10;
  const rowThresh = Math.max(2.5, Math.min(18, medInk * 0.085));

  // 2. Collect raw horizontal bands
  const rawBands = [];
  let inBand = false;
  let bandStart = 0;

  for (let y = borderY; y < h - borderY; y++) {
    if (smoothRow[y] >= rowThresh) {
      if (!inBand) {
        inBand = true;
        bandStart = y;
      }
    } else if (inBand) {
      inBand = false;
      const bandEnd = y - 1;
      if (bandEnd - bandStart + 1 >= 7) {
        rawBands.push({ y0: bandStart, y1: bandEnd });
      }
    }
  }
  if (inBand && h - borderY - bandStart >= 7) {
    rawBands.push({ y0: bandStart, y1: h - borderY - 1 });
  }

  if (rawBands.length === 0) return [];

  // Merge tiny accent/dot bands (e.g. dotted 'i' or accent) sitting 1-4px above a line
  const mergedBands = [];
  for (const band of rawBands) {
    const prev = mergedBands[mergedBands.length - 1];
    const bandH = band.y1 - band.y0 + 1;
    if (prev && band.y0 - prev.y1 <= 4 && (bandH < 12 || prev.y1 - prev.y0 + 1 < 12)) {
      prev.y1 = band.y1;
    } else {
      mergedBands.push({ ...band });
    }
  }

  // Median line height for splitting touching lines
  const heights = mergedBands.map((b) => b.y1 - b.y0 + 1).sort((a, b) => a - b);
  const medianH = Math.max(14, heights[Math.floor(heights.length * 0.5)] || 24);

  const splitBands = [];
  for (const b of mergedBands) {
    splitBands.push(...splitTallBand(rowInk, b.y0, b.y1, medianH));
  }

  // 3. Build horizontal crops + detect 2-column rows & CamScanner bottom-right watermark
  const lines = [];
  const cropCanvas = document.createElement('canvas');
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });

  for (let idx = 0; idx < splitBands.length; idx++) {
    const { y0, y1 } = splitBands[idx];
    const lineH = y1 - y0 + 1;
    if (lineH < 8) continue;

    // Column ink projection for this band
    const colInk = new Int32Array(w);
    let totalInk = 0;
    for (let x = borderX; x < w - borderX; x++) {
      let c = 0;
      for (let y = y0; y <= y1; y++) {
        if (gray[y * w + x] < 185) c++;
      }
      colInk[x] = c;
      totalInk += c;
    }

    if (totalInk < Math.max(18, lineH * 1.4)) continue;

    // Tight horizontal bounds
    let x0 = borderX;
    while (x0 < w - borderX && colInk[x0] === 0) x0++;
    let x1 = w - borderX - 1;
    while (x1 > x0 && colInk[x1] === 0) x1--;

    if (x1 - x0 < 10) continue;

    // Ignore isolated bottom-right scanner watermark badge (e.g. CamScanner logo)
    if (y0 > h * 0.92 && x0 > w * 0.68 && x1 - x0 < w * 0.28) {
      continue;
    }

    // Check for wide internal 2-column split (e.g. "Economic Impact | Social Impact")
    const colGapMin = Math.max(58, Math.round(lineH * 3.4), Math.round(w * 0.11));
    const segments = [];
    let segStart = x0;
    let gapRun = 0;
    let gapStart = -1;

    for (let x = x0; x <= x1; x++) {
      if (colInk[x] === 0) {
        if (gapStart === -1) gapStart = x;
        gapRun++;
      } else {
        if (gapRun >= colGapMin && gapStart - segStart >= 24 && x1 - x >= 24) {
          segments.push({ x0: segStart, x1: gapStart - 1 });
          segStart = x;
        }
        gapRun = 0;
        gapStart = -1;
      }
    }
    segments.push({ x0: segStart, x1 });

    // For each column segment on this row, split super-wide lines into word-aligned chunks
    for (let colIdx = 0; colIdx < segments.length; colIdx++) {
      const seg = segments[colIdx];
      const chunks = splitLongLineIntoChunks(colInk, seg.x0, seg.x1, lineH, 11.5);
      const renderedChunks = [];

      for (const ch of chunks) {
        let chunkInk = 0;
        for (let x = ch.x0; x <= ch.x1; x++) chunkInk += colInk[x];
        if (chunkInk < Math.max(12, Math.round(lineH * 0.65))) continue;

        const chW = ch.x1 - ch.x0 + 1;
        // Generous padding so first/last letters and ascenders/descenders are never clipped
        const padX = Math.max(14, Math.round(lineH * 0.45));
        const padY = Math.max(8, Math.round(lineH * 0.28));
        const sx = Math.max(0, ch.x0 - Math.round(padX * 0.3));
        const sy = Math.max(0, y0 - Math.round(padY * 0.35));
        const sw = Math.min(w - sx, chW + Math.round(padX * 0.6));
        const sh = Math.min(h - sy, lineH + Math.round(padY * 0.7));

        // Upscale tiny lines so vertical stroke resolution is crisp (min ~56px tall)
        const minTargetH = 56;
        const maxTargetH = 112;
        let outScale = 1;
        if (sh < minTargetH) outScale = Math.min(2.6, minTargetH / sh);
        else if (sh > maxTargetH) outScale = maxTargetH / sh;

        const outW = Math.max(32, Math.round(sw * outScale) + padX * 2);
        const outH = Math.max(32, Math.round(sh * outScale) + padY * 2);

        cropCanvas.width = outW;
        cropCanvas.height = outH;
        cropCtx.fillStyle = '#ffffff';
        cropCtx.fillRect(0, 0, outW, outH);
        cropCtx.imageSmoothingEnabled = true;
        cropCtx.imageSmoothingQuality = 'high';
        cropCtx.drawImage(
          canvas,
          sx,
          sy,
          sw,
          sh,
          padX,
          padY,
          Math.round(sw * outScale),
          Math.round(sh * outScale)
        );

        renderedChunks.push({
          dataUrl: cropCanvas.toDataURL('image/png'),
          x: ch.x0,
          y: y0,
          w: chW,
          h: lineH
        });
      }

      if (renderedChunks.length > 0) {
        lines.push({
          lineIndex: lines.length,
          rowGroup: idx,
          column: colIdx,
          isTwoColumn: segments.length > 1,
          chunks: renderedChunks
        });
      }
    }
  }

  return lines;
}

/**
 * Full preprocessing entrypoint:
 * Returns cleaned full-page dataUrl (for Tesseract fallback / printed mode)
 * AND segmented crisp line chunks (for TrOCR Handwriting AI).
 */
export async function preprocessPageForOcr(fileOrUrl) {
  const img = await loadHtmlImage(fileOrUrl);
  const { canvas: cleaned, norm, w, h } = cleanHandwrittenCanvas(img);
  const deskewAngle = estimateDeskewAngle(norm, w, h);
  const deskewed = rotateCanvas(cleaned, deskewAngle);
  const lines = segmentTextLines(deskewed);

  return {
    cleanedDataUrl: deskewed.toDataURL('image/png'),
    deskewAngle,
    width: deskewed.width,
    height: deskewed.height,
    lines
  };
}
