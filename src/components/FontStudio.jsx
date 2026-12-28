import React, { useEffect, useRef, useState } from 'react';
import {
  Printer,
  Upload,
  Download,
  Save,
  Trash2,
  PenTool,
  Wand2,
  Eraser,
  CheckCircle2,
  FileImage,
  RotateCcw,
  AlertCircle,
  Camera,
  ScanLine,
  FileText,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import {
  TEMPLATE_CHARS,
  extractGlyphsFromTemplateImage,
  segmentHandwrittenNoteImage,
  extractCustomCropFromImage,
  strokesToGlyphData,
  registerCustomFontFace,
  getCustomFontVariantFamilies,
  downloadCompiledFont,
  glyphContoursToSvgPath,
  generateSampleFilledTemplateDataUrl
} from '../lib/fontEngine.js';
import { printGlyphTemplate } from '../lib/printEngine.js';
import { extractDocumentPages, detectDocumentKind } from '../lib/documentReader.js';
import { runNoteOcr } from '../lib/noteParser.js';
import {
  validateFont,
  validateImageFile,
  validatePastNotesFile,
  sanitizePaperText
} from '../lib/validation.js';
import { OrganicText } from './OrganicText.jsx';

export function FontStudio({
  initialCaptureMode = 'template',
  savedFonts,
  onSaveFont,
  onDeleteFont,
  onUseFontInNotes,
  savingFont,
  onNotify
}) {
  const [captureMode, setCaptureMode] = useState(initialCaptureMode || 'template'); // 'template' | 'notes' | 'draw'
  useEffect(() => {
    if (initialCaptureMode) setCaptureMode(initialCaptureMode);
  }, [initialCaptureMode]);
  const [fontId, setFontId] = useState(null);
  const [fontName, setFontName] = useState('My Sulat Handwriting');
  const [glyphs, setGlyphs] = useState({});
  const [selectedChar, setSelectedChar] = useState('A');

  // Global font tuning metrics
  const [letterSpacing, setLetterSpacing] = useState(0);
  const [slantDeg, setSlantDeg] = useState(0);
  const [strokeWeight, setStrokeWeight] = useState(1.0);
  const [baselineOffset, setBaselineOffset] = useState(0);
  const [threshold, setThreshold] = useState(154);
  const [scanPreset, setScanPreset] = useState('standard'); // 'standard' | 'photo' | 'light_ink'
  const [autoEnhanceScan, setAutoEnhanceScan] = useState(true);

  const SCAN_PRESETS = [
    { id: 'standard', label: 'Flatbed Scan', threshold: 154 },
    { id: 'photo', label: 'Phone Photo', threshold: 132 },
    { id: 'light_ink', label: 'Light Ink', threshold: 184 }
  ];

  /**
   * Pre-normalize contrast & lift uneven phone-camera shadows before glyph extraction.
   */
  const prepareScannedSource = (img, enhance) => {
    if (!enhance) return img;
    const maxW = 1800;
    const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;

    // Estimate 95th-percentile paper white luminance to compensate dim camera lighting
    let maxLum = 180;
    for (let i = 0; i < d.length; i += 16) {
      const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      if (lum > maxLum) maxLum = lum;
    }
    const gain = Math.min(1.45, 248 / Math.max(120, maxLum));
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.min(255, Math.max(0, Math.round((d[i] - 10) * gain)));
      d[i + 1] = Math.min(255, Math.max(0, Math.round((d[i + 1] - 10) * gain)));
      d[i + 2] = Math.min(255, Math.max(0, Math.round((d[i + 2] - 10) * gain)));
    }
    ctx.putImageData(imgData, 0, 0);
    return c;
  };

  // Uploaded image state for Template or Past Notes
  const [uploadedUrl, setUploadedUrl] = useState(null);
  const [uploadedImg, setUploadedImg] = useState(null);
  const [segments, setSegments] = useState([]);
  const [activeSegmentId, setActiveSegmentId] = useState(null);

  // Multi-page PDF / Word (.docx) state & handwritten OCR reading in Past Notes
  const [docPages, setDocPages] = useState([]);
  const [docPageIdx, setDocPageIdx] = useState(0);
  const [docName, setDocName] = useState('');
  const [docExtractedText, setDocExtractedText] = useState('');
  const [docLoadingStatus, setDocLoadingStatus] = useState('');
  const [readingNoteOcr, setReadingNoteOcr] = useState(false);
  const [readNoteProgress, setReadNoteProgress] = useState({ status: '', progress: 0 });
  const [readNoteText, setReadNoteText] = useState('');
  const [readNoteConfidence, setReadNoteConfidence] = useState(null);
  const [ocrMode, setOcrMode] = useState('handwriting'); // 'handwriting' | 'printed'

  // Interactive manual crop on past notes image
  const [cropStart, setCropStart] = useState(null);
  const [cropRect, setCropRect] = useState(null);
  const noteImgRef = useRef(null);

  // Interactive Glyph Draw Pad
  const drawCanvasRef = useRef(null);
  const [strokes, setStrokes] = useState([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [penSize, setPenSize] = useState(11);

  // Live compiled preview FontFace
  const [previewFamily, setPreviewFamily] = useState(null);
  const [previewSentence, setPreviewSentence] = useState(
    'The quick brown fox jumps over the lazy dog. 1234567890'
  );
  const [processing, setProcessing] = useState(false);

  const capturedCount = Object.keys(glyphs).length;

  // Recompile live preview font whenever glyphs or tuning metrics change
  useEffect(() => {
    if (capturedCount === 0) {
      setPreviewFamily(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { cssFamily } = await registerCustomFontFace('studio_live_preview', {
          name: fontName,
          glyphs,
          letterSpacing,
          slantDeg,
          strokeWeight,
          baselineOffset
        });
        if (!cancelled) setPreviewFamily(cssFamily);
      } catch (err) {
        console.error('Live font compile error:', err);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [glyphs, fontName, letterSpacing, slantDeg, strokeWeight, baselineOffset, capturedCount]);

  // Draw pad canvas repaint
  useEffect(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    // Subtle typography guidelines (cap, x-height, baseline)
    ctx.strokeStyle = '#DCEAF5';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    [0.2, 0.45].forEach((frac) => {
      ctx.beginPath();
      ctx.moveTo(10, size * frac);
      ctx.lineTo(size - 10, size * frac);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.strokeStyle = '#8CAFD0';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(10, size * 0.75);
    ctx.lineTo(size - 10, size * 0.75);
    ctx.stroke();

    // Ghost guide letter
    ctx.fillStyle = 'rgba(196, 191, 175, 0.28)';
    ctx.font = '112px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(selectedChar, size / 2, size * 0.75);

    // User strokes
    ctx.strokeStyle = '#1E1E1E';
    ctx.fillStyle = '#1E1E1E';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = penSize;

    for (const stroke of strokes) {
      if (!stroke.length) continue;
      if (stroke.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke[0][0], stroke[0][1], penSize * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(stroke[0][0], stroke[0][1]);
        for (let i = 1; i < stroke.length; i++) {
          ctx.lineTo(stroke[i][0], stroke[i][1]);
        }
        ctx.stroke();
      }
    }
  }, [strokes, selectedChar, penSize, captureMode]);

  const handleLoadImageFile = (file) => {
    if (!file) return;
    const err = validateImageFile(file);
    if (err) {
      onNotify(err, true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      loadImageFromUrl(dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleLoadPastNotesFile = async (file) => {
    if (!file) return;
    const err = validatePastNotesFile(file);
    if (err) {
      onNotify(err, true);
      return;
    }

    setReadNoteText('');
    setReadNoteConfidence(null);
    setDocExtractedText('');
    setDocName(file.name || 'Past Note');

    const kind = detectDocumentKind(file);
    if (kind === 'image') {
      setDocPages([]);
      setDocPageIdx(0);
      const reader = new FileReader();
      reader.onload = () => {
        loadImageFromUrl(reader.result, 'notes');
      };
      reader.readAsDataURL(file);
      return;
    }

    setProcessing(true);
    setDocLoadingStatus(kind === 'pdf' ? 'Reading PDF…' : 'Reading Word…');
    try {
      const result = await extractDocumentPages(file, {
        maxPages: 8,
        maxImages: 10,
        scale: 2.8,
        onProgress: (p) => setDocLoadingStatus(p?.status || 'Reading…')
      });

      setDocExtractedText(result.extractedText || '');

      if (result.pages && result.pages.length > 0) {
        setDocPages(result.pages);
        setDocPageIdx(0);
        setDocLoadingStatus('');
        loadImageFromUrl(result.pages[0].dataUrl, 'notes');
        const label = kind === 'pdf' ? 'page' : 'embedded note image';
        onNotify(
          `Loaded "${file.name}" (${result.pages.length} ${label}${result.pages.length > 1 ? 's' : ''}). Tap any stroke to capture letters or click "Read Handwritten Note" to read the text.`
        );
      } else {
        setDocPages([]);
        setDocPageIdx(0);
        setProcessing(false);
        setDocLoadingStatus('');
        if (result.extractedText) {
          setReadNoteText(result.extractedText);
          onNotify(
            `Read typed text from "${file.name}", but no handwritten note photos were embedded. Paste a handwritten photo inside the Word file or upload a scanned PDF/photo to capture letters.`
          );
        } else {
          onNotify('No pages or handwritten note images found in that file.', true);
        }
      }
    } catch (loadErr) {
      setProcessing(false);
      setDocLoadingStatus('');
      onNotify(loadErr?.message || 'Could not read document.', true);
    }
  };

  const handleSwitchDocPage = (nextIdx) => {
    if (!docPages.length) return;
    const clamped = Math.max(0, Math.min(docPages.length - 1, nextIdx));
    if (clamped === docPageIdx) return;
    setDocPageIdx(clamped);
    setReadNoteText('');
    setReadNoteConfidence(null);
    loadImageFromUrl(docPages[clamped].dataUrl, 'notes');
  };

  const handleReadPastNoteHandwriting = async () => {
    if (!uploadedUrl || readingNoteOcr) return;
    setReadingNoteOcr(true);
    setReadNoteConfidence(null);
    setReadNoteProgress({ status: 'Cleaning ruled lines & detecting text…', progress: 5 });
    try {
      const { rawText, confidence } = await runNoteOcr(
        uploadedUrl,
        (p) => {
          setReadNoteProgress(p);
          if (p.partialText) {
            setReadNoteText(p.partialText);
          }
        },
        { mode: ocrMode }
      );
      const finalText = rawText || docExtractedText || '';
      setReadNoteText(finalText);
      setReadNoteConfidence(rawText ? confidence : null);
      if (finalText) {
        onNotify(
          rawText
            ? `Read handwritten note (${confidence}% capture).`
            : 'Extracted text from document layer.'
        );
      } else {
        onNotify(
          'Could not read clear words from this page — try brighter lighting or a clearer scan.',
          true
        );
      }
    } catch (ocrErr) {
      onNotify(`Could not read handwritten note: ${ocrErr?.message || 'OCR error'}`, true);
    } finally {
      setReadingNoteOcr(false);
    }
  };

  const loadImageFromUrl = (dataUrl, modeOverride = null) => {
    const mode = modeOverride || captureMode;
    setProcessing(true);
    setUploadedUrl(dataUrl);
    const img = new Image();
    img.onload = () => {
      setUploadedImg(img);
      try {
        const prepared = prepareScannedSource(img, autoEnhanceScan);
        if (mode === 'template') {
          const result = extractGlyphsFromTemplateImage(prepared, { threshold });
          setGlyphs((prev) => ({ ...prev, ...result.glyphs }));
          onNotify(
            `Extracted ${result.capturedCount} handwritten glyphs from template! Review or refine any letter below.`
          );
        } else if (mode === 'notes') {
          const segs = segmentHandwrittenNoteImage(prepared, { threshold });
          setSegments(segs);
          onNotify(
            `Detected ${segs.length} ink letter segments from your handwritten note. Tap any segment or drag a box to assign it to a letter.`
          );
        }
      } catch (err) {
        onNotify(`Could not process image: ${err.message}`, true);
      } finally {
        setProcessing(false);
      }
    };
    img.onerror = () => {
      setProcessing(false);
      onNotify('Unable to read image file.', true);
    };
    img.src = dataUrl;
  };

  const handleReprocessImage = (thresholdOverride = null, enhanceOverride = null) => {
    if (!uploadedImg) return;
    const nextThresh = thresholdOverride ?? threshold;
    const nextEnhance = enhanceOverride ?? autoEnhanceScan;
    setProcessing(true);
    try {
      const prepared = prepareScannedSource(uploadedImg, nextEnhance);
      if (captureMode === 'template') {
        const result = extractGlyphsFromTemplateImage(prepared, { threshold: nextThresh });
        setGlyphs(result.glyphs);
        onNotify(`Re-scanned ${result.capturedCount} glyphs at threshold ${nextThresh}.`);
      } else if (captureMode === 'notes') {
        const segs = segmentHandwrittenNoteImage(prepared, { threshold: nextThresh });
        setSegments(segs);
        onNotify(`Re-scanned ${segs.length} letter candidates at threshold ${nextThresh}.`);
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleApplyScanPreset = (preset) => {
    setScanPreset(preset.id);
    setThreshold(preset.threshold);
    if (uploadedImg) {
      handleReprocessImage(preset.threshold, autoEnhanceScan);
    }
  };

  const handleLoadDemoTemplate = () => {
    setCaptureMode('template');
    const sampleUrl = generateSampleFilledTemplateDataUrl('kalam');
    loadImageFromUrl(sampleUrl, 'template');
  };

  // Draw pad pointer handlers
  const getCanvasPos = (e) => {
    const rect = drawCanvasRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return [
      ((clientX - rect.left) / rect.width) * drawCanvasRef.current.width,
      ((clientY - rect.top) / rect.height) * drawCanvasRef.current.height
    ];
  };

  const handleDrawStart = (e) => {
    e.preventDefault();
    const pos = getCanvasPos(e);
    setIsDrawing(true);
    setStrokes((prev) => [...prev, [pos]]);
  };

  const handleDrawMove = (e) => {
    if (!isDrawing) return;
    e.preventDefault();
    const pos = getCanvasPos(e);
    setStrokes((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (last) next[next.length - 1] = [...last, pos];
      return next;
    });
  };

  const handleDrawEnd = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
  };

  const handleApplyDrawnGlyph = () => {
    if (strokes.length === 0) {
      onNotify('Draw the letter on the pad first.', true);
      return;
    }
    const glyphData = strokesToGlyphData(strokes, 220, penSize, 0.75);
    if (!glyphData) {
      onNotify('Stroke was too faint — try drawing slightly larger.', true);
      return;
    }
    setGlyphs((prev) => ({ ...prev, [selectedChar]: glyphData }));
    setStrokes([]);

    // Advance automatically to next character for fast authoring
    const idx = TEMPLATE_CHARS.indexOf(selectedChar);
    if (idx >= 0 && idx < TEMPLATE_CHARS.length - 1) {
      setSelectedChar(TEMPLATE_CHARS[idx + 1]);
    }
    onNotify(`Saved drawn glyph for "${selectedChar}".`);
  };

  // Past-Notes Manual Crop Picker
  const handleCropDown = (e) => {
    if (!noteImgRef.current) return;
    const rect = noteImgRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setCropStart({ x, y });
    setCropRect({ x, y, w: 0, h: 0 });
  };

  const handleCropMove = (e) => {
    if (!cropStart || !noteImgRef.current) return;
    const rect = noteImgRef.current.getBoundingClientRect();
    const cx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const cy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setCropRect({
      x: Math.min(cropStart.x, cx),
      y: Math.min(cropStart.y, cy),
      w: Math.abs(cx - cropStart.x),
      h: Math.abs(cy - cropStart.y)
    });
  };

  const handleCropUp = () => {
    if (!cropStart || !cropRect || !uploadedImg) {
      setCropStart(null);
      return;
    }
    setCropStart(null);
    if (cropRect.w < 0.012 || cropRect.h < 0.012) {
      setCropRect(null);
      return;
    }
    const extracted = extractCustomCropFromImage(uploadedImg, cropRect, threshold);
    if (extracted) {
      setGlyphs((prev) => ({ ...prev, [selectedChar]: extracted }));
      onNotify(`Captured "${selectedChar}" directly from your handwritten note!`);
      const idx = TEMPLATE_CHARS.indexOf(selectedChar);
      if (idx >= 0 && idx < TEMPLATE_CHARS.length - 1) {
        setSelectedChar(TEMPLATE_CHARS[idx + 1]);
      }
    } else {
      onNotify('No dark ink found inside that selection. Try adjusting ink threshold.', true);
    }
    setCropRect(null);
  };

  const handleAssignSegment = (seg) => {
    setActiveSegmentId(seg.id);
    setGlyphs((prev) => ({ ...prev, [selectedChar]: seg.glyphData }));
    onNotify(`Assigned extracted stroke to "${selectedChar}".`);
    const idx = TEMPLATE_CHARS.indexOf(selectedChar);
    if (idx >= 0 && idx < TEMPLATE_CHARS.length - 1) {
      setSelectedChar(TEMPLATE_CHARS[idx + 1]);
    }
  };

  const handleSelectSavedFont = (f) => {
    try {
      const parsedGlyphs = typeof f.glyphsJson === 'string' ? JSON.parse(f.glyphsJson) : {};
      setFontId(f.id);
      setFontName(f.name);
      setGlyphs(parsedGlyphs);
      setLetterSpacing(f.letterSpacing ?? 0);
      setSlantDeg(f.slantDeg ?? 0);
      setStrokeWeight(f.strokeWeight ?? 1.0);
      setBaselineOffset(f.baselineOffset ?? 0);
      onNotify(`Loaded "${f.name}" into Font Studio.`);
    } catch {
      onNotify('Could not load saved font glyphs.', true);
    }
  };

  const fontValidation = validateFont({
    name: fontName,
    glyphCount: capturedCount,
    glyphs,
    letterSpacing,
    slantDeg,
    strokeWeight,
    baselineOffset
  });

  const handleSaveCurrentFont = async () => {
    if (!fontValidation.valid) {
      onNotify(fontValidation.firstError, true);
      return;
    }
    const saved = await onSaveFont({
      id: fontId,
      name: fontName.trim(),
      sourceType: captureMode === 'draw' ? 'drawn' : captureMode,
      glyphCount: capturedCount,
      glyphs,
      letterSpacing,
      slantDeg,
      strokeWeight,
      baselineOffset
    });
    if (saved?.id) {
      setFontId(saved.id);
    }
  };

  const handleDownloadTtf = () => {
    if (!fontValidation.valid) {
      onNotify(fontValidation.firstError, true);
      return;
    }
    downloadCompiledFont({
      name: fontName.trim(),
      glyphs,
      letterSpacing,
      slantDeg,
      strokeWeight,
      baselineOffset
    });
    onNotify(`Downloaded ${fontName.trim().replace(/\s+/g, '_')}.ttf!`);
  };

  return (
    <div style={{ paddingBottom: 112 }}>
      <div className="workspace-header">
        <div>
          <h1 className="workspace-title">Handwriting Font Studio</h1>
          <p className="workspace-subtitle">
            Print a glyph template, upload your past handwritten notes, or sketch letters directly — Sulat traces your ink into a real installable <code>.ttf</code> font.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            id="btn-print-template"
            type="button"
            className="btn"
            onClick={printGlyphTemplate}
          >
            <Printer size={15} /> Print Glyph Template
          </button>
          <button
            id="btn-download-ttf"
            type="button"
            className="btn"
            disabled={!fontValidation.valid}
            onClick={handleDownloadTtf}
          >
            <Download size={15} /> Export .TTF
          </button>
          <button
            id="btn-save-font"
            type="button"
            className="btn btn-primary"
            disabled={savingFont || !fontValidation.valid}
            onClick={handleSaveCurrentFont}
          >
            <Save size={15} /> {savingFont ? 'Saving…' : fontId ? 'Update Font' : 'Save Custom Font'}
          </button>
        </div>
      </div>

      {!fontValidation.valid && (fontName.trim() === '' || fontValidation.errors.size) && (
        <div className="validation-banner" role="alert">
          <AlertCircle size={15} />
          <span>{fontValidation.errors.name || fontValidation.errors.size}</span>
        </div>
      )}

      <div className="font-studio-layout">
        {/* Left Capture & Tuning Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Saved Custom Fonts */}
          <div className="folio-card">
            <div className="folio-section">
              <div className="section-label">
                <span>My Handwriting Fonts ({savedFonts.length})</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => {
                    setFontId(null);
                    setFontName('My Sulat Handwriting');
                    setGlyphs({});
                  }}
                >
                  New Font
                </button>
              </div>
              {savedFonts.length === 0 ? (
                <p className="helper-note" style={{ margin: 0 }}>
                  No custom fonts saved yet. Try <strong>Load Sample Filled Template</strong> below to see the vector font compiler in action immediately.
                </p>
              ) : (
                <div className="saved-list">
                  {savedFonts.map((f) => (
                    <div
                      key={f.id}
                      className={`saved-item ${fontId === f.id ? 'active' : ''}`}
                      onClick={() => handleSelectSavedFont(f)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="saved-item-title">{f.name}</div>
                        <div className="saved-item-meta">
                          {f.glyphCount} glyphs • {f.sourceType}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-xs btn-ink"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUseFontInNotes(f.id);
                          }}
                        >
                          Use
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteFont(f.id);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Source Capture Mode */}
          <div className="folio-card">
            <div className="folio-section">
              <div className="section-label">
                <span>1. Capture Handwriting Source</span>
                <span className="mono-val">{capturedCount} / {TEMPLATE_CHARS.length} glyphs</span>
              </div>

              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="font-name-input">Font Name</label>
                <input
                  id="font-name-input"
                  className="input"
                  value={fontName}
                  maxLength={80}
                  onChange={(e) => setFontName(e.target.value)}
                />
              </div>

              <div className="segmented" style={{ width: '100%', marginBottom: 12 }}>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={captureMode === 'template' ? 'active' : ''}
                  onClick={() => setCaptureMode('template')}
                >
                  Filled Template
                </button>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={captureMode === 'notes' ? 'active' : ''}
                  onClick={() => setCaptureMode('notes')}
                >
                  Past Notes
                </button>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={captureMode === 'draw' ? 'active' : ''}
                  onClick={() => setCaptureMode('draw')}
                >
                  Draw Pad
                </button>
              </div>

              {captureMode === 'template' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <p className="helper-note" style={{ margin: 0 }}>
                    Print the template, write each letter in dark ink, then scan with your camera or upload a photo. Corner fiducial squares align every cell automatically.
                  </p>
                  <div className="scan-capture-row">
                    <label className="scan-capture-btn" htmlFor="template-camera-input">
                      <Camera size={20} color="var(--label-primary)" />
                      <span>{processing ? 'Scanning…' : 'Scan with Camera'}</span>
                      <span className="scan-capture-sub">Live overhead photo</span>
                      <input
                        id="template-camera-input"
                        type="file"
                        accept="image/*"
                        capture="environment"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleLoadImageFile(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <label className="scan-capture-btn" htmlFor="template-file-input">
                      <Upload size={20} color="var(--label-primary)" />
                      <span>{processing ? 'Tracing…' : 'Upload Scan'}</span>
                      <span className="scan-capture-sub">PNG, JPG, WEBP</span>
                      <input
                        id="template-file-input"
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleLoadImageFile(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {/* Scan Quality Preset + Auto Shadow Cleanup */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="scan-preset-pills">
                      {SCAN_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className={`preset-pill ${scanPreset === p.id ? 'active' : ''}`}
                          onClick={() => handleApplyScanPreset(p)}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: '0.75rem',
                        color: 'var(--label-secondary)',
                        cursor: 'pointer'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={autoEnhanceScan}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setAutoEnhanceScan(next);
                          if (uploadedImg) handleReprocessImage(threshold, next);
                        }}
                      />
                      Auto-enhance lighting &amp; lift paper shadows
                    </label>
                  </div>

                  <button
                    id="btn-demo-template"
                    type="button"
                    className="btn btn-sm"
                    onClick={handleLoadDemoTemplate}
                  >
                    <Wand2 size={14} /> Try with Sample Filled Template Sheet
                  </button>
                </div>
              )}

              {captureMode === 'notes' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <p className="helper-note" style={{ margin: 0 }}>
                    Scan a photo or upload a PDF or Word (.docx) file of your past handwritten notes. Sulat reads handwritten pages, strips ruled lines, and lets you capture any letter into your font.
                  </p>
                  <div className="scan-capture-row">
                    <label className="scan-capture-btn" htmlFor="past-notes-camera-input">
                      <Camera size={20} color="var(--label-primary)" />
                      <span>{processing ? 'Scanning…' : 'Scan Notes'}</span>
                      <span className="scan-capture-sub">Camera capture</span>
                      <input
                        id="past-notes-camera-input"
                        type="file"
                        accept="image/*"
                        capture="environment"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleLoadPastNotesFile(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <label className="scan-capture-btn" htmlFor="past-notes-file-input">
                      <FileText size={20} color="var(--label-primary)" />
                      <span>{processing ? (docLoadingStatus || 'Reading…') : 'Photo / PDF / Word'}</span>
                      <span className="scan-capture-sub">PNG, JPG, PDF, DOCX</span>
                      <input
                        id="past-notes-file-input"
                        type="file"
                        accept="image/*,.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleLoadPastNotesFile(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {docPages.length > 1 && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '6px 10px',
                        borderRadius: 10,
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--separator-subtle)'
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-xs"
                        disabled={docPageIdx <= 0 || processing}
                        onClick={() => handleSwitchDocPage(docPageIdx - 1)}
                        aria-label="Previous page"
                      >
                        <ChevronLeft size={14} /> Prev
                      </button>
                      <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--label-primary)' }}>
                        {docPages[docPageIdx]?.label || `Page ${docPageIdx + 1}`} ({docPageIdx + 1} / {docPages.length})
                      </span>
                      <button
                        type="button"
                        className="btn btn-xs"
                        disabled={docPageIdx >= docPages.length - 1 || processing}
                        onClick={() => handleSwitchDocPage(docPageIdx + 1)}
                        aria-label="Next page"
                      >
                        Next <ChevronRight size={14} />
                      </button>
                    </div>
                  )}

                  {uploadedUrl && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="segmented" style={{ width: '100%' }}>
                        <button
                          type="button"
                          style={{ flex: 1, fontSize: '0.74rem' }}
                          className={ocrMode === 'handwriting' ? 'active' : ''}
                          disabled={readingNoteOcr}
                          onClick={() => setOcrMode('handwriting')}
                        >
                          Handwriting AI
                        </button>
                        <button
                          type="button"
                          style={{ flex: 1, fontSize: '0.74rem' }}
                          className={ocrMode === 'printed' ? 'active' : ''}
                          disabled={readingNoteOcr}
                          onClick={() => setOcrMode('printed')}
                        >
                          Printed Text
                        </button>
                      </div>
                      <button
                        id="btn-read-past-note-ocr"
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={readingNoteOcr || processing}
                        onClick={handleReadPastNoteHandwriting}
                      >
                        <ScanLine size={14} />
                        {readingNoteOcr
                          ? `${readNoteProgress.status || 'Reading…'} ${readNoteProgress.progress}%`
                          : 'Read Handwritten Text from Note'}
                      </button>
                      {readingNoteOcr && (
                        <div
                          style={{
                            width: '100%',
                            height: 4,
                            borderRadius: 999,
                            background: 'var(--bg-secondary)',
                            overflow: 'hidden'
                          }}
                        >
                          <div
                            style={{
                              width: `${Math.max(4, Math.min(100, readNoteProgress.progress || 0))}%`,
                              height: '100%',
                              background: 'var(--label-primary)',
                              transition: 'width 180ms ease'
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="scan-preset-pills">
                    {SCAN_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`preset-pill ${scanPreset === p.id ? 'active' : ''}`}
                        onClick={() => handleApplyScanPreset(p)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {captureMode === 'draw' && (
                <div className="draw-pad-wrap">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink)' }}>
                      Drawing glyph: <strong style={{ color: 'var(--stamp)', fontSize: '1.05rem' }}>"{selectedChar}"</strong>
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => setStrokes((s) => s.slice(0, -1))}
                      >
                        <RotateCcw size={12} /> Undo
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => setStrokes([])}
                      >
                        <Eraser size={12} /> Clear
                      </button>
                    </div>
                  </div>
                  <canvas
                    ref={drawCanvasRef}
                    width={220}
                    height={220}
                    className="draw-canvas"
                    onMouseDown={handleDrawStart}
                    onMouseMove={handleDrawMove}
                    onMouseUp={handleDrawEnd}
                    onMouseLeave={handleDrawEnd}
                    onTouchStart={handleDrawStart}
                    onTouchMove={handleDrawMove}
                    onTouchEnd={handleDrawEnd}
                  />
                  <div className="slider-row" style={{ width: '100%' }}>
                    <div className="slider-head">
                      <span>Pen Nib Thickness</span>
                      <span className="mono-val">{penSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={20}
                      value={penSize}
                      onChange={(e) => setPenSize(Number(e.target.value))}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-ink"
                    style={{ width: '100%' }}
                    onClick={handleApplyDrawnGlyph}
                  >
                    <PenTool size={14} /> Save "{selectedChar}" &amp; Next Letter
                  </button>
                </div>
              )}

              {(captureMode === 'template' || captureMode === 'notes') && uploadedUrl && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--linen-soft)' }}>
                  <div className="slider-row">
                    <div className="slider-head">
                      <span>Ink Extraction Threshold</span>
                      <span className="mono-val">{threshold}</span>
                    </div>
                    <input
                      type="range"
                      min={85}
                      max={215}
                      value={threshold}
                      onChange={(e) => setThreshold(Number(e.target.value))}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => handleReprocessImage()}
                  >
                    <ScanLine size={14} /> Re-Scan Ink with Threshold {threshold}
                  </button>
                </div>
              )}
            </div>

            {/* Font Metric Fine-Tuning */}
            <div className="folio-section">
              <div className="section-label">
                <span>2. Font Metric Tuning</span>
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>Letter Spacing (Tracking)</span>
                  <span className="mono-val">{letterSpacing} u</span>
                </div>
                <input
                  type="range"
                  min={-80}
                  max={140}
                  step={5}
                  value={letterSpacing}
                  onChange={(e) => setLetterSpacing(Number(e.target.value))}
                />
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>Natural Handwriting Slant</span>
                  <span className="mono-val">{slantDeg}°</span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={18}
                  step={1}
                  value={slantDeg}
                  onChange={(e) => setSlantDeg(Number(e.target.value))}
                />
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>Glyph Scale / Weight</span>
                  <span className="mono-val">{Math.round(strokeWeight * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={strokeWeight}
                  onChange={(e) => setStrokeWeight(Number(e.target.value))}
                />
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>Baseline Elevation</span>
                  <span className="mono-val">{baselineOffset} u</span>
                </div>
                <input
                  type="range"
                  min={-120}
                  max={120}
                  step={10}
                  value={baselineOffset}
                  onChange={(e) => setBaselineOffset(Number(e.target.value))}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Live Preview, Past-Note Picker & Character Set Grid */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Live Compiled Font Preview */}
          <div className="folio-card">
            <div className="folio-section">
              <div className="section-label">
                <span>Live Compiled Font Preview</span>
                {capturedCount > 0 && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--success)', textTransform: 'none', letterSpacing: 0 }}>
                    <CheckCircle2 size={13} /> TrueType (.ttf) ready
                  </span>
                )}
              </div>

              <input
                className="input"
                style={{ marginBottom: 10 }}
                value={previewSentence}
                maxLength={240}
                onChange={(e) => setPreviewSentence(sanitizePaperText(e.target.value, 240))}
                placeholder="Type any sentence to test your handwriting font…"
              />

              <div
                className="font-preview-box"
                style={{
                  fontFamily: previewFamily
                    ? `'${previewFamily}', 'Kalam', cursive`
                    : "'Kalam', cursive"
                }}
              >
                {capturedCount === 0 ? (
                  'Upload a filled template, past handwritten note, or sketch letters on the Draw Pad to see your custom font render here in real time.'
                ) : (
                  <OrganicText
                    text={previewSentence}
                    lineIndex={1}
                    note={{ letterSkew: slantDeg || -4, sizeVariance: 44, jitter: 46, slantVariance: 42, pressureVariance: 36 }}
                    pxPerMm={3.0}
                    variantFamilies={previewFamily ? getCustomFontVariantFamilies(previewFamily) : []}
                    inkColor="var(--label-primary)"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Interactive Past Notes Crop, Multi-Page PDF/Word Viewer & Handwriting Reader */}
          {captureMode === 'notes' && (uploadedUrl || readNoteText) && (
            <div className="folio-card">
              <div className="folio-section">
                <div className="section-label">
                  <span>
                    {docName ? `Past Note — ${docName}` : 'Assign Letters from Your Past Note'}
                  </span>
                  <span style={{ color: 'var(--stamp)', textTransform: 'none', letterSpacing: 0 }}>
                    Target character: <strong>"{selectedChar}"</strong>
                  </span>
                </div>

                {uploadedUrl && (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                        marginBottom: 10
                      }}
                    >
                      <p className="helper-note" style={{ margin: 0 }}>
                        Drag a rectangle around any letter OR click an auto-detected stroke below to assign it to <strong>"{selectedChar}"</strong>.
                      </p>
                      <button
                        type="button"
                        className="btn btn-xs"
                        disabled={readingNoteOcr || processing}
                        onClick={handleReadPastNoteHandwriting}
                      >
                        <ScanLine size={13} />
                        {readingNoteOcr ? `Reading ${readNoteProgress.progress}%` : 'Read Handwritten Note'}
                      </button>
                    </div>

                    <div
                      className="crop-stage"
                      onMouseDown={handleCropDown}
                      onMouseMove={handleCropMove}
                      onMouseUp={handleCropUp}
                    >
                      <img ref={noteImgRef} src={uploadedUrl} alt="Uploaded handwritten notes" draggable={false} />
                      {cropRect && (
                        <div
                          className="crop-rect"
                          style={{
                            left: `${cropRect.x * 100}%`,
                            top: `${cropRect.y * 100}%`,
                            width: `${cropRect.w * 100}%`,
                            height: `${cropRect.h * 100}%`
                          }}
                        />
                      )}
                    </div>

                    {segments.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <div className="helper-note" style={{ marginBottom: 6 }}>
                          Auto-detected letter candidates ({segments.length}):
                        </div>
                        <div className="segment-strip">
                          {segments.map((seg) => (
                            <button
                              key={seg.id}
                              type="button"
                              className={`segment-thumb ${activeSegmentId === seg.id ? 'active' : ''}`}
                              onClick={() => handleAssignSegment(seg)}
                              title={`Assign to "${selectedChar}"`}
                            >
                              <img src={seg.previewUrl} alt="Detected stroke" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {readNoteText && (
                  <div
                    style={{
                      marginTop: uploadedUrl ? 14 : 0,
                      paddingTop: uploadedUrl ? 12 : 0,
                      borderTop: uploadedUrl ? '1px solid var(--separator-subtle)' : 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap'
                      }}
                    >
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--label-primary)' }}>
                        Recognized Text
                        {readNoteConfidence !== null ? ` (${readNoteConfidence}% match)` : ''}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => {
                            const sample = sanitizePaperText(readNoteText.replace(/\s+/g, ' ').trim(), 240);
                            if (sample) {
                              setPreviewSentence(sample);
                              onNotify('Loaded recognized handwritten text into Live Font Preview.');
                            }
                          }}
                        >
                          Test in Font Preview
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => {
                            navigator.clipboard?.writeText(readNoteText).then(
                              () => onNotify('Copied recognized text to clipboard.'),
                              () => onNotify('Could not copy text.', true)
                            );
                          }}
                        >
                          Copy Text
                        </button>
                      </div>
                    </div>
                    <textarea
                      className="input"
                      rows={4}
                      value={readNoteText}
                      onChange={(e) => setReadNoteText(e.target.value)}
                      style={{
                        width: '100%',
                        resize: 'vertical',
                        fontFamily: 'inherit',
                        fontSize: '0.84rem',
                        lineHeight: 1.45
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 68-Character Glyph Matrix */}
          <div className="folio-card">
            <div className="folio-section">
              <div className="section-label">
                <span>Character Glyph Atlas ({capturedCount} / {TEMPLATE_CHARS.length} Captured)</span>
                {glyphs[selectedChar] && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => {
                      const next = { ...glyphs };
                      delete next[selectedChar];
                      setGlyphs(next);
                    }}
                  >
                    Clear "{selectedChar}"
                  </button>
                )}
              </div>

              <div className="glyph-grid">
                {TEMPLATE_CHARS.map((ch) => {
                  const data = glyphs[ch];
                  const svgPath = data ? glyphContoursToSvgPath(data) : '';
                  return (
                    <button
                      key={ch}
                      type="button"
                      className={`glyph-cell ${selectedChar === ch ? 'selected' : ''} ${data ? 'captured' : ''}`}
                      onClick={() => {
                        setSelectedChar(ch);
                        setStrokes([]);
                      }}
                    >
                      <span className="glyph-char-label">{ch}</span>
                      <div className="glyph-svg-box">
                        {data && svgPath ? (
                          <svg viewBox="-60 -40 1000 1040" width="42" height="42">
                            <path d={svgPath} fill="#1E1E1E" fillRule="evenodd" />
                          </svg>
                        ) : (
                          <span className="glyph-empty-dot">{ch}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
