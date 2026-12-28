export const LIMITS = Object.freeze({
  NOTE_TITLE_MAX: 140,
  NOTE_SUBJECT_MAX: 80,
  NOTE_NAME_MAX: 80,
  NOTE_SECTION_MAX: 60,
  NOTE_DATE_MAX: 40,
  NOTE_CONTENT_MAX: 25000,
  NOTE_CANVAS_MAX: 200000,
  FONT_NAME_MAX: 80,
  FONT_GLYPHS_JSON_MAX: 448000,
  CAL_NAME_MAX: 80,
  CAL_PRINTER_MAX: 80,
  SCAN_TITLE_MAX: 140,
  SCAN_TEXT_MAX: 25000,
  SCAN_WORDS_MAX: 10000,
  MAX_IMAGE_BYTES: 12 * 1024 * 1024,
  MAX_DOC_BYTES: 20 * 1024 * 1024,
  MAX_TEXT_BYTES: 2 * 1024 * 1024
});

export function isValidHexColor(hex) {
  return typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex);
}

/**
 * Strip invisible non-printable control characters while preserving tabs/newlines.
 */
export function sanitizePaperText(text, maxLen = LIMITS.NOTE_CONTENT_MAX) {
  return String(text ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, maxLen);
}

/**
 * Validates that handwriting settings will not look mechanically uniform/typed on paper.
 * Returns a gentle warning + naturalness score (0..100) so users can one-click Humanize.
 */
export function validateHandwritingNaturalness(note = {}) {
  const sizeVar = Number(note.sizeVariance ?? 52);
  const jitter = Number(note.jitter ?? 44);
  const slant = Number(note.slantVariance ?? 42);
  const pressure = Number(note.pressureVariance ?? 36);
  const skew = Math.abs(Number(note.letterSkew ?? -5));

  const score = Math.min(
    100,
    Math.round(sizeVar * 0.38 + jitter * 0.24 + slant * 0.2 + pressure * 0.14 + Math.min(12, skew) * 0.8)
  );
  const tooUniform = sizeVar < 12 && jitter < 12 && slant < 12;

  return {
    score,
    tooUniform,
    warning: tooUniform
      ? 'Letters look too uniform. Increase Letter Variation or Baseline Drift for natural handwriting.'
      : null
  };
}

export function validateImageFile(file) {
  if (!file) return 'No file selected.';
  const name = (file.name || '').toLowerCase();
  const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];
  if (!allowed.includes(file.type) && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(name)) {
    return 'Unsupported image format. Please upload a PNG, JPG, or WEBP file.';
  }
  if (file.size > LIMITS.MAX_IMAGE_BYTES) {
    return `Image is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum allowed size is 12 MB.`;
  }
  return null;
}

export function validatePastNotesFile(file) {
  if (!file) return 'No file selected.';
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  if (type === 'application/msword' || name.endsWith('.doc')) {
    return 'Legacy .doc files are not supported. Save as .docx or .pdf and upload again.';
  }
  const isPdf = type === 'application/pdf' || name.endsWith('.pdf');
  const isDocx =
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.docx');
  if (isPdf || isDocx) {
    if (file.size > LIMITS.MAX_DOC_BYTES) {
      return `Document is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum allowed size is 20 MB.`;
    }
    return null;
  }
  const imgErr = validateImageFile(file);
  if (!imgErr) return null;
  return 'Please upload a handwritten note Photo (PNG/JPG/WEBP), PDF (.pdf), or Word (.docx) file.';
}

export function validateScannerFile(file) {
  if (!file) return 'No file selected.';
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  if (type === 'application/msword' || name.endsWith('.doc')) {
    return 'Legacy .doc files are not supported. Save as .docx or .pdf and upload again.';
  }
  const isText = type.startsWith('text/') || /\.(txt|md)$/i.test(name);
  if (isText) {
    if (file.size > LIMITS.MAX_TEXT_BYTES) {
      return 'Text file exceeds the 2 MB limit.';
    }
    return null;
  }
  const isPdf = type === 'application/pdf' || name.endsWith('.pdf');
  const isDocx =
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.docx');
  if (isPdf || isDocx) {
    if (file.size > LIMITS.MAX_DOC_BYTES) {
      return `Document is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum allowed size is 20 MB.`;
    }
    return null;
  }
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(name)) {
    return validateImageFile(file);
  }
  return 'Please upload a Photo (PNG/JPG/WEBP), PDF (.pdf), Word (.docx), or .txt / .md file.';
}

export function validateNote(note, paperWidthMm = 215.9, paperHeightMm = 330.2) {
  const errors = {};
  const title = String(note?.title ?? '').trim();
  if (!title) {
    errors.title = 'Enter a note title before saving.';
  } else if (title.length > LIMITS.NOTE_TITLE_MAX) {
    errors.title = `Title must be ${LIMITS.NOTE_TITLE_MAX} characters or fewer.`;
  }

  const content = String(note?.content ?? '');
  if (content.length > LIMITS.NOTE_CONTENT_MAX) {
    errors.content = `Note text exceeds ${LIMITS.NOTE_CONTENT_MAX.toLocaleString()} characters.`;
  }

  if (!isValidHexColor(note?.inkColor)) {
    errors.inkColor = 'Ink color must be a valid 6-digit hex color.';
  }

  const fontSize = Number(note?.fontSizePt);
  if (!Number.isFinite(fontSize) || fontSize < 8 || fontSize > 36) {
    errors.fontSizePt = 'Font size must be between 8 pt and 36 pt.';
  }

  const wordSpacing = Number(note?.wordSpacing);
  if (!Number.isFinite(wordSpacing) || wordSpacing < 50 || wordSpacing > 200) {
    errors.wordSpacing = 'Word spacing must be between 50% and 200%.';
  }

  const letterSkew = Number(note?.letterSkew ?? 0);
  if (!Number.isFinite(letterSkew) || letterSkew < -20 || letterSkew > 20) {
    errors.letterSkew = 'Letter skew must be between -20° and +20°.';
  }

  const sizeVariance = Number(note?.sizeVariance ?? 0);
  if (!Number.isFinite(sizeVariance) || sizeVariance < 0 || sizeVariance > 100) {
    errors.sizeVariance = 'Alternate letter size variance must be between 0% and 100%.';
  }

  const mTop = Number(note?.marginTopMm);
  const mBottom = Number(note?.marginBottomMm);
  const mLeft = Number(note?.marginLeftMm);
  const mRight = Number(note?.marginRightMm);
  const pitch = Number(note?.lineSpacingMm);

  if (Number.isFinite(mTop) && (mTop < 0 || mTop > 100)) {
    errors.marginTopMm = 'Top margin must be 0–100 mm.';
  }
  if (Number.isFinite(mBottom) && (mBottom < 0 || mBottom > 100)) {
    errors.marginBottomMm = 'Bottom margin must be 0–100 mm.';
  }
  if (Number.isFinite(mLeft) && (mLeft < 0 || mLeft > 100)) {
    errors.marginLeftMm = 'Left margin must be 0–100 mm.';
  }
  if (Number.isFinite(mRight) && (mRight < 0 || mRight > 100)) {
    errors.marginRightMm = 'Right margin must be 0–100 mm.';
  }
  if (Number.isFinite(mLeft) && Number.isFinite(mRight) && mLeft + mRight > paperWidthMm - 30) {
    errors.marginsHorizontal = 'Left + right margins leave less than 30 mm of writing width.';
  }
  if (Number.isFinite(mTop) && Number.isFinite(mBottom) && mTop + mBottom > paperHeightMm - 40) {
    errors.marginsVertical = 'Top + bottom margins leave less than 40 mm of writing height.';
  }
  if (Number.isFinite(pitch) && (pitch < 4 || pitch > 20)) {
    errors.lineSpacingMm = 'Line spacing must be between 4 mm and 20 mm.';
  }

  const canvasJson = typeof note?.canvasJson === 'string' ? note.canvasJson : '[]';
  if (canvasJson.length > LIMITS.NOTE_CANVAS_MAX) {
    errors.canvasJson = 'Too many freehand strokes on this note. Clear or simplify some drawings before saving.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstError: Object.values(errors)[0] || null
  };
}

export function validateFont(fontData) {
  const errors = {};
  const name = String(fontData?.name ?? '').trim();
  if (!name) {
    errors.name = 'Enter a name for your handwriting font.';
  } else if (name.length > LIMITS.FONT_NAME_MAX) {
    errors.name = `Font name must be ${LIMITS.FONT_NAME_MAX} characters or fewer.`;
  }

  const glyphCount = Number(fontData?.glyphCount ?? Object.keys(fontData?.glyphs || {}).length);
  if (!Number.isFinite(glyphCount) || glyphCount < 1) {
    errors.glyphs = 'Capture or draw at least 1 character before saving or exporting.';
  } else if (glyphCount > 120) {
    errors.glyphs = 'Maximum 120 glyphs supported per font.';
  }

  const serialized =
    typeof fontData?.glyphsJson === 'string'
      ? fontData.glyphsJson
      : JSON.stringify(fontData?.glyphs || {});
  if (serialized.length > LIMITS.FONT_GLYPHS_JSON_MAX) {
    errors.size = 'Font vector data exceeds size limit (448 KB). Try increasing ink threshold or reducing stroke noise.';
  }

  const letterSpacing = Number(fontData?.letterSpacing ?? 0);
  if (!Number.isFinite(letterSpacing) || letterSpacing < -100 || letterSpacing > 200) {
    errors.letterSpacing = 'Tracking must be between -100 and 200 units.';
  }
  const slantDeg = Number(fontData?.slantDeg ?? 0);
  if (!Number.isFinite(slantDeg) || slantDeg < -20 || slantDeg > 20) {
    errors.slantDeg = 'Slant must be between -20° and 20°.';
  }
  const strokeWeight = Number(fontData?.strokeWeight ?? 1);
  if (!Number.isFinite(strokeWeight) || strokeWeight < 0.5 || strokeWeight > 2.0) {
    errors.strokeWeight = 'Glyph scale must be between 50% and 200%.';
  }
  const baselineOffset = Number(fontData?.baselineOffset ?? 0);
  if (!Number.isFinite(baselineOffset) || baselineOffset < -200 || baselineOffset > 200) {
    errors.baselineOffset = 'Baseline elevation must be between -200 and 200 units.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstError: Object.values(errors)[0] || null
  };
}

export function validateCalibration(cal) {
  const errors = {};
  const name = String(cal?.name ?? '').trim();
  if (!name) {
    errors.name = 'Enter a profile name (e.g. Epson L3210 Yellow Pad).';
  } else if (name.length > LIMITS.CAL_NAME_MAX) {
    errors.name = `Profile name must be ${LIMITS.CAL_NAME_MAX} characters or fewer.`;
  }

  const w = Number(cal?.paperWidthMm);
  const h = Number(cal?.paperHeightMm);
  const pitch = Number(cal?.lineSpacingMm);
  const mTop = Number(cal?.marginTopMm);
  const mBot = Number(cal?.marginBottomMm);
  const mLeft = Number(cal?.marginLeftMm);
  const mRight = Number(cal?.marginRightMm);
  const ox = Number(cal?.offsetXMm);
  const oy = Number(cal?.offsetYMm);
  const bs = Number(cal?.baselineShiftMm);
  const sx = Number(cal?.scaleX);
  const sy = Number(cal?.scaleY);
  const rot = Number(cal?.rotationDeg);

  if (!Number.isFinite(w) || w < 50 || w > 350) errors.paperWidthMm = 'Paper width must be 50–350 mm.';
  if (!Number.isFinite(h) || h < 50 || h > 450) errors.paperHeightMm = 'Paper height must be 50–450 mm.';
  if (!Number.isFinite(pitch) || pitch < 4 || pitch > 20) errors.lineSpacingMm = 'Line pitch must be 4–20 mm.';
  if (!Number.isFinite(mTop) || mTop < 0 || mTop > 100) errors.marginTopMm = 'Top margin must be 0–100 mm.';
  if (!Number.isFinite(mBot) || mBot < 0 || mBot > 100) errors.marginBottomMm = 'Bottom margin must be 0–100 mm.';
  if (!Number.isFinite(mLeft) || mLeft < 0 || mLeft > 100) errors.marginLeftMm = 'Left margin must be 0–100 mm.';
  if (!Number.isFinite(mRight) || mRight < 0 || mRight > 100) errors.marginRightMm = 'Right margin must be 0–100 mm.';

  if (Number.isFinite(w) && Number.isFinite(mLeft) && Number.isFinite(mRight) && mLeft + mRight > w - 25) {
    errors.marginsHorizontal = 'Left + right margins exceed printable width.';
  }
  if (Number.isFinite(h) && Number.isFinite(mTop) && Number.isFinite(mBot) && mTop + mBot > h - 30) {
    errors.marginsVertical = 'Top + bottom margins exceed printable height.';
  }
  if (!Number.isFinite(ox) || ox < -30 || ox > 30) errors.offsetXMm = 'X offset must be -30 to +30 mm.';
  if (!Number.isFinite(oy) || oy < -30 || oy > 30) errors.offsetYMm = 'Y offset must be -30 to +30 mm.';
  if (!Number.isFinite(bs) || bs < -5 || bs > 5) errors.baselineShiftMm = 'Baseline shift must be -5 to +5 mm.';
  if (!Number.isFinite(sx) || sx < 90 || sx > 110) errors.scaleX = 'Scale X must be 90%–110%.';
  if (!Number.isFinite(sy) || sy < 90 || sy > 110) errors.scaleY = 'Scale Y must be 90%–110%.';
  if (!Number.isFinite(rot) || rot < -5 || rot > 5) errors.rotationDeg = 'Skew rotation must be -5° to +5°.';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstError: Object.values(errors)[0] || null
  };
}

export function validateScan(scan) {
  const errors = {};
  const title = String(scan?.title ?? '').trim();
  if (!title) {
    errors.title = 'Enter a document title before saving.';
  } else if (title.length > LIMITS.SCAN_TITLE_MAX) {
    errors.title = `Title must be ${LIMITS.SCAN_TITLE_MAX} characters or fewer.`;
  }

  const parsed = String(scan?.parsedText ?? '').trim();
  if (!parsed) {
    errors.parsedText = 'Scan an image or paste text so there is parsed content to save.';
  } else if (parsed.length > LIMITS.SCAN_TEXT_MAX) {
    errors.parsedText = `Parsed text exceeds ${LIMITS.SCAN_TEXT_MAX.toLocaleString()} characters.`;
  }

  const raw = String(scan?.rawText ?? '');
  if (raw.length > LIMITS.SCAN_TEXT_MAX) {
    errors.rawText = `Source text exceeds ${LIMITS.SCAN_TEXT_MAX.toLocaleString()} characters.`;
  }

  const words = Number(scan?.wordCount ?? 0);
  if (!Number.isFinite(words) || words < 0 || words > LIMITS.SCAN_WORDS_MAX) {
    errors.wordCount = `Word count must be under ${LIMITS.SCAN_WORDS_MAX.toLocaleString()} words.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstError: Object.values(errors)[0] || null
  };
}
