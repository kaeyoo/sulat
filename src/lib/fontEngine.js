import * as opentype from 'opentype.js';

export const TEMPLATE_CHARS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H',
  'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P',
  'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X',
  'Y', 'Z', 'a', 'b', 'c', 'd', 'e', 'f',
  'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n',
  'o', 'p', 'q', 'r', 's', 't', 'u', 'v',
  'w', 'x', 'y', 'z', '0', '1', '2', '3',
  '4', '5', '6', '7', '8', '9', '.', ',',
  '?', '!', '-', ':', ';', '(', ')', "'"
];

export const TEMPLATE_GRID = {
  cols: 8,
  rows: 9,
  // Relative inside the 4-fiducial inner box (0..1)
  headerFraction: 0.22, // top label strip inside each cell (ignored during ink capture)
  baselineFraction: 0.76 // baseline y within capture region (0=top, 1=bottom)
};

// Track loaded FontFace objects to avoid duplicates
const loadedFontFaces = new Map();
const fontBlobUrls = new Map();

/**
 * Convert a binary ink grid (width x height, 1 = ink, 0 = paper)
 * into clean closed vector contour polygons in normalized glyph coordinates (0..1000).
 * Uses directed boundary-edge chaining + Chaikin smoothing for authentic organic ink outlines.
 */
export function bitmapToContours(binary, width, height, options = {}) {
  const {
    padLeft = 0,
    padTop = 0,
    scale = 1,
    baselineY = 0.78 * height,
    smoothingPasses = 2,
    simplifyTol = 1.15
  } = options;

  // Build directed boundary edges around ink pixels so every pixel has CW/CCW closed edges
  const adj = new Map();
  const addEdge = (x1, y1, x2, y2) => {
    const key = `${x1},${y1}`;
    let list = adj.get(key);
    if (!list) {
      list = [];
      adj.set(key, list);
    }
    list.push([x2, y2]);
  };

  const at = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return binary[y * width + x];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!at(x, y)) continue;
      // Outer boundary edges (clockwise in screen space, which becomes CCW in font Y-up space)
      if (!at(x, y - 1)) addEdge(x, y, x + 1, y);
      if (!at(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) addEdge(x, y + 1, x, y);
    }
  }

  const rawLoops = [];
  for (const [startKey, neighbors] of adj.entries()) {
    while (neighbors.length > 0) {
      const [sx, sy] = startKey.split(',').map(Number);
      const next = neighbors.pop();
      const loop = [[sx, sy]];
      let cx = next[0];
      let cy = next[1];
      let px = sx;
      let py = sy;
      let guard = 0;

      while (!(cx === sx && cy === sy) && guard < 12000) {
        guard++;
        loop.push([cx, cy]);
        const list = adj.get(`${cx},${cy}`);
        if (!list || list.length === 0) break;

        // Prefer turning right/straight to keep outer and hole loops cleanly separated
        let bestIdx = 0;
        if (list.length > 1) {
          const dx = cx - px;
          const dy = cy - py;
          let bestScore = -999;
          for (let i = 0; i < list.length; i++) {
            const ndx = list[i][0] - cx;
            const ndy = list[i][1] - cy;
            const cross = dx * ndy - dy * ndx;
            const dot = dx * ndx + dy * ndy;
            const score = cross > 0 ? 3 : dot > 0 ? 2 : 1;
            if (score > bestScore) {
              bestScore = score;
              bestIdx = i;
            }
          }
        }
        const chosen = list.splice(bestIdx, 1)[0];
        px = cx;
        py = cy;
        cx = chosen[0];
        cy = chosen[1];
      }

      if (loop.length >= 4) {
        rawLoops.push(removeCollinear(loop));
      }
    }
  }

  // Smooth & simplify loops and convert to font coordinate space (y-up, baseline at y=0)
  const contours = [];
  for (const loop of rawLoops) {
    let pts = loop;
    for (let p = 0; p < smoothingPasses; p++) {
      pts = chaikinClosed(pts);
    }
    pts = simplifyClosed(pts, simplifyTol);
    if (pts.length < 3) continue;

    // Filter microscopic dust specks (area check)
    const area = Math.abs(polygonArea(pts));
    if (area < 2.2) continue;

    // Transform into font coordinate space (unitsPerEm = 1000)
    const fontPts = pts.map(([x, y]) => [
      Math.round((x - padLeft) * scale),
      Math.round((baselineY - y) * scale)
    ]);
    contours.push(fontPts);
  }

  return contours;
}

function removeCollinear(pts) {
  if (pts.length < 4) return pts;
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const cross = (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
    if (cross !== 0) out.push(cur);
  }
  return out.length >= 3 ? out : pts;
}

function chaikinClosed(pts) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
    out.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
  }
  return out;
}

function simplifyClosed(pts, tol) {
  if (pts.length <= 6) return pts;
  const tolSq = tol * tol;
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const last = out[out.length - 1];
    const dx = pts[i][0] - last[0];
    const dy = pts[i][1] - last[1];
    if (dx * dx + dy * dy >= tolSq) {
      out.push(pts[i]);
    }
  }
  return out;
}

function polygonArea(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

/**
 * Convert user-drawn pen strokes on a square pad (0..padSize) into clean binary bitmap -> contours.
 * Rasterizing strokes at 84x84 and running bitmapToContours guarantees self-intersecting strokes
 * merge cleanly without overlapping XOR holes in TrueType rendering!
 */
export function strokesToGlyphData(strokes, padSize = 240, strokeWidth = 10, baselineRatio = 0.75) {
  const res = 84;
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, res, res);
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const scaledWidth = Math.max(2.6, (strokeWidth / padSize) * res);
  ctx.lineWidth = scaledWidth;

  for (const stroke of strokes) {
    if (!stroke || stroke.length === 0) continue;
    if (stroke.length === 1) {
      const [x, y] = stroke[0];
      ctx.beginPath();
      ctx.arc((x / padSize) * res, (y / padSize) * res, scaledWidth * 0.52, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo((stroke[0][0] / padSize) * res, (stroke[0][1] / padSize) * res);
    for (let i = 1; i < stroke.length; i++) {
      ctx.lineTo((stroke[i][0] / padSize) * res, (stroke[i][1] / padSize) * res);
    }
    ctx.stroke();
  }

  return extractGlyphFromCanvas(canvas, { baselineRatio, threshold: 170 });
}

/**
 * Extract a single glyph's vector contours & advanceWidth from a small grayscale/color canvas.
 */
export function extractGlyphFromCanvas(canvas, options = {}) {
  const { baselineRatio = 0.76, threshold = 155, stripBlueRed = false } = options;
  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, width, height).data;

  const binary = new Uint8Array(width * height);
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let inkPixels = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = imgData[idx];
      const g = imgData[idx + 1];
      const b = imgData[idx + 2];
      const a = imgData[idx + 3];
      if (a < 30) continue;

      if (stripBlueRed) {
        // Ignore cyan/blue template guide boxes & red margin lines
        const isLightBlue = b > r + 22 && b > 140 && g > 125;
        const isLightRed = r > g + 28 && r > b + 28 && r > 155;
        if (isLightBlue || isLightRed) continue;
      }

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < threshold) {
        binary[y * width + x] = 1;
        inkPixels++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (inkPixels < 6 || maxX < minX) {
    return null;
  }

  const fontScale = 920 / height;
  const sideBearing = 55;
  const glyphPixelWidth = maxX - minX + 1;
  const advanceWidth = Math.max(
    220,
    Math.min(920, Math.round(glyphPixelWidth * fontScale + sideBearing * 2))
  );

  const contours = bitmapToContours(binary, width, height, {
    padLeft: minX - sideBearing / fontScale,
    scale: fontScale,
    baselineY: baselineRatio * height,
    smoothingPasses: 2,
    simplifyTol: 1.05
  });

  if (contours.length === 0) return null;

  return {
    contours,
    advanceWidth,
    width: Math.round(glyphPixelWidth * fontScale),
    inkPixels
  };
}

/**
 * Extract all glyphs from a scanned or photographed Sulat Printable Glyph Template.
 * Automatically detects the dark registration frame (or uses user trim box),
 * strips light blue/cyan guide lines, and extracts each cell into vector contours.
 */
export function extractGlyphsFromTemplateImage(img, options = {}) {
  const {
    threshold = 158,
    cropInset = { top: 0, right: 0, bottom: 0, left: 0 },
    autoDetectFrame = true
  } = options;

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const maxW = 1600;
  const scaleDown = srcW > maxW ? maxW / srcW : 1;
  const w = Math.round(srcW * scaleDown);
  const h = Math.round(srcH * scaleDown);

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = w;
  fullCanvas.height = h;
  const fctx = fullCanvas.getContext('2d', { willReadFrequently: true });
  fctx.drawImage(img, 0, 0, w, h);

  let boxX = Math.round(w * (0.04 + cropInset.left));
  let boxY = Math.round(h * (0.11 + cropInset.top));
  let boxW = Math.round(w * (0.92 - cropInset.left - cropInset.right));
  let boxH = Math.round(h * (0.83 - cropInset.top - cropInset.bottom));

  if (autoDetectFrame) {
    const detected = detectTemplateFiducialBox(fctx, w, h);
    if (detected) {
      boxX = detected.x;
      boxY = detected.y;
      boxW = detected.width;
      boxH = detected.height;
    }
  }

  const cellW = boxW / TEMPLATE_GRID.cols;
  const cellH = boxH / TEMPLATE_GRID.rows;
  const glyphs = {};
  let capturedCount = 0;

  const cellCanvas = document.createElement('canvas');
  cellCanvas.width = 84;
  cellCanvas.height = 84;
  const cctx = cellCanvas.getContext('2d', { willReadFrequently: true });

  for (let i = 0; i < TEMPLATE_CHARS.length; i++) {
    const ch = TEMPLATE_CHARS[i];
    const col = i % TEMPLATE_GRID.cols;
    const row = Math.floor(i / TEMPLATE_GRID.cols);

    // Inset slightly inside cell walls & below the printed character header label
    const sx = boxX + col * cellW + cellW * 0.08;
    const sy = boxY + row * cellH + cellH * (TEMPLATE_GRID.headerFraction + 0.04);
    const sw = cellW * 0.84;
    const sh = cellH * (1 - TEMPLATE_GRID.headerFraction - 0.1);

    cctx.fillStyle = '#ffffff';
    cctx.fillRect(0, 0, 84, 84);
    cctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, 84, 84);

    const extracted = extractGlyphFromCanvas(cellCanvas, {
      baselineRatio: TEMPLATE_GRID.baselineFraction,
      threshold,
      stripBlueRed: true
    });

    if (extracted) {
      glyphs[ch] = extracted;
      capturedCount++;
    }
  }

  return {
    glyphs,
    capturedCount,
    detectedBox: { x: boxX / w, y: boxY / h, width: boxW / w, height: boxH / h }
  };
}

/**
 * Finds the outer black fiducial corner markers on the official Sulat Template sheet.
 */
function detectTemplateFiducialBox(ctx, w, h) {
  const data = ctx.getImageData(0, 0, w, h).data;
  const isDark = (x, y) => {
    const i = (y * w + x) * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    return 0.299 * r + 0.587 * g + 0.114 * b < 95 && Math.abs(r - b) < 35;
  };

  // Scan the four quadrant corners for solid black fiducial squares
  const findCorner = (xStart, xEnd, yStart, yEnd, pickMinX, pickMinY) => {
    let bestX = pickMinX ? xEnd : xStart;
    let bestY = pickMinY ? yEnd : yStart;
    let found = 0;
    const step = 2;
    for (let y = yStart; y < yEnd; y += step) {
      for (let x = xStart; x < xEnd; x += step) {
        if (isDark(x, y) && isDark(x + 3, y) && isDark(x, y + 3) && isDark(x + 3, y + 3)) {
          found++;
          if (pickMinX ? x < bestX : x > bestX) bestX = x;
          if (pickMinY ? y < bestY : y > bestY) bestY = y;
        }
      }
    }
    return found > 10 ? { x: bestX, y: bestY } : null;
  };

  const tl = findCorner(4, Math.floor(w * 0.22), Math.floor(h * 0.06), Math.floor(h * 0.26), true, true);
  const tr = findCorner(Math.floor(w * 0.78), w - 4, Math.floor(h * 0.06), Math.floor(h * 0.26), false, true);
  const bl = findCorner(4, Math.floor(w * 0.22), Math.floor(h * 0.78), h - 4, true, false);
  const br = findCorner(Math.floor(w * 0.78), w - 4, Math.floor(h * 0.78), h - 4, false, false);

  if (!tl || !tr || !bl || !br) return null;

  const left = Math.round((tl.x + bl.x) * 0.5);
  const right = Math.round((tr.x + br.x) * 0.5);
  const top = Math.round((tl.y + tr.y) * 0.5);
  const bottom = Math.round((bl.y + br.y) * 0.5);

  const boxW = right - left;
  const boxH = bottom - top;
  if (boxW < w * 0.45 || boxH < h * 0.45) return null;

  // Offset inward past the fiducial marker thickness
  const insetX = Math.round(boxW * 0.024);
  const insetY = Math.round(boxH * 0.018);

  return {
    x: left + insetX,
    y: top + insetY,
    width: boxW - insetX * 2,
    height: boxH - insetY * 2
  };
}

/**
 * Segment individual handwritten character candidates from a photo/scan of past handwritten notes!
 * Strips yellow pad background + blue ruling lines + red margins automatically,
 * then runs connected component flood-fill and returns clean extractable glyph items.
 */
export function segmentHandwrittenNoteImage(img, options = {}) {
  const { threshold = 138, maxSegments = 72 } = options;
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const maxW = 1100;
  const scale = srcW > maxW ? maxW / srcW : 1;
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);

  const data = ctx.getImageData(0, 0, w, h).data;
  const binary = new Uint8Array(w * h);

  // Adaptive local paper luminance estimate + blue/red ruling line removal
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      // Strip light blue ruling lines and pink/red margin lines on yellow/white pads
      const isBlueLine = b > r + 16 && b > 130 && g > 125;
      const isRedMargin = r > g + 26 && r > b + 26 && r > 140;
      if (isBlueLine || isRedMargin) continue;

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < threshold) {
        binary[y * w + x] = 1;
      }
    }
  }

  // Suppress any remaining long horizontal ruled lines (> 38% page width continuous ink)
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) rowSum += binary[y * w + x];
    if (rowSum > w * 0.42) {
      for (let x = 0; x < w; x++) binary[y * w + x] = 0;
    }
  }

  // Connected components via BFS
  const visited = new Uint8Array(w * h);
  const rawBoxes = [];
  const queueX = new Int32Array(w * h);
  const queueY = new Int32Array(w * h);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (!binary[p] || visited[p]) continue;

      let head = 0;
      let tail = 0;
      queueX[tail] = x;
      queueY[tail] = y;
      tail++;
      visited[p] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;

      while (head < tail) {
        const cx = queueX[head];
        const cy = queueY[head];
        head++;
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let ny = cy - 1; ny <= cy + 1; ny++) {
          if (ny < 0 || ny >= h) continue;
          for (let nx = cx - 1; nx <= cx + 1; nx++) {
            if (nx < 0 || nx >= w) continue;
            const np = ny * w + nx;
            if (binary[np] && !visited[np]) {
              visited[np] = 1;
              queueX[tail] = nx;
              queueY[tail] = ny;
              tail++;
            }
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (count >= 18 && bw >= 5 && bh >= 7 && bw < w * 0.22 && bh < h * 0.22) {
        rawBoxes.push({ x: minX, y: minY, w: bw, h: bh, count });
      }
    }
  }

  // Sort top-to-bottom by text lines, then left-to-right
  rawBoxes.sort((a, b) => {
    const lineGap = Math.max(a.h, b.h) * 0.7;
    if (Math.abs(a.y - b.y) > lineGap) return a.y - b.y;
    return a.x - b.x;
  });

  // Extract preview dataURL + vector glyph for each candidate
  const segments = [];
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = 76;
  cropCanvas.height = 76;
  const cctx = cropCanvas.getContext('2d', { willReadFrequently: true });

  for (let i = 0; i < Math.min(rawBoxes.length, maxSegments); i++) {
    const b = rawBoxes[i];
    const pad = Math.max(4, Math.round(Math.max(b.w, b.h) * 0.22));
    const sx = Math.max(0, b.x - pad);
    const sy = Math.max(0, b.y - pad);
    const sw = Math.min(w - sx, b.w + pad * 2);
    const sh = Math.min(h - sy, b.h + pad * 2);

    cctx.fillStyle = '#ffffff';
    cctx.fillRect(0, 0, 76, 76);

    // Center preserve-aspect inside 76x76
    const fitScale = Math.min(58 / sw, 58 / sh);
    const dw = sw * fitScale;
    const dh = sh * fitScale;
    const dx = (76 - dw) * 0.5;
    const dy = (76 - dh) * 0.5;
    cctx.drawImage(canvas, sx, sy, sw, sh, dx, dy, dw, dh);

    const glyphData = extractGlyphFromCanvas(cropCanvas, {
      baselineRatio: 0.78,
      threshold,
      stripBlueRed: true
    });

    if (glyphData) {
      segments.push({
        id: `seg_${i}`,
        box: { x: b.x / w, y: b.y / h, w: b.w / w, h: b.h / h },
        previewUrl: cropCanvas.toDataURL('image/png'),
        glyphData
      });
    }
  }

  return segments;
}

/**
 * Extract a custom user-dragged region from any uploaded handwritten note image.
 */
export function extractCustomCropFromImage(img, normRect, threshold = 148) {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const sx = Math.max(0, Math.round(normRect.x * srcW));
  const sy = Math.max(0, Math.round(normRect.y * srcH));
  const sw = Math.max(8, Math.round(normRect.w * srcW));
  const sh = Math.max(8, Math.round(normRect.h * srcH));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = 84;
  cropCanvas.height = 84;
  const cctx = cropCanvas.getContext('2d', { willReadFrequently: true });
  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, 84, 84);

  const fitScale = Math.min(68 / sw, 68 / sh);
  const dw = sw * fitScale;
  const dh = sh * fitScale;
  cctx.drawImage(img, sx, sy, sw, sh, (84 - dw) / 2, (84 - dh) / 2, dw, dh);

  return extractGlyphFromCanvas(cropCanvas, {
    baselineRatio: 0.78,
    threshold,
    stripBlueRed: true
  });
}

/**
 * Non-linear organic hand-stroke deformation for glyph variant synthesis.
 * Produces 4 genuinely distinct handwritten outlines per character (different bowl width,
 * ascender curve, vertical stretch, arch bend, and stroke lean) while keeping the user's real style.
 */
function deformGlyphPoint(rawX, rawY, unicode, variantIndex) {
  if (variantIndex === 0) return [rawX, rawY];

  // Per-(char, variant) deterministic hash so every letter warps in its own unique hand motion
  let h = Math.imul((unicode + 37) ^ (variantIndex * 0x9e3779b1), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  const r1 = ((h >>> 0) % 1000) / 1000 - 0.5; // -0.5..+0.5
  const r2 = (((h >>> 8) % 1000) / 1000) - 0.5;
  const r3 = (((h >>> 16) % 1000) / 1000) - 0.5;

  const ny = rawY / 560; // normalized vertical coordinate (~ -0.35 to +1.35)
  const nx = rawX / 520; // normalized horizontal coordinate (~ 0 to 1.2)

  if (variantIndex === 1) {
    // Variant 1: Taller, slightly pinched & forward-curved upper stroke
    const sx = 0.92 + r1 * 0.08;
    const sy = 1.07 + r2 * 0.08;
    const bendX = ny * ny * (44 + r3 * 36) + Math.sin(ny * 3.1 + r1) * 18;
    const liftY = Math.sin(nx * 2.8 + r2) * 20;
    return [rawX * sx + bendX, rawY * sy + liftY];
  }

  if (variantIndex === 2) {
    // Variant 2: Wider mid-belly, slightly more compact height, relaxed backward top curve
    const sx = 1.08 + r1 * 0.08;
    const sy = 0.92 + r2 * 0.08;
    const bellyX = Math.sin(ny * Math.PI) * (28 + r3 * 24) - ny * (26 + r1 * 22);
    const settleY = -nx * (22 + r2 * 18);
    return [rawX * sx + bellyX, rawY * sy + settleY];
  }

  // Variant 3: Expressive hurried hand — asymmetric diagonal wave + arch lift
  const sx = 0.98 + r1 * 0.14;
  const sy = 1.01 + r2 * 0.14;
  const waveX = Math.sin(ny * 4.2 + r3 * 3) * 24 + ny * (r1 * 56);
  const archY = Math.cos(nx * 2.6 + r1 * 2) * 24 + nx * (r2 * 28);
  return [rawX * sx + waveX, rawY * sy + archY];
}

/**
 * Compile a Sulat custom handwriting font object into a genuine binary OpenType/TrueType (.ttf) ArrayBuffer!
 * Pass variantIndex (0..3) to synthesize naturally inconsistent hand-warped glyph outlines.
 */
export function compileHandwritingFont({
  name = 'My Sulat Font',
  glyphs = {},
  letterSpacing = 0,
  slantDeg = 0,
  baselineOffset = 0,
  strokeWeight = 1.0,
  variantIndex = 0
}) {
  const baseSafe =
    (name || 'SulatCustom')
      .replace(/[^a-zA-Z0-9 _-]/g, '')
      .trim()
      .slice(0, 38) || 'SulatCustom';
  const safeFamily = variantIndex > 0 ? `${baseSafe}_v${variantIndex}` : baseSafe;

  const notdefPath = new opentype.Path();
  notdefPath.moveTo(80, 0);
  notdefPath.lineTo(80, 660);
  notdefPath.lineTo(420, 660);
  notdefPath.lineTo(420, 0);
  notdefPath.close();

  const otGlyphs = [
    new opentype.Glyph({
      name: '.notdef',
      advanceWidth: 500,
      path: notdefPath
    }),
    new opentype.Glyph({
      name: 'space',
      unicode: 32,
      advanceWidth: Math.max(200, Math.round(310 + letterSpacing * 1.2)),
      path: new opentype.Path()
    })
  ];

  const variantSlantDelta =
    variantIndex === 1 ? 2.6 : variantIndex === 2 ? -2.4 : variantIndex === 3 ? 1.5 : 0;
  const shear = Math.tan(((slantDeg + variantSlantDelta) * Math.PI) / 180);
  const scaleFactor = Math.max(0.75, Math.min(1.35, 0.92 + (strokeWeight - 1) * 0.14));

  for (const [char, glyphData] of Object.entries(glyphs)) {
    if (!char || char.length !== 1 || !glyphData || !Array.isArray(glyphData.contours)) continue;
    const unicode = char.charCodeAt(0);
    if (unicode <= 32) continue;

    const path = new opentype.Path();
    let validContourCount = 0;

    for (const contour of glyphData.contours) {
      if (!Array.isArray(contour) || contour.length < 3) continue;
      validContourCount++;
      for (let i = 0; i < contour.length; i++) {
        const baseX = contour[i][0] * scaleFactor;
        const baseY = contour[i][1] * scaleFactor + baselineOffset;
        const [warpedX, warpedY] = deformGlyphPoint(baseX, baseY, unicode, variantIndex);
        const x = Math.round(warpedX + warpedY * shear);
        const y = Math.round(warpedY);
        if (i === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      path.close();
    }

    if (validContourCount === 0) continue;

    const advScale =
      variantIndex === 1 ? 0.94 : variantIndex === 2 ? 1.07 : variantIndex === 3 ? 1.01 : 1.0;
    const adv = Math.max(
      180,
      Math.min(
        1100,
        Math.round((glyphData.advanceWidth || 520) * scaleFactor * advScale + letterSpacing)
      )
    );

    otGlyphs.push(
      new opentype.Glyph({
        name: `u${unicode.toString(16).toUpperCase()}`,
        unicode,
        advanceWidth: adv,
        path
      })
    );
  }

  const font = new opentype.Font({
    familyName: safeFamily,
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    glyphs: otGlyphs
  });

  const arrayBuffer = font.toArrayBuffer();
  return { font, arrayBuffer, familyName: safeFamily };
}

const CUSTOM_VARIANT_COUNT = 4;

/**
 * Dynamically register a compiled handwriting font + 3 hand-warped glyph variant faces
 * into document.fonts and cache base64 data URLs so Live Studio, Print, and PNG export
 * render genuinely different letter shapes across repeated characters.
 */
export async function registerCustomFontFace(fontId, fontDef) {
  const baseFamily = `SulatFont_${fontId.replace(/[^a-zA-Z0-9]/g, '_')}`;
  const variantFamilies = [
    baseFamily,
    `${baseFamily}_v1`,
    `${baseFamily}_v2`,
    `${baseFamily}_v3`
  ];

  let primaryBuffer = null;
  let primaryDataUrl = null;

  await Promise.all(
    variantFamilies.map(async (fam, vIdx) => {
      const { arrayBuffer } = compileHandwritingFont({
        ...fontDef,
        variantIndex: vIdx
      });

      if (loadedFontFaces.has(fam)) {
        try {
          document.fonts.delete(loadedFontFaces.get(fam));
        } catch {
          // ignore
        }
      }

      const face = new FontFace(fam, arrayBuffer);
      await face.load();
      document.fonts.add(face);
      loadedFontFaces.set(fam, face);

      const dataUrl = arrayBufferToDataUrl(arrayBuffer, 'font/ttf');
      fontBlobUrls.set(fam, dataUrl);

      if (vIdx === 0) {
        primaryBuffer = arrayBuffer;
        primaryDataUrl = dataUrl;
      }
    })
  );

  return {
    cssFamily: baseFamily,
    variantFamilies,
    arrayBuffer: primaryBuffer,
    dataUrl: primaryDataUrl
  };
}

export function getCustomFontDataUrl(cssFamily) {
  return fontBlobUrls.get(cssFamily) || null;
}

export function getCustomFontVariantFamilies(cssFamily) {
  if (!cssFamily) return [];
  const fams = [];
  for (let i = 0; i < CUSTOM_VARIANT_COUNT; i++) {
    const fam = i === 0 ? cssFamily : `${cssFamily}_v${i}`;
    if (fontBlobUrls.has(fam)) fams.push(fam);
  }
  return fams;
}

export function getCustomFontVariantDataUrls(cssFamily) {
  return getCustomFontVariantFamilies(cssFamily).map((fam) => ({
    cssFamily: fam,
    dataUrl: fontBlobUrls.get(fam)
  }));
}

export function downloadCompiledFont(fontDef) {
  const { arrayBuffer, familyName } = compileHandwritingFont(fontDef);
  const blob = new Blob([arrayBuffer], { type: 'font/ttf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${familyName.replace(/\s+/g, '_')}.ttf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function arrayBufferToDataUrl(buffer, mime) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

/**
 * Render a preview SVG path string from a glyph's vector contours (for Font Studio grid cards).
 */
export function glyphContoursToSvgPath(glyphData) {
  if (!glyphData || !Array.isArray(glyphData.contours)) return '';
  return glyphData.contours
    .map((pts) => {
      if (!pts || pts.length < 3) return '';
      return (
        pts
          .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x} ${780 - y}`)
          .join(' ') + ' Z'
      );
    })
    .join(' ');
}

/**
 * Generate a realistic demo filled template image on an offscreen canvas so users can
 * immediately test the template-to-font scanner pipeline even before printing a sheet!
 */
export function generateSampleFilledTemplateDataUrl(style = 'kalam') {
  const w = 1240;
  const h = 1754; // A4 @ 150 DPI
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Slight warm paper background
  ctx.fillStyle = '#FAF8F2';
  ctx.fillRect(0, 0, w, h);

  // Header
  ctx.fillStyle = '#2C3E50';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText('SULAT — HANDWRITING GLYPH TEMPLATE (SAMPLE FILLED SHEET)', 72, 74);

  const boxX = 72;
  const boxY = 148;
  const boxW = w - 144;
  const boxH = h - 220;

  // 4 black corner fiducials
  const fidSize = 24;
  ctx.fillStyle = '#111111';
  ctx.fillRect(boxX - fidSize, boxY - fidSize, fidSize, fidSize);
  ctx.fillRect(boxX + boxW, boxY - fidSize, fidSize, fidSize);
  ctx.fillRect(boxX - fidSize, boxY + boxH, fidSize, fidSize);
  ctx.fillRect(boxX + boxW, boxY + boxH, fidSize, fidSize);

  const cellW = boxW / TEMPLATE_GRID.cols;
  const cellH = boxH / TEMPLATE_GRID.rows;

  const fontName = style === 'caveat' ? 'Caveat' : style === 'indie' ? 'Indie Flower' : 'Kalam';

  for (let i = 0; i < TEMPLATE_CHARS.length; i++) {
    const ch = TEMPLATE_CHARS[i];
    const col = i % TEMPLATE_GRID.cols;
    const row = Math.floor(i / TEMPLATE_GRID.cols);
    const cx = boxX + col * cellW;
    const cy = boxY + row * cellH;

    // Non-photo light blue cell box
    ctx.strokeStyle = '#9BC8E8';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx + 3, cy + 3, cellW - 6, cellH - 6);

    // Header label bar
    const headerH = cellH * TEMPLATE_GRID.headerFraction;
    ctx.fillStyle = '#D9ECF8';
    ctx.fillRect(cx + 4, cy + 4, cellW - 8, headerH - 4);
    ctx.fillStyle = '#5BA2D0';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, cx + cellW / 2, cy + 4 + (headerH - 4) / 2);

    // Baseline guide
    const writeTop = cy + headerH;
    const writeH = cellH - headerH - 6;
    const baseY = writeTop + writeH * TEMPLATE_GRID.baselineFraction;
    ctx.strokeStyle = '#B4D6EE';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(cx + 8, baseY);
    ctx.lineTo(cx + cellW - 8, baseY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw organic handwritten character
    const seed = ch.charCodeAt(0) * 17 + i * 31;
    const jitterX = ((seed % 7) - 3) * 1.4;
    const jitterY = (((seed >> 2) % 5) - 2) * 1.1;
    const tilt = (((seed >> 3) % 7) - 3) * 0.015;

    ctx.save();
    ctx.translate(cx + cellW / 2 + jitterX, baseY + jitterY);
    ctx.rotate(tilt);
    ctx.fillStyle = '#1E1E1E';
    ctx.font = `600 72px "${fontName}", cursive`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}
