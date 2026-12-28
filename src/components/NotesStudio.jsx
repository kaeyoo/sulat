import React, {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import {
  Printer,
  Save,
  Plus,
  Trash2,
  Eye,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Maximize2,
  Minimize2,
  Type,
  PenTool,
  Highlighter,
  MoveUpRight,
  Square,
  Circle,
  StickyNote,
  Eraser,
  Undo2,
  Redo2,
  Download,
  RotateCcw,
  AlertCircle,
  Layers,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  ScanLine,
  Upload,
  Camera,
  X,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Underline,
  Strikethrough,
  List,
  Settings
} from 'lucide-react';
import {
  PAPER_PRESETS,
  PAPER_PRESET_LIST,
  YELLOW_PAD_BRANDS,
  resolvePaperAppearance,
  INK_COLORS,
  HANDWRITING_PRESETS,
  createDefaultCalibration
} from '../lib/paperPresets.js';
import {
  paginateNoteLines,
  printNotesDocument,
  printCalibrationSheet,
  exportPageToPng,
  computeLineIndentMm
} from '../lib/printEngine.js';
import { getCustomFontVariantFamilies } from '../lib/fontEngine.js';
import {
  runNoteOcr,
  formatParsedNote,
  countWords,
  SAMPLE_SCAN_TEXT
} from '../lib/noteParser.js';
import { extractDocumentPages, detectDocumentKind } from '../lib/documentReader.js';
import {
  validateNote,
  validateCalibration,
  validateScan,
  validateImageFile,
  validateScannerFile,
  validateHandwritingNaturalness,
  sanitizePaperText,
  LIMITS
} from '../lib/validation.js';
import { PaperCanvasLayer } from './PaperCanvasLayer.jsx';
import { OrganicText } from './OrganicText.jsx';

const INSPECTOR_TABS = [
  { id: 'text', label: 'Text', icon: Type },
  { id: 'paper', label: 'Paper', icon: Layers },
  { id: 'scan', label: 'Scan', icon: ScanLine }
];

const CANVAS_TOOLS = [
  { id: 'text', label: 'Text', shortcut: 'T', icon: Type },
  { id: 'pen', label: 'Pen', shortcut: 'P', icon: PenTool },
  { id: 'highlighter', label: 'Highlight', shortcut: 'H', icon: Highlighter },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: MoveUpRight },
  { id: 'rect', label: 'Box', shortcut: 'R', icon: Square },
  { id: 'ellipse', label: 'Circle', shortcut: 'O', icon: Circle },
  { id: 'callout', label: 'Text Box', shortcut: 'N', icon: StickyNote },
  { id: 'eraser', label: 'Erase', shortcut: 'E', icon: Eraser }
];

const STROKE_WIDTHS = [
  { label: 'Fine', mm: 0.45 },
  { label: 'Med', mm: 0.75 },
  { label: 'Bold', mm: 1.25 }
];

const SCAN_MODES = [
  { id: 'lecture', label: 'Lecture' },
  { id: 'summary', label: 'Summary' },
  { id: 'qa', label: 'Q&A' },
  { id: 'verbatim', label: 'Exact' }
];

export function NotesStudio({
  initialInspectorTab = 'text',
  onBackToHome,
  onOpenSettings,
  note,
  onChangeNote,
  onSaveNote,
  savingNote,
  allFonts,
  calibrations,
  activeCalibration,
  onChangeCalibration,
  onSelectCalibration,
  onSaveCalibration,
  onDeleteCalibration,
  savingCalibration,
  savedScans,
  onSaveScan,
  onDeleteScan,
  savingScan,
  onOpenFontStudioTab,
  onNotify
}) {
  const [inspectorTab, setInspectorTab] = useState(initialInspectorTab || 'text');
  useEffect(() => {
    if (initialInspectorTab) setInspectorTab(initialInspectorTab);
  }, [initialInspectorTab]);

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 980 : false
  );
  // On mobile, open directly to the full-width paper first; user taps Text / Paper / Scan to expand cleanly
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 980px)');
    if (!mq) return undefined;
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  const [showAdvancedRhythm, setShowAdvancedRhythm] = useState(false);
  const [showCalibrationDrawer, setShowCalibrationDrawer] = useState(false);
  const [printMode, setPrintMode] = useState('ink_only'); // 'ink_only' | 'full_paper'
  const [showGuides, setShowGuides] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const stageRef = useRef(null);
  // Pre-compute accurate initial stage width synchronously so frame 1 NEVER snaps or lags!
  const [stageWidth, setStageWidth] = useState(() => {
    if (typeof window === 'undefined') return 620;
    const vw = window.innerWidth;
    return vw <= 980 ? Math.max(280, vw - 24) : Math.min(920, Math.max(460, vw - 404));
  });

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const measure = () => {
      const next = el.clientWidth;
      if (next > 0) {
        setStageWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Realistic paper smudge & custom uploaded/photographed paper
  const [paperSmudge, setPaperSmudge] = useState(68);
  const [customPaperUrl, setCustomPaperUrl] = useState(null);
  const [customPaperName, setCustomPaperName] = useState('');

  // Excalidraw-style canvas tools + Undo/Redo
  const [activeTool, setActiveTool] = useState('text');
  const [strokeWidthMm, setStrokeWidthMm] = useState(0.75);
  const [directEditPaper, setDirectEditPaper] = useState(false);
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);

  // Merged Parsing Scanner state
  const [scanTitle, setScanTitle] = useState('Lecture Handout');
  const [scanMode, setScanMode] = useState('lecture');
  const [scanRaw, setScanRaw] = useState('');
  const [scanParsed, setScanParsed] = useState('');
  const [ocrState, setOcrState] = useState({ running: false, status: '', progress: 0, confidence: null });

  const canvasElements = useMemo(() => {
    if (Array.isArray(note.canvasElements)) return note.canvasElements;
    if (typeof note.canvasJson === 'string' && note.canvasJson.trim()) {
      try {
        const parsed = JSON.parse(note.canvasJson);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }, [note.canvasElements, note.canvasJson]);

  const styleMeta = useMemo(
    () => canvasElements.find((el) => el.type === 'style_meta') || {},
    [canvasElements]
  );
  const textAlign = styleMeta.textAlign || 'left';
  const textUnderline = Boolean(styleMeta.textUnderline);
  const textStrike = Boolean(styleMeta.textStrike);
  const charSpacing = Number.isFinite(Number(styleMeta.charSpacing))
    ? Number(styleMeta.charSpacing)
    : 0;
  const yellowPadBrand = styleMeta.yellowPadBrand || 'victory';
  const padNo = typeof styleMeta.padNo === 'string' ? styleMeta.padNo : '';

  const basePaperPreset = PAPER_PRESETS[note.paperPreset] || PAPER_PRESETS.yellow_legal;
  const paperPreset = useMemo(
    () => resolvePaperAppearance(basePaperPreset, yellowPadBrand),
    [basePaperPreset, yellowPadBrand]
  );
  const activeFont = allFonts.find((f) => f.id === note.fontId) || allFonts[0];
  const activeFontFamily = activeFont?.isCustom
    ? `'${activeFont.cssFamily}', 'Kalam', cursive`
    : activeFont?.cssFamily || "'Kalam', cursive";

  const letterSkew = Number.isFinite(Number(note.letterSkew)) ? Number(note.letterSkew) : -5;
  const sizeVariance = Number.isFinite(Number(note.sizeVariance)) ? Number(note.sizeVariance) : 36;

  // Local instant-response typing buffer so keystrokes NEVER block on pagination/Canvas measurement
  const [draftContent, setDraftContent] = useState(note.content || '');
  const contentSyncTimerRef = useRef(null);
  const latestNoteRef = useRef(note);
  latestNoteRef.current = note;
  const latestCanvasRef = useRef(canvasElements);
  latestCanvasRef.current = canvasElements;
  const onChangeNoteRef = useRef(onChangeNote);
  onChangeNoteRef.current = onChangeNote;

  // Sync draftContent when switching notes or when content changes externally (scanner/sample/bullet)
  useEffect(() => {
    if (!directEditPaper) {
      setDraftContent(note.content || '');
    }
  }, [note.id, note.content, directEditPaper]);

  // Reset transient editor state whenever switching to another note
  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setActivePageIdx(0);
    setDirectEditPaper(false);
    setDraftContent(note.content || '');
  }, [note.id]);

  // Clean up pending content sync timer on unmount
  useEffect(() => {
    return () => {
      if (contentSyncTimerRef.current) clearTimeout(contentSyncTimerRef.current);
    };
  }, []);

  const flushDraftContent = useCallback((overrideText = null) => {
    if (contentSyncTimerRef.current) {
      clearTimeout(contentSyncTimerRef.current);
      contentSyncTimerRef.current = null;
    }
    const text = overrideText !== null ? overrideText : draftContent;
    if (text !== (latestNoteRef.current.content || '')) {
      onChangeNoteRef.current({ ...latestNoteRef.current, content: text });
    }
  }, [draftContent]);

  const handleDraftContentChange = (rawVal) => {
    const clean = sanitizePaperText(rawVal);
    setDraftContent(clean);
    if (contentSyncTimerRef.current) clearTimeout(contentSyncTimerRef.current);
    contentSyncTimerRef.current = setTimeout(() => {
      contentSyncTimerRef.current = null;
      startTransition(() => {
        onChangeNoteRef.current({ ...latestNoteRef.current, content: clean });
      });
    }, 160);
  };

  const updateCanvasElements = useCallback((nextElements, recordUndo = true) => {
    if (recordUndo) {
      const snapshot = latestCanvasRef.current;
      setUndoStack((prev) => [...prev.slice(-24), snapshot]);
      setRedoStack([]);
    }
    onChangeNoteRef.current({
      ...latestNoteRef.current,
      canvasElements: nextElements,
      canvasJson: JSON.stringify(nextElements)
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const prev = u[u.length - 1];
      setRedoStack((r) => [...r.slice(-24), latestCanvasRef.current]);
      updateCanvasElements(prev, false);
      return u.slice(0, -1);
    });
  }, [updateCanvasElements]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u.slice(-24), latestCanvasRef.current]);
      updateCanvasElements(next, false);
      return r.slice(0, -1);
    });
  }, [updateCanvasElements]);

  const shortcutRef = useRef({});

  // Mount global keyboard shortcut listener ONCE (zero per-keystroke listener churn!)
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        shortcutRef.current.save?.();
        return;
      }
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) shortcutRef.current.redo?.();
        else shortcutRef.current.undo?.();
        return;
      }

      const key = e.key.toLowerCase();
      const match = CANVAS_TOOLS.find((t) => t.shortcut.toLowerCase() === key);
      if (match) {
        setActiveTool(match.id);
        if (match.id !== 'text') setDirectEditPaper(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const marginTopMm = Number.isFinite(Number(note.marginTopMm))
    ? Number(note.marginTopMm)
    : activeCalibration?.paperPreset === note.paperPreset
      ? activeCalibration.marginTopMm
      : paperPreset.marginTopMm;
  const marginBottomMm = Number.isFinite(Number(note.marginBottomMm))
    ? Number(note.marginBottomMm)
    : activeCalibration?.paperPreset === note.paperPreset
      ? activeCalibration.marginBottomMm
      : paperPreset.marginBottomMm;
  const marginLeftMm = Number.isFinite(Number(note.marginLeftMm))
    ? Number(note.marginLeftMm)
    : activeCalibration?.paperPreset === note.paperPreset
      ? activeCalibration.marginLeftMm
      : paperPreset.marginLeftMm;
  const marginRightMm = Number.isFinite(Number(note.marginRightMm))
    ? Number(note.marginRightMm)
    : activeCalibration?.paperPreset === note.paperPreset
      ? activeCalibration.marginRightMm
      : paperPreset.marginRightMm;
  const lineSpacingMm = Number.isFinite(Number(note.lineSpacingMm))
    ? Number(note.lineSpacingMm)
    : activeCalibration?.paperPreset === note.paperPreset
      ? activeCalibration.lineSpacingMm
      : paperPreset.lineSpacingMm;

  const effectiveCalibration = useMemo(
    () => ({
      ...activeCalibration,
      paperPreset: paperPreset.id,
      paperWidthMm: paperPreset.paperWidthMm,
      paperHeightMm: paperPreset.paperHeightMm,
      lineSpacingMm,
      marginTopMm,
      marginBottomMm,
      marginLeftMm,
      marginRightMm,
      offsetXMm: activeCalibration?.offsetXMm || 0,
      offsetYMm: activeCalibration?.offsetYMm || 0,
      baselineShiftMm: activeCalibration?.baselineShiftMm ?? -0.5,
      scaleX: activeCalibration?.scaleX ?? 100,
      scaleY: activeCalibration?.scaleY ?? 100,
      rotationDeg: activeCalibration?.rotationDeg ?? 0
    }),
    [
      paperPreset,
      lineSpacingMm,
      marginTopMm,
      marginBottomMm,
      marginLeftMm,
      marginRightMm,
      activeCalibration
    ]
  );

  const updateTextStyle = (patch) => {
    const others = canvasElements.filter((el) => el.type !== 'style_meta');
    const nextMeta = {
      id: 'style_meta',
      type: 'style_meta',
      textAlign,
      textUnderline,
      textStrike,
      charSpacing,
      yellowPadBrand,
      padNo,
      ...patch
    };
    const next = [...others, nextMeta];
    onChangeNote({
      ...note,
      canvasElements: next,
      canvasJson: JSON.stringify(next)
    });
  };

  const noteWithMetrics = useMemo(
    () => ({
      ...note,
      content: directEditPaper ? draftContent : note.content,
      letterSkew,
      sizeVariance,
      marginTopMm,
      marginBottomMm,
      marginLeftMm,
      marginRightMm,
      lineSpacingMm,
      textAlign,
      textUnderline,
      textStrike,
      charSpacing,
      yellowPadBrand,
      padNo,
      canvasJson: JSON.stringify(canvasElements)
    }),
    [
      note,
      directEditPaper,
      draftContent,
      letterSkew,
      sizeVariance,
      marginTopMm,
      marginBottomMm,
      marginLeftMm,
      marginRightMm,
      lineSpacingMm,
      textAlign,
      textUnderline,
      textStrike,
      charSpacing,
      yellowPadBrand,
      padNo,
      canvasElements
    ]
  );

  // Defer heavy pagination & per-character handwriting re-renders so sliders & typing stay 120fps
  const deferredNoteMetrics = useDeferredValue(noteWithMetrics);

  const validation = useMemo(
    () => validateNote(noteWithMetrics, paperPreset.paperWidthMm, paperPreset.paperHeightMm),
    [noteWithMetrics, paperPreset]
  );
  const naturalness = useMemo(
    () => validateHandwritingNaturalness(noteWithMetrics),
    [noteWithMetrics]
  );
  const calValidation = useMemo(
    () => validateCalibration(effectiveCalibration),
    [effectiveCalibration]
  );
  const scanWordCount = countWords(scanParsed);
  const scanValidation = useMemo(
    () =>
      validateScan({
        title: scanTitle,
        rawText: scanRaw || scanParsed,
        parsedText: scanParsed,
        wordCount: scanWordCount
      }),
    [scanTitle, scanRaw, scanParsed, scanWordCount]
  );

  const handleSaveClick = () => {
    flushDraftContent();
    if (!validation.valid) {
      onNotify?.(validation.firstError, true);
      return;
    }
    onSaveNote(noteWithMetrics);
  };

  shortcutRef.current = {
    save: handleSaveClick,
    undo: handleUndo,
    redo: handleRedo
  };

  const { pages, linesPerPage, totalLines } = useMemo(
    () => paginateNoteLines(deferredNoteMetrics, effectiveCalibration, activeFont),
    [deferredNoteMetrics, effectiveCalibration, activeFont]
  );

  const safePageIdx = Math.min(activePageIdx, Math.max(0, pages.length - 1));
  const currentLines = pages[safePageIdx] || [''];
  const pageDrawingCount = canvasElements.filter(
    (el) => el.type !== 'style_meta' && (el.page ?? 0) === safePageIdx
  ).length;

  const availableStageW =
    stageWidth > 80 ? Math.max(240, stageWidth - (stageWidth < 520 ? 4 : 24)) : 620;
  const fitPxPerMm = Math.min(3.45, Math.max(1.2, availableStageW / effectiveCalibration.paperWidthMm));
  const pxPerMm = fitPxPerMm * zoom;
  const sheetW = effectiveCalibration.paperWidthMm * pxPerMm;
  const sheetH = effectiveCalibration.paperHeightMm * pxPerMm;
  const fontSizePx =
    (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1) * pxPerMm;
  const wordGapEm = ((note.wordSpacing || 100) / 100) * 0.24;

  // Add a clean draggable/resizable floating Canva Text Box
  const handleAddTextBox = () => {
    const id = `el_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    updateCanvasElements([
      ...canvasElements,
      {
        id,
        page: safePageIdx,
        type: 'callout',
        x: Math.max(10, marginLeftMm + 8),
        y: Math.max(12, marginTopMm + 16),
        widthMm: 64,
        fontSizePt: note.fontSizePt || 14,
        text: 'Type here…',
        color: note.inkColor || '#111111'
      }
    ]);
    setActiveTool('callout');
    onNotify?.('Added text box — drag to move, use handles to resize, or double-click to type.');
  };

  // Toggle bullet prefix on the last non-empty line (or insert a new bullet)
  const handleToggleBulletList = () => {
    const raw = note.content || '';
    if (!raw.trim()) {
      onChangeNote({ ...note, content: '- ' });
      setActiveTool('text');
      setDirectEditPaper(true);
      return;
    }
    const lines = raw.split('\n');
    let targetIdx = lines.length - 1;
    while (targetIdx > 0 && lines[targetIdx].trim() === '') targetIdx -= 1;
    const line = lines[targetIdx];
    if (/^\s*[-•*]\s+/.test(line)) {
      lines[targetIdx] = line.replace(/^(\s*)[-•*]\s+/, '$1');
    } else {
      lines[targetIdx] = `- ${line}`;
    }
    onChangeNote({ ...note, content: sanitizePaperText(lines.join('\n')) });
  };

  // Custom Paper Upload / Camera Photo handler
  const handleUploadCustomPaper = (file) => {
    if (!file) return;
    const err = validateImageFile(file);
    if (err) {
      onNotify?.(err, true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCustomPaperUrl(reader.result);
      setCustomPaperName(file.name);
      onNotify?.(`Loaded your paper "${file.name}". Adjust margins & line spacing to match its lines.`);
    };
    reader.readAsDataURL(file);
  };

  // Calibration helper inside Paper tab
  const updateCal = (key, val) => {
    onChangeCalibration({ ...effectiveCalibration, [key]: val });
  };
  const stepCal = (key, delta, min, max, decimals = 1) => {
    const next = Math.max(
      min,
      Math.min(max, Number(((effectiveCalibration[key] || 0) + delta).toFixed(decimals)))
    );
    updateCal(key, next);
  };

  // Merged Parsing Scanner file handler
  const handleScanFile = async (file) => {
    if (!file) return;
    const fileErr = validateScannerFile(file);
    if (fileErr) {
      onNotify?.(fileErr, true);
      return;
    }
    const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 140);
    setScanTitle(baseTitle || 'Scanned Note');
    const kind = detectDocumentKind(file);

    if (kind === 'text') {
      const text = sanitizePaperText(await file.text(), LIMITS.SCAN_TEXT_MAX);
      setScanRaw(text);
      setScanParsed(formatParsedNote(text, scanMode, baseTitle));
      onNotify?.(`Parsed ${countWords(text)} words from file.`);
      return;
    }

    if (kind === 'pdf' || kind === 'docx') {
      setOcrState({
        running: true,
        status: kind === 'pdf' ? 'Opening PDF…' : 'Opening Word document…',
        progress: 6,
        confidence: null
      });
      try {
        const doc = await extractDocumentPages(file, {
          maxPages: 6,
          maxImages: 6,
          scale: 2.8,
          onProgress: (prog) => setOcrState((prev) => ({ ...prev, ...prog, running: true }))
        });

        const chunks = [];
        if (doc.extractedText && doc.extractedText.trim()) {
          chunks.push(doc.extractedText.trim());
        }

        // If scanned handwritten PDF (little/no embedded text) or Word doc with handwritten note photos, run OCR!
        const shouldOcrPages =
          doc.pages.length > 0 &&
          (kind === 'docx' || (doc.extractedText || '').trim().length < 40);

        let avgConf = null;
        if (shouldOcrPages) {
          const ocrLimit = Math.min(doc.pages.length, 4);
          let confSum = 0;
          let confCount = 0;
          for (let i = 0; i < ocrLimit; i++) {
            const pg = doc.pages[i];
            setOcrState({
              running: true,
              status: `Reading handwritten note (${pg.label} of ${ocrLimit})…`,
              progress: Math.round(35 + (i / ocrLimit) * 58),
              confidence: null
            });
            const res = await runNoteOcr(
              pg.dataUrl,
              (prog) => {
                const pageFrac = (prog.progress || 0) / 100;
                setOcrState({
                  running: true,
                  status: prog.status || `Reading handwriting (${pg.label} of ${ocrLimit})…`,
                  progress: Math.round(35 + ((i + pageFrac) / ocrLimit) * 60),
                  confidence: null
                });
                if (prog.partialText) {
                  setScanRaw(sanitizePaperText([...chunks, prog.partialText].join('\n\n'), LIMITS.SCAN_TEXT_MAX));
                }
              },
              { mode: 'handwriting' }
            );
            if (res.rawText && res.rawText.trim()) {
              chunks.push(res.rawText.trim());
              confSum += res.confidence || 0;
              confCount++;
            }
          }
          if (confCount > 0) avgConf = Math.round(confSum / confCount);
        }

        const combined = sanitizePaperText(chunks.join('\n\n'), LIMITS.SCAN_TEXT_MAX);
        if (!combined.trim()) {
          setOcrState({ running: false, status: 'No text detected', progress: 100, confidence: 0 });
          onNotify?.(
            'No readable text or handwritten ink found in this document. Try a clearer scan.',
            true
          );
          return;
        }
        setScanRaw(combined);
        const formatted = formatParsedNote(combined, scanMode, baseTitle).slice(
          0,
          LIMITS.SCAN_TEXT_MAX
        );
        setScanParsed(formatted);
        setOcrState({ running: false, status: 'Done', progress: 100, confidence: avgConf });
        onNotify?.(
          `Read ${countWords(formatted)} words from ${kind === 'pdf' ? 'PDF' : 'Word document'}${avgConf ? ` (${avgConf}% capture)` : ''}.`
        );
      } catch (err) {
        setOcrState({ running: false, status: 'Read failed', progress: 0, confidence: null });
        onNotify?.(`Could not read document: ${err.message}`, true);
      }
      return;
    }

    setOcrState({ running: true, status: 'Enhancing photo…', progress: 8, confidence: null });
    try {
      const result = await runNoteOcr(
        file,
        (prog) => {
          setOcrState((prev) => ({ ...prev, ...prog, running: true }));
          if (prog.partialText) {
            setScanRaw(sanitizePaperText(prog.partialText, LIMITS.SCAN_TEXT_MAX));
          }
        },
        { mode: 'handwriting' }
      );
      if (!result.rawText.trim()) {
        setOcrState({ running: false, status: 'No text detected', progress: 100, confidence: 0 });
        onNotify?.('No readable text found in image. Try a clearer photo.', true);
        return;
      }
      const clean = sanitizePaperText(result.rawText, LIMITS.SCAN_TEXT_MAX);
      setScanRaw(clean);
      const formatted = formatParsedNote(clean, scanMode, baseTitle).slice(0, LIMITS.SCAN_TEXT_MAX);
      setScanParsed(formatted);
      setOcrState({ running: false, status: 'Done', progress: 100, confidence: result.confidence });
      onNotify?.(`Scanned ${countWords(formatted)} words (${result.confidence}% confidence).`);
    } catch (err) {
      setOcrState({ running: false, status: 'Scan failed', progress: 0, confidence: null });
      onNotify?.(`Could not scan image: ${err.message}`, true);
    }
  };

  const handleInsertScanOntoPaper = (append = false) => {
    if (!scanParsed.trim()) return;
    const nextContent = append && note.content.trim()
      ? `${note.content.trimEnd()}\n\n${scanParsed}`
      : scanParsed;
    onChangeNote({
      ...note,
      title: !note.title.trim() || note.title === 'Untitled Note' ? scanTitle : note.title,
      content: sanitizePaperText(nextContent)
    });
    setActivePageIdx(0);
    onNotify?.(append ? 'Appended scanned notes onto your paper.' : 'Placed scanned notes onto your paper.');
  };

  const handlePrint = () => {
    flushDraftContent();
    if (!validation.valid) {
      onNotify?.(validation.firstError, true);
      return;
    }
    printNotesDocument({
      note: noteWithMetrics,
      calibration: effectiveCalibration,
      paperPreset,
      activeFont,
      canvasElements,
      customPaperUrl,
      paperSmudge,
      inkOnly: printMode === 'ink_only'
    });
  };

  const handleExportPng = async () => {
    flushDraftContent();
    await exportPageToPng({
      note: noteWithMetrics,
      calibration: effectiveCalibration,
      paperPreset,
      activeFont,
      lines: currentLines,
      pageIndex: safePageIdx,
      linesPerPage,
      canvasElements,
      customPaperUrl,
      paperSmudge
    });
    onNotify?.(`Exported Page ${safePageIdx + 1} as PNG.`);
  };

  const handleResetMargins = () => {
    onChangeNote({
      ...note,
      marginTopMm: paperPreset.marginTopMm,
      marginBottomMm: paperPreset.marginBottomMm,
      marginLeftMm: paperPreset.marginLeftMm,
      marginRightMm: paperPreset.marginRightMm,
      lineSpacingMm: paperPreset.lineSpacingMm
    });
    onNotify?.(`Reset margins to ${paperPreset.name} defaults.`);
  };

  const handleApplyPreset = (preset) => {
    onChangeNote({
      ...note,
      letterSkew: preset.letterSkew,
      sizeVariance: preset.sizeVariance,
      jitter: preset.jitter,
      slantVariance: preset.slantVariance,
      pressureVariance: preset.pressureVariance
    });
  };

  const smudgeOpacity = Math.max(0, Math.min(1, paperSmudge / 100));
  const grainOpacity = paperPreset.isYellowPad ? 0.55 * smudgeOpacity : 0.35 * smudgeOpacity;

  const showInspectorAside = isMobileViewport ? mobilePanelOpen : !focusMode;

  return (
    <div className="studio-viewport-wrap ios-push-enter">
      {/* Single Clean Apple HIG Top Bar: < Notes | Inline Title | Settings */}
      <div className="ios-editor-bar">
        <button
          id="btn-back-notes"
          type="button"
          className="ios-back-btn"
          onClick={() => {
            flushDraftContent();
            onBackToHome?.();
          }}
        >
          <ChevronLeft size={18} strokeWidth={2.2} />
          <span>Notes</span>
        </button>

        <div className="ios-editor-title-wrap">
          <input
            id="note-title"
            className={`ios-editor-title-input ${validation.errors.title ? 'input-error' : ''}`}
            value={note.title}
            maxLength={LIMITS.NOTE_TITLE_MAX}
            placeholder="Untitled Note"
            onChange={(e) => onChangeNote({ ...note, title: e.target.value })}
          />
          <span className="ios-editor-meta">
            {paperPreset.shortName} • {totalLines} lines • {pages.length}{' '}
            {pages.length === 1 ? 'page' : 'pages'}
          </span>
        </div>

        {onOpenSettings && (
          <button
            id="btn-open-settings"
            type="button"
            className="apple-icon-btn ios-header-gear"
            style={{ flexShrink: 0 }}
            onClick={onOpenSettings}
            title="Settings"
            aria-label="Open Settings"
          >
            <Settings size={17} strokeWidth={1.9} />
          </button>
        )}
      </div>

      {/* Compact Mobile Settings Strip: Paper shows immediately; tap Text/Paper/Scan to expand or collapse */}
      {isMobileViewport && (
        <div className="mobile-inspector-bar" role="tablist" aria-label="Note tools">
          {INSPECTOR_TABS.map((t) => {
            const Icon = t.icon;
            const active = mobilePanelOpen && inspectorTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`mobile-inspector-pill ${active ? 'active' : ''}`}
                onClick={() => {
                  if (mobilePanelOpen && inspectorTab === t.id) {
                    setMobilePanelOpen(false);
                  } else {
                    setInspectorTab(t.id);
                    setMobilePanelOpen(true);
                  }
                }}
              >
                <Icon size={14} strokeWidth={active ? 2.2 : 1.8} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {!validation.valid && (
        <div className="validation-banner" role="alert">
          <AlertCircle size={15} />
          <span>{validation.firstError}</span>
        </div>
      )}

      <div className={`notes-studio-split ${!showInspectorAside ? 'focus-mode' : ''}`}>
        {/* Unified Compact Sticky Apple Inspector (Text | Paper | Scan) */}
        {showInspectorAside && (
          <aside className="studio-inspector folio-card" aria-label="Studio inspector">
            {!isMobileViewport && (
              <div
                className="inspector-tabbar"
                style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}
                role="tablist"
                aria-label="Studio tools"
              >
                {INSPECTOR_TABS.map((t) => {
                  const Icon = t.icon;
                  const active = inspectorTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`inspector-tab-btn ${active ? 'active' : ''}`}
                      onClick={() => setInspectorTab(t.id)}
                    >
                      <Icon size={15} strokeWidth={active ? 2.2 : 1.8} />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="inspector-scroll-body">
              {/* TAB 1: CLEAN TEXT TOOLS + HANDWRITING STYLE */}
              {inspectorTab === 'text' && (
                <div className="inspector-pane">
                  <div className="section-label">
                    <span>Text Tools</span>
                    <span className="mono-val">
                      {totalLines}L • {pages.length}P
                    </span>
                  </div>

                  {/* Single Clean Add Text Box + Compact Alignment & Format Bar */}
                  <div className="studio-text-top-actions">
                    <button
                      type="button"
                      className="studio-add-textbox-btn"
                      onClick={handleAddTextBox}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                        <Plus size={15} /> Add Text Box
                      </span>
                      <span style={{ fontSize: '0.72rem', fontWeight: 400, color: 'var(--label-tertiary)' }}>
                        Draggable &amp; resizable
                      </span>
                    </button>

                    <div className="studio-format-row">
                      <div className="studio-format-group" role="group" aria-label="Text alignment">
                        <button
                          type="button"
                          className={`studio-format-btn ${textAlign === 'left' ? 'active' : ''}`}
                          title="Align left"
                          aria-label="Align left"
                          onClick={() => updateTextStyle({ textAlign: 'left' })}
                        >
                          <AlignLeft size={14} />
                        </button>
                        <button
                          type="button"
                          className={`studio-format-btn ${textAlign === 'center' ? 'active' : ''}`}
                          title="Align center"
                          aria-label="Align center"
                          onClick={() => updateTextStyle({ textAlign: 'center' })}
                        >
                          <AlignCenter size={14} />
                        </button>
                        <button
                          type="button"
                          className={`studio-format-btn ${textAlign === 'right' ? 'active' : ''}`}
                          title="Align right"
                          aria-label="Align right"
                          onClick={() => updateTextStyle({ textAlign: 'right' })}
                        >
                          <AlignRight size={14} />
                        </button>
                      </div>

                      <div className="studio-format-group" role="group" aria-label="Text formatting">
                        <button
                          type="button"
                          className={`studio-format-btn ${textUnderline ? 'active' : ''}`}
                          title="Underline"
                          aria-label="Toggle underline"
                          onClick={() => updateTextStyle({ textUnderline: !textUnderline })}
                        >
                          <Underline size={14} />
                        </button>
                        <button
                          type="button"
                          className={`studio-format-btn ${textStrike ? 'active' : ''}`}
                          title="Strikethrough"
                          aria-label="Toggle strikethrough"
                          onClick={() => updateTextStyle({ textStrike: !textStrike })}
                        >
                          <Strikethrough size={14} />
                        </button>
                        <button
                          type="button"
                          className="studio-format-btn"
                          title="Toggle bullet on active line"
                          aria-label="Toggle bullet list"
                          onClick={handleToggleBulletList}
                        >
                          <List size={14} />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 500, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(note.showHeader)}
                        onChange={(e) => onChangeNote({ ...note, showHeader: e.target.checked })}
                      />
                      School Pad Header (Name / Date)
                    </label>
                  </div>

                  <div className="field" style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label htmlFor="note-font">Handwriting Font</label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={onOpenFontStudioTab}
                      >
                        + Create Mine
                      </button>
                    </div>
                    <select
                      id="note-font"
                      className="select"
                      value={note.fontId}
                      onChange={(e) => onChangeNote({ ...note, fontId: e.target.value })}
                    >
                      {allFonts.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.isCustom ? `★ ${f.name} (Yours)` : f.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field" style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label>Ink Tone</label>
                      <span className="mono-val">
                        {INK_COLORS.find((c) => c.hex === note.inkColor)?.name || note.inkColor}
                      </span>
                    </div>
                    <div className="ink-swatches">
                      {INK_COLORS.map((swatch) => (
                        <button
                          key={swatch.id}
                          type="button"
                          className={`ink-swatch ${note.inkColor === swatch.hex ? 'active' : ''}`}
                          style={{ background: swatch.hex }}
                          title={swatch.name}
                          aria-label={swatch.name}
                          onClick={() => onChangeNote({ ...note, inkColor: swatch.hex })}
                        />
                      ))}
                    </div>
                  </div>

                  {/* 1-Tap Realism Presets & Naturalness Guard */}
                  <div className="field" style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label>Realism Preset</label>
                      <span className="mono-val">Naturalness {naturalness.score}%</span>
                    </div>
                    <div className="preset-pill-grid">
                      {HANDWRITING_PRESETS.map((p) => {
                        const isMatch =
                          letterSkew === p.letterSkew && sizeVariance === p.sizeVariance;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className={`preset-pill ${isMatch ? 'active' : ''}`}
                            onClick={() => handleApplyPreset(p)}
                          >
                            {p.name}
                          </button>
                        );
                      })}
                    </div>
                    {naturalness.tooUniform && (
                      <div
                        style={{
                          marginTop: 8,
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: 'var(--bg-grouped)',
                          border: '0.5px solid var(--label-primary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8
                        }}
                      >
                        <span style={{ fontSize: '0.73rem', color: 'var(--label-primary)', lineHeight: 1.35 }}>
                          {naturalness.warning}
                        </span>
                        <button
                          type="button"
                          className="btn btn-xs btn-primary"
                          onClick={() => handleApplyPreset(HANDWRITING_PRESETS[1])}
                        >
                          Humanize
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>Writing Size</span>
                      <span className="mono-val">{note.fontSizePt} pt</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={24}
                      step={0.5}
                      value={note.fontSizePt}
                      onChange={(e) => onChangeNote({ ...note, fontSizePt: Number(e.target.value) })}
                    />
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>Line Spacing</span>
                      <span className="mono-val">{lineSpacingMm.toFixed(1)} mm</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={14}
                      step={0.2}
                      value={lineSpacingMm}
                      onChange={(e) =>
                        onChangeNote({ ...note, lineSpacingMm: Number(e.target.value) })
                      }
                    />
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>Character Spacing</span>
                      <span className="mono-val">
                        {charSpacing > 0 ? `+${Math.round(charSpacing * 100)}%` : `${Math.round(charSpacing * 100)}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-0.05}
                      max={0.16}
                      step={0.01}
                      value={charSpacing}
                      onChange={(e) => updateTextStyle({ charSpacing: Number(e.target.value) })}
                    />
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>Letter Skew (Slant)</span>
                      <span className="mono-val">
                        {letterSkew > 0 ? `+${letterSkew}°` : `${letterSkew}°`}
                      </span>
                    </div>
                    <input
                      id="slider-letter-skew"
                      type="range"
                      min={-18}
                      max={18}
                      step={1}
                      value={letterSkew}
                      onChange={(e) => onChangeNote({ ...note, letterSkew: Number(e.target.value) })}
                    />
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>Letter Variation</span>
                      <span className="mono-val">{sizeVariance}%</span>
                    </div>
                    <input
                      id="slider-size-variance"
                      type="range"
                      min={0}
                      max={100}
                      step={2}
                      value={sizeVariance}
                      onChange={(e) => onChangeNote({ ...note, sizeVariance: Number(e.target.value) })}
                    />
                  </div>

                  <button
                    type="button"
                    className="disclosure-btn"
                    onClick={() => setShowAdvancedRhythm((v) => !v)}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <SlidersHorizontal size={13} /> Fine-Tune Ink &amp; Rhythm
                    </span>
                    {showAdvancedRhythm ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  {showAdvancedRhythm && (
                    <div className="disclosure-body">
                      <div className="slider-row">
                        <div className="slider-head">
                          <span>Baseline Drift</span>
                          <span className="mono-val">{note.jitter}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={note.jitter}
                          onChange={(e) => onChangeNote({ ...note, jitter: Number(e.target.value) })}
                        />
                      </div>
                      <div className="slider-row">
                        <div className="slider-head">
                          <span>Tilt Variance</span>
                          <span className="mono-val">{note.slantVariance}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={note.slantVariance}
                          onChange={(e) =>
                            onChangeNote({ ...note, slantVariance: Number(e.target.value) })
                          }
                        />
                      </div>
                      <div className="slider-row">
                        <div className="slider-head">
                          <span>Ink Pressure</span>
                          <span className="mono-val">{note.pressureVariance}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={note.pressureVariance}
                          onChange={(e) =>
                            onChangeNote({ ...note, pressureVariance: Number(e.target.value) })
                          }
                        />
                      </div>
                      <div className="slider-row">
                        <div className="slider-head">
                          <span>Word Spacing</span>
                          <span className="mono-val">{note.wordSpacing}%</span>
                        </div>
                        <input
                          type="range"
                          min={70}
                          max={150}
                          step={5}
                          value={note.wordSpacing}
                          onChange={(e) =>
                            onChangeNote({ ...note, wordSpacing: Number(e.target.value) })
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: REALISTIC PAPER + CUSTOM PHOTO PAPER + MARGINS + MERGED CALIBRATION */}
              {inspectorTab === 'paper' && (
                <div className="inspector-pane">
                  <div className="field" style={{ marginBottom: 10 }}>
                    <label htmlFor="note-paper">Paper Format</label>
                    <select
                      id="note-paper"
                      className="select"
                      value={note.paperPreset}
                      onChange={(e) => {
                        const nextPreset = PAPER_PRESETS[e.target.value] || PAPER_PRESETS.yellow_legal;
                        onChangeNote({
                          ...note,
                          paperPreset: nextPreset.id,
                          marginTopMm: nextPreset.marginTopMm,
                          marginBottomMm: nextPreset.marginBottomMm,
                          marginLeftMm: nextPreset.marginLeftMm,
                          marginRightMm: nextPreset.marginRightMm,
                          lineSpacingMm: nextPreset.lineSpacingMm
                        });
                        onChangeCalibration({
                          ...effectiveCalibration,
                          paperPreset: nextPreset.id,
                          paperWidthMm: nextPreset.paperWidthMm,
                          paperHeightMm: nextPreset.paperHeightMm,
                          marginTopMm: nextPreset.marginTopMm,
                          marginBottomMm: nextPreset.marginBottomMm,
                          marginLeftMm: nextPreset.marginLeftMm,
                          marginRightMm: nextPreset.marginRightMm,
                          lineSpacingMm: nextPreset.lineSpacingMm
                        });
                        setActivePageIdx(0);
                      }}
                    >
                      {PAPER_PRESET_LIST.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Yellow Pad Brand Variety (Victory / Valiant / Classic Legal) */}
                  {paperPreset.isYellowPad && !customPaperUrl && (
                    <div className="field" style={{ marginBottom: 12 }}>
                      <label>Yellow Pad Variety</label>
                      <div className="pad-brand-grid" role="radiogroup" aria-label="Yellow pad brand variety">
                        {YELLOW_PAD_BRANDS.map((brand) => {
                          const active = yellowPadBrand === brand.id;
                          return (
                            <button
                              key={brand.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              className={`pad-brand-chip ${active ? 'active' : ''}`}
                              onClick={() => updateTextStyle({ yellowPadBrand: brand.id })}
                            >
                              <span
                                className="pad-brand-swatch"
                                style={{
                                  background: `linear-gradient(160deg, ${brand.bgColor}, ${brand.bgTone2})`
                                }}
                              >
                                {brand.topGlueColor && (
                                  <span
                                    style={{
                                      position: 'absolute',
                                      top: 0,
                                      left: 0,
                                      right: 0,
                                      height: 2,
                                      background: brand.topGlueColor
                                    }}
                                  />
                                )}
                                <span
                                  style={{
                                    position: 'absolute',
                                    left: 0,
                                    right: 0,
                                    top: '45%',
                                    borderTop: `1px solid ${brand.ruleColor}`
                                  }}
                                />
                                <span
                                  style={{
                                    position: 'absolute',
                                    left: 0,
                                    right: 0,
                                    top: '75%',
                                    borderTop: `1px solid ${brand.ruleColor}`
                                  }}
                                />
                                {brand.hasRedMargin && (
                                  <span
                                    style={{
                                      position: 'absolute',
                                      top: 0,
                                      bottom: 0,
                                      left: 7,
                                      borderLeft: `1.5px solid ${brand.marginRuleColor}`
                                    }}
                                  />
                                )}
                                {brand.id === 'victory' && (
                                  <span
                                    style={{
                                      position: 'absolute',
                                      right: 3,
                                      top: 2,
                                      width: 11,
                                      height: 5,
                                      border: '0.8px solid #3E7571'
                                    }}
                                  />
                                )}
                              </span>
                              <span className="pad-brand-name">{brand.name}</span>
                              <span className="pad-brand-sub">{brand.sub}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Upload or Photograph Your Real Paper */}
                  <div className="section-label" style={{ marginBottom: 6 }}>
                    <span>Your Real Paper Photo</span>
                  </div>
                  {customPaperUrl ? (
                    <div className="paper-photo-preview-bar">
                      <span className="saved-item-title" style={{ fontSize: '0.76rem' }}>
                        {customPaperName || 'Custom Paper Photo'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => {
                          setCustomPaperUrl(null);
                          setCustomPaperName('');
                        }}
                      >
                        <X size={13} /> Remove
                      </button>
                    </div>
                  ) : (
                    <div className="field-grid" style={{ marginBottom: 12 }}>
                      <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                        <Upload size={13} /> Upload Paper
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={(e) => handleUploadCustomPaper(e.target.files?.[0])}
                        />
                      </label>
                      <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                        <Camera size={13} /> Take Photo
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          style={{ display: 'none' }}
                          onChange={(e) => handleUploadCustomPaper(e.target.files?.[0])}
                        />
                      </label>
                    </div>
                  )}

                  {!customPaperUrl && (
                    <div className="slider-row" style={{ marginBottom: 12 }}>
                      <div className="slider-head">
                        <span>Paper Smudge &amp; Grain</span>
                        <span className="mono-val">{paperSmudge}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={paperSmudge}
                        onChange={(e) => setPaperSmudge(Number(e.target.value))}
                      />
                    </div>
                  )}

                  {/* Margins */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span className="section-label" style={{ margin: 0 }}>Margins (mm)</span>
                    <button type="button" className="btn btn-ghost btn-xs" onClick={handleResetMargins}>
                      <RotateCcw size={12} /> Reset
                    </button>
                  </div>

                  {(validation.errors.marginsHorizontal || validation.errors.marginsVertical) && (
                    <div className="field-error" style={{ marginBottom: 8 }}>
                      {validation.errors.marginsHorizontal || validation.errors.marginsVertical}
                    </div>
                  )}

                  <div className="field-grid" style={{ marginBottom: 10 }}>
                    <div className="field">
                      <label htmlFor="margin-top">Top</label>
                      <input
                        id="margin-top"
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        className={`input ${validation.errors.marginTopMm ? 'input-error' : ''}`}
                        value={marginTopMm}
                        onChange={(e) => onChangeNote({ ...note, marginTopMm: Number(e.target.value) })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="margin-bottom">Bottom</label>
                      <input
                        id="margin-bottom"
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        className={`input ${validation.errors.marginBottomMm ? 'input-error' : ''}`}
                        value={marginBottomMm}
                        onChange={(e) => onChangeNote({ ...note, marginBottomMm: Number(e.target.value) })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="margin-left">Left</label>
                      <input
                        id="margin-left"
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        className={`input ${validation.errors.marginLeftMm ? 'input-error' : ''}`}
                        value={marginLeftMm}
                        onChange={(e) => onChangeNote({ ...note, marginLeftMm: Number(e.target.value) })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="margin-right">Right</label>
                      <input
                        id="margin-right"
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        className={`input ${validation.errors.marginRightMm ? 'input-error' : ''}`}
                        value={marginRightMm}
                        onChange={(e) => onChangeNote({ ...note, marginRightMm: Number(e.target.value) })}
                      />
                    </div>
                  </div>

                  <div className="slider-row" style={{ marginBottom: 10 }}>
                    <div className="slider-head">
                      <span>Ruled Line Spacing</span>
                      <span className="mono-val">{lineSpacingMm} mm</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={14}
                      step={0.1}
                      value={lineSpacingMm}
                      onChange={(e) => onChangeNote({ ...note, lineSpacingMm: Number(e.target.value) })}
                    />
                  </div>

                  {/* Merged Printer Alignment Calibration Section */}
                  <button
                    type="button"
                    className="disclosure-btn"
                    onClick={() => setShowCalibrationDrawer((v) => !v)}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Crosshair size={13} /> Printer Alignment Calibration
                    </span>
                    {showCalibrationDrawer ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  {showCalibrationDrawer && (
                    <div className="disclosure-body">
                      {!calValidation.valid && (
                        <div className="field-error" style={{ marginBottom: 8 }}>
                          {calValidation.firstError}
                        </div>
                      )}

                      <div className="field" style={{ marginBottom: 8 }}>
                        <label htmlFor="cal-name">Profile Name</label>
                        <input
                          id="cal-name"
                          className="input"
                          value={effectiveCalibration.name || ''}
                          maxLength={80}
                          placeholder="e.g. Epson L3210 Yellow Pad"
                          onChange={(e) => updateCal('name', e.target.value)}
                        />
                      </div>

                      {calibrations.length > 0 && (
                        <div className="field" style={{ marginBottom: 8 }}>
                          <label htmlFor="note-cal">Saved Printer Profiles</label>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <select
                              id="note-cal"
                              className="select"
                              value={activeCalibration?.id || ''}
                              onChange={(e) => onSelectCalibration(e.target.value)}
                            >
                              <option value="">Default Geometry</option>
                              {calibrations.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.offsetXMm >= 0 ? '+' : ''}
                                  {c.offsetXMm}, {c.offsetYMm >= 0 ? '+' : ''}
                                  {c.offsetYMm}mm)
                                </option>
                              ))}
                            </select>
                            {activeCalibration?.id && (
                              <button
                                type="button"
                                className="apple-icon-btn"
                                title="Delete profile"
                                onClick={() => onDeleteCalibration(activeCalibration.id)}
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="cal-mini-nudge">
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => stepCal('offsetYMm', 1, -25, 25)}
                        >
                          <ArrowDown size={12} /> Too High
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => stepCal('offsetYMm', -1, -25, 25)}
                        >
                          <ArrowUp size={12} /> Too Low
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => stepCal('offsetXMm', 1, -25, 25)}
                        >
                          <ArrowRight size={12} /> Shift Right
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => stepCal('offsetXMm', -1, -25, 25)}
                        >
                          <ArrowLeft size={12} /> Shift Left
                        </button>
                      </div>

                      <div className="slider-row">
                        <div className="slider-head">
                          <span>Feed Offset X</span>
                          <span className="mono-val">{effectiveCalibration.offsetXMm} mm</span>
                        </div>
                        <input
                          type="range"
                          min={-20}
                          max={20}
                          step={0.5}
                          value={effectiveCalibration.offsetXMm}
                          onChange={(e) => updateCal('offsetXMm', Number(e.target.value))}
                        />
                      </div>

                      <div className="slider-row">
                        <div className="slider-head">
                          <span>Feed Offset Y</span>
                          <span className="mono-val">{effectiveCalibration.offsetYMm} mm</span>
                        </div>
                        <input
                          type="range"
                          min={-20}
                          max={20}
                          step={0.5}
                          value={effectiveCalibration.offsetYMm}
                          onChange={(e) => updateCal('offsetYMm', Number(e.target.value))}
                        />
                      </div>

                      <div className="slider-row">
                        <div className="slider-head">
                          <span>Baseline Sit</span>
                          <span className="mono-val">{effectiveCalibration.baselineShiftMm} mm</span>
                        </div>
                        <input
                          type="range"
                          min={-3}
                          max={3}
                          step={0.1}
                          value={effectiveCalibration.baselineShiftMm}
                          onChange={(e) => updateCal('baselineShiftMm', Number(e.target.value))}
                        />
                      </div>

                      <div className="slider-row">
                        <div className="slider-head">
                          <span>Vertical Scale Y</span>
                          <span className="mono-val">{effectiveCalibration.scaleY}%</span>
                        </div>
                        <input
                          type="range"
                          min={95}
                          max={105}
                          step={0.1}
                          value={effectiveCalibration.scaleY}
                          onChange={(e) => updateCal('scaleY', Number(e.target.value))}
                        />
                      </div>

                      <div className="slider-row" style={{ marginBottom: 10 }}>
                        <div className="slider-head">
                          <span>Tray Feed Skew</span>
                          <span className="mono-val">{effectiveCalibration.rotationDeg}°</span>
                        </div>
                        <input
                          type="range"
                          min={-2.5}
                          max={2.5}
                          step={0.05}
                          value={effectiveCalibration.rotationDeg}
                          onChange={(e) => updateCal('rotationDeg', Number(e.target.value))}
                        />
                      </div>

                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          id="btn-print-calibration"
                          type="button"
                          className="btn btn-xs btn-primary"
                          style={{ flex: 1 }}
                          disabled={!calValidation.valid}
                          onClick={() => printCalibrationSheet({ calibration: effectiveCalibration, paperPreset })}
                        >
                          <Printer size={12} /> Test Sheet
                        </button>
                        <button
                          id="btn-save-calibration"
                          type="button"
                          className="btn btn-xs"
                          disabled={savingCalibration || !calValidation.valid}
                          onClick={() => onSaveCalibration(effectiveCalibration)}
                        >
                          <Save size={12} /> {savingCalibration ? '…' : 'Save'}
                        </button>
                        <button
                          type="button"
                          className="apple-icon-btn"
                          title="Reset calibration offsets"
                          onClick={() => onChangeCalibration(createDefaultCalibration(paperPreset.id))}
                        >
                          <RotateCcw size={12} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: MERGED LECTURE & HANDOUT PARSING SCANNER */}
              {inspectorTab === 'scan' && (
                <div className="inspector-pane">
                  <div className="section-label">
                    <span>Scan Slides / Handouts</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => {
                        setScanTitle('Cellular Respiration');
                        setScanRaw(SAMPLE_SCAN_TEXT);
                        setScanParsed(formatParsedNote(SAMPLE_SCAN_TEXT, scanMode, 'Cellular Respiration'));
                      }}
                    >
                      <Sparkles size={12} /> Sample
                    </button>
                  </div>

                  <label className="upload-dropzone" style={{ display: 'block', padding: '14px 12px', marginBottom: 10 }}>
                    <Upload size={18} color="var(--label-primary)" />
                    <div style={{ fontWeight: 600, fontSize: '0.82rem', marginTop: 4 }}>
                      {ocrState.running ? ocrState.status : 'Upload Photo, PDF, or Word (.docx)'}
                    </div>
                    <div className="helper-note">Reads handwritten notes, scanned PDFs, Word &amp; .TXT</div>
                    <input
                      type="file"
                      accept="image/*,.pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        handleScanFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {ocrState.running && (
                    <div style={{ marginBottom: 10 }}>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${ocrState.progress}%` }} />
                      </div>
                    </div>
                  )}

                  <div className="preset-pill-grid" style={{ marginBottom: 10 }}>
                    {SCAN_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`preset-pill ${scanMode === m.id ? 'active' : ''}`}
                        onClick={() => {
                          setScanMode(m.id);
                          if (scanRaw.trim()) {
                            setScanParsed(formatParsedNote(scanRaw, m.id, scanTitle));
                          }
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="field" style={{ marginBottom: 8 }}>
                    <label htmlFor="scan-raw">Source / Parsed Text</label>
                    <textarea
                      id="scan-raw"
                      className="textarea"
                      rows={6}
                      value={scanParsed || scanRaw}
                      maxLength={LIMITS.SCAN_TEXT_MAX}
                      placeholder="Upload a slide photo above or paste lecture text here…"
                      onChange={(e) => {
                        const val = sanitizePaperText(e.target.value, LIMITS.SCAN_TEXT_MAX);
                        setScanRaw(val);
                        setScanParsed(formatParsedNote(val, scanMode, scanTitle));
                      }}
                    />
                  </div>

                  <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                    <button
                      type="button"
                      className="btn btn-xs btn-primary"
                      style={{ flex: 1 }}
                      disabled={!scanParsed.trim()}
                      onClick={() => handleInsertScanOntoPaper(false)}
                    >
                      Put on Paper
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={!scanParsed.trim()}
                      onClick={() => handleInsertScanOntoPaper(true)}
                    >
                      + Append
                    </button>
                    <button
                      type="button"
                      className="apple-icon-btn"
                      disabled={savingScan || !scanValidation.valid}
                      title="Save scan to history"
                      onClick={() =>
                        onSaveScan({
                          title: scanTitle.trim() || 'Scanned Note',
                          mode: scanMode,
                          rawText: scanRaw || scanParsed,
                          parsedText: scanParsed,
                          wordCount: scanWordCount
                        })
                      }
                    >
                      <Save size={13} />
                    </button>
                  </div>

                  {savedScans.length > 0 && (
                    <div>
                      <div className="section-label">
                        <span>Saved Scans ({savedScans.length})</span>
                      </div>
                      <div className="saved-list">
                        {savedScans.map((s) => (
                          <div
                            key={s.id}
                            className="saved-item"
                            onClick={() => {
                              setScanTitle(s.title);
                              setScanMode(s.mode);
                              setScanRaw(s.rawText);
                              setScanParsed(s.parsedText);
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div className="saved-item-title">{s.title}</div>
                              <div className="saved-item-meta">
                                {s.mode} • {s.wordCount}w
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteScan(s.id);
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>
          </aside>
        )}

        {/* Right Always-Visible Realistic Editable Paper Desk */}
        <div className="preview-desk studio-paper-desk">
          {/* Sleek Apple Icon Action Bar */}
          <div className="preview-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <div className="segmented" role="group" aria-label="Print mode">
                <button
                  type="button"
                  className={printMode === 'ink_only' ? 'active' : ''}
                  onClick={() => setPrintMode('ink_only')}
                >
                  Ink Only
                </button>
                <button
                  type="button"
                  className={printMode === 'full_paper' ? 'active' : ''}
                  onClick={() => setPrintMode('full_paper')}
                >
                  Full Paper
                </button>
              </div>

              <button
                type="button"
                className={`apple-icon-btn ${showGuides ? 'active' : ''}`}
                onClick={() => setShowGuides((s) => !s)}
                title={showGuides ? 'Hide margin guides' : 'Show margin guides'}
                aria-label="Toggle guides"
              >
                <Eye size={15} />
              </button>

              {!isMobileViewport && (
                <button
                  type="button"
                  className={`apple-icon-btn ${focusMode ? 'active' : ''}`}
                  onClick={() => setFocusMode((f) => !f)}
                  title={focusMode ? 'Show sidebar' : 'Focus mode'}
                  aria-label="Toggle focus mode"
                >
                  {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
              )}

              <button
                type="button"
                className={`apple-icon-btn ${inspectorTab === 'paper' && showCalibrationDrawer && showInspectorAside ? 'active' : ''}`}
                onClick={() => {
                  setFocusMode(false);
                  setInspectorTab('paper');
                  setMobilePanelOpen(true);
                  setShowCalibrationDrawer(true);
                }}
                title="Printer alignment calibration"
                aria-label="Printer calibration"
              >
                <Crosshair size={15} />
              </button>

              <div className="canvas-dock-divider" />

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <button
                  type="button"
                  className="apple-icon-btn"
                  disabled={safePageIdx === 0}
                  onClick={() => setActivePageIdx((p) => Math.max(0, p - 1))}
                  title="Previous page"
                  aria-label="Previous page"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="mono-val" style={{ padding: '0 3px' }}>
                  {safePageIdx + 1}/{pages.length}
                </span>
                <button
                  type="button"
                  className="apple-icon-btn"
                  disabled={safePageIdx >= pages.length - 1}
                  onClick={() => setActivePageIdx((p) => Math.min(pages.length - 1, p + 1))}
                  title="Next page"
                  aria-label="Next page"
                >
                  <ChevronRight size={15} />
                </button>
              </div>

              <input
                type="range"
                min={0.75}
                max={1.45}
                step={0.05}
                value={zoom}
                aria-label="Zoom preview"
                style={{ width: 58 }}
                onChange={(e) => setZoom(Number(e.target.value))}
              />
              {zoom !== 1 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setZoom(1)}
                  title="Fit full paper width"
                >
                  Fit
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                id="btn-export-png"
                type="button"
                className="apple-icon-btn"
                onClick={handleExportPng}
                title="Export current page as PNG"
                aria-label="Export PNG"
              >
                <Download size={15} />
              </button>

              <button
                id="btn-save-note"
                type="button"
                className="btn btn-sm"
                onClick={handleSaveClick}
                disabled={savingNote || !validation.valid}
                title="Save note (Ctrl+S)"
              >
                <Save size={14} /> {savingNote ? 'Saving…' : 'Save'}
              </button>

              <button
                id="btn-print-note"
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handlePrint}
              >
                <Printer size={14} /> Print
              </button>
            </div>
          </div>

          {/* Floating Canva + Excalidraw Canvas Dock */}
          <div className="canvas-dock" role="toolbar" aria-label="Paper editing tools">
            <div className="canvas-dock-group">
              {CANVAS_TOOLS.map((t) => {
                const Icon = t.icon;
                const active = activeTool === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`canvas-tool-btn ${active ? 'active' : ''}`}
                    title={`${t.label} (${t.shortcut})`}
                    aria-label={t.label}
                    onClick={() => {
                      setActiveTool(t.id);
                      if (t.id !== 'text') setDirectEditPaper(false);
                    }}
                  >
                    <Icon size={14} />
                    <span className="tool-label-text">{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="canvas-dock-group">
              {activeTool !== 'text' && activeTool !== 'eraser' && activeTool !== 'callout' && (
                <div className="segmented" style={{ padding: 2 }}>
                  {STROKE_WIDTHS.map((sw) => (
                    <button
                      key={sw.label}
                      type="button"
                      className={strokeWidthMm === sw.mm ? 'active' : ''}
                      style={{ padding: '2px 7px', fontSize: '0.71rem' }}
                      onClick={() => setStrokeWidthMm(sw.mm)}
                    >
                      {sw.label}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                className="apple-icon-btn"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 size={14} />
              </button>
              <button
                type="button"
                className="apple-icon-btn"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo"
              >
                <Redo2 size={14} />
              </button>
              {pageDrawingCount > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() =>
                    updateCanvasElements(
                      canvasElements.filter(
                        (el) => el.type === 'style_meta' || (el.page ?? 0) !== safePageIdx
                      )
                    )
                  }
                >
                  Clear ({pageDrawingCount})
                </button>
              )}
            </div>
          </div>

          {/* Realistic Tactile Yellow Pad / Custom Uploaded Paper Canvas */}
          <div ref={stageRef} className="preview-stage studio-paper-stage">
            <div
              className="paper-sheet-frame"
              style={{
                width: `${sheetW}px`,
                height: `${sheetH}px`,
                background: customPaperUrl
                  ? '#FFFFFF'
                  : `linear-gradient(168deg, ${paperPreset.bgColor} 0%, ${paperPreset.bgTone2 || paperPreset.bgColor} 58%, ${paperPreset.bgColor} 100%)`
              }}
              onClick={() => {
                if (activeTool === 'text' && !directEditPaper) {
                  setDirectEditPaper(true);
                }
              }}
            >
              {/* Custom Uploaded / Photographed Real Paper Layer */}
              {customPaperUrl ? (
                <img
                  src={customPaperUrl}
                  alt="Custom uploaded paper"
                  className="paper-custom-photo"
                />
              ) : (
                <>
                  {/* Thin gummed pad top strip (Valiant) */}
                  {paperPreset.topGlueColor && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        height: `${Math.max(2, 1.2 * pxPerMm)}px`,
                        background: paperPreset.topGlueColor,
                        opacity: 0.88,
                        pointerEvents: 'none',
                        zIndex: 2
                      }}
                    />
                  )}

                  {/* Realistic Organic Smudge & Paper Fiber Grain */}
                  {smudgeOpacity > 0.01 && (
                    <>
                      <div
                        className="paper-smudge-overlay"
                        style={{ opacity: smudgeOpacity }}
                      />
                      <div
                        className="paper-grain-overlay"
                        style={{ opacity: grainOpacity }}
                      />
                    </>
                  )}

                  {/* Authentic Colored Ruling & Optional Red Margin Lines */}
                  {paperPreset.ruled && (
                    <>
                      {Array.from({ length: linesPerPage + 1 }, (_, i) => {
                        const yPx =
                          (effectiveCalibration.marginTopMm +
                            i * effectiveCalibration.lineSpacingMm) *
                          pxPerMm;
                        const isEdgeDot =
                          paperPreset.dottedEdgeRules && (i === 0 || i === linesPerPage);
                        return (
                          <React.Fragment key={i}>
                            <div
                              style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                top: `${yPx}px`,
                                borderTop: `${Math.max(1, 0.25 * pxPerMm)}px solid ${paperPreset.ruleColor}`,
                                opacity: printMode === 'ink_only' ? 0.72 : 0.96
                              }}
                            />
                            {isEdgeDot && (
                              <div
                                style={{
                                  position: 'absolute',
                                  left: `${6 * pxPerMm}px`,
                                  right: `${6 * pxPerMm}px`,
                                  top: `${yPx + (i === 0 ? 0.55 : -0.75) * pxPerMm}px`,
                                  borderTop: `${Math.max(1, 0.34 * pxPerMm)}px dotted ${paperPreset.ruleColor}`,
                                  opacity: 0.72,
                                  pointerEvents: 'none'
                                }}
                              />
                            )}
                          </React.Fragment>
                        );
                      })}
                      {paperPreset.hasRedMargin !== false && (
                        <>
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              bottom: 0,
                              left: `${effectiveCalibration.marginLeftMm * pxPerMm}px`,
                              borderLeft: `${Math.max(1, 0.35 * pxPerMm)}px solid ${paperPreset.marginRuleColor}`
                            }}
                          />
                          {paperPreset.doubleMargin && (
                            <div
                              style={{
                                position: 'absolute',
                                top: 0,
                                bottom: 0,
                                left: `${(effectiveCalibration.marginLeftMm + 1.4) * pxPerMm}px`,
                                borderLeft: `${Math.max(1, 0.24 * pxPerMm)}px solid ${paperPreset.marginRuleColor}`
                              }}
                            />
                          )}
                        </>
                      )}
                    </>
                  )}

                  {/* Authentic Victory Brand Pad Elements (Upper-Right NO./DATE Box + Faint Back Ghost + Bottom-Center VICTORY Mark) */}
                  {paperPreset.padBrand === 'victory' && (
                    <>
                      {/* Subtle mirrored bleed-through ghost box on top-left just like real Victory paper */}
                      <div
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: `${Math.max(7, effectiveCalibration.marginRightMm - 2) * pxPerMm}px`,
                          top: `${Math.max(5.5, effectiveCalibration.marginTopMm - 19.5) * pxPerMm}px`,
                          width: `${54 * pxPerMm}px`,
                          height: `${13.2 * pxPerMm}px`,
                          border: `${Math.max(1, 0.32 * pxPerMm)}px solid ${paperPreset.ruleColor}`,
                          opacity: 0.085,
                          transform: 'scaleX(-1)',
                          pointerEvents: 'none',
                          fontFamily: 'Arial, sans-serif',
                          fontSize: `${2.8 * pxPerMm}px`,
                          color: paperPreset.ruleColor
                        }}
                      >
                        <div
                          style={{
                            height: '50%',
                            borderBottom: `${Math.max(1, 0.28 * pxPerMm)}px solid ${paperPreset.ruleColor}`,
                            display: 'flex',
                            alignItems: 'center',
                            padding: `0 ${2 * pxPerMm}px`
                          }}
                        >
                          NO.:
                        </div>
                        <div
                          style={{
                            height: '50%',
                            display: 'flex',
                            alignItems: 'center',
                            padding: `0 ${2 * pxPerMm}px`
                          }}
                        >
                          DATE:
                        </div>
                      </div>

                      {/* Upper-Right Interactive NO.: / DATE: Box */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          position: 'absolute',
                          right: `${Math.max(7, effectiveCalibration.marginRightMm - 2) * pxPerMm}px`,
                          top: `${Math.max(5.5, effectiveCalibration.marginTopMm - 19.5) * pxPerMm}px`,
                          width: `${54 * pxPerMm}px`,
                          height: `${13.2 * pxPerMm}px`,
                          border: `${Math.max(1, 0.34 * pxPerMm)}px solid #447A76`,
                          zIndex: 4,
                          display: 'flex',
                          flexDirection: 'column',
                          background: 'transparent'
                        }}
                      >
                        <div
                          style={{
                            flex: 1,
                            borderBottom: `${Math.max(1, 0.28 * pxPerMm)}px solid #447A76`,
                            display: 'flex',
                            alignItems: 'center',
                            gap: `${1.5 * pxPerMm}px`,
                            padding: `0 ${1.8 * pxPerMm}px`
                          }}
                        >
                          <span
                            style={{
                              fontFamily: "'Helvetica Neue', Arial, sans-serif",
                              fontSize: `${2.8 * pxPerMm}px`,
                              letterSpacing: '0.03em',
                              color: '#3E7571',
                              flexShrink: 0,
                              userSelect: 'none'
                            }}
                          >
                            NO.:
                          </span>
                          <input
                            className="paper-inline-meta"
                            value={padNo}
                            aria-label="Victory pad number"
                            placeholder=""
                            style={{
                              width: '100%',
                              fontFamily: activeFontFamily,
                              fontSize: `${fontSizePx * 0.76}px`,
                              color: note.inkColor || '#111111',
                              lineHeight: 1
                            }}
                            onChange={(e) =>
                              updateTextStyle({ padNo: sanitizePaperText(e.target.value, 24) })
                            }
                          />
                        </div>
                        <div
                          style={{
                            flex: 1,
                            display: 'flex',
                            alignItems: 'center',
                            gap: `${1.5 * pxPerMm}px`,
                            padding: `0 ${1.8 * pxPerMm}px`
                          }}
                        >
                          <span
                            style={{
                              fontFamily: "'Helvetica Neue', Arial, sans-serif",
                              fontSize: `${2.8 * pxPerMm}px`,
                              letterSpacing: '0.03em',
                              color: '#3E7571',
                              flexShrink: 0,
                              userSelect: 'none'
                            }}
                          >
                            DATE:
                          </span>
                          <input
                            className="paper-inline-meta"
                            value={note.noteDate || ''}
                            aria-label="Victory pad date"
                            placeholder=""
                            style={{
                              width: '100%',
                              fontFamily: activeFontFamily,
                              fontSize: `${fontSizePx * 0.76}px`,
                              color: note.inkColor || '#111111',
                              lineHeight: 1
                            }}
                            onChange={(e) =>
                              onChangeNote({
                                ...note,
                                noteDate: sanitizePaperText(e.target.value, LIMITS.NOTE_DATE_MAX)
                              })
                            }
                          />
                        </div>
                      </div>

                      {/* Bottom-Center Authentic VICTORY Emblem & Wordmark */}
                      <div
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: `${Math.max(4.5, effectiveCalibration.marginBottomMm * 0.3) * pxPerMm}px`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: `${1.5 * pxPerMm}px`,
                          color: '#3B8492',
                          pointerEvents: 'none',
                          userSelect: 'none'
                        }}
                      >
                        <svg
                          width={5.2 * pxPerMm}
                          height={5.2 * pxPerMm}
                          viewBox="0 0 28 28"
                          fill="none"
                        >
                          <path
                            d="M5 6 C8 12 10 18 13.5 24 C17 17 20 11 23 5 C19.5 8 16.5 12 14 17 C11.5 12 9 8.5 5 6 Z"
                            fill="#3B8492"
                          />
                          <path
                            d="M9.5 4.5 C12 9 13 13 14.2 17 C16 12 18.2 7.5 20.5 4.2"
                            stroke="#3B8492"
                            strokeWidth="1.4"
                            strokeLinecap="round"
                          />
                        </svg>
                        <span
                          style={{
                            fontFamily: "Georgia, 'Times New Roman', serif",
                            fontSize: `${4.1 * pxPerMm}px`,
                            fontWeight: 700,
                            letterSpacing: '0.06em',
                            lineHeight: 1
                          }}
                        >
                          VICTORY
                        </span>
                      </div>
                    </>
                  )}

                  {/* Authentic Valiant Brand Pad Elements (Upper-Right Date Line + Bottom-Right VALIANT Mark) */}
                  {paperPreset.padBrand === 'valiant' && (
                    <>
                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          position: 'absolute',
                          right: `${Math.max(12, effectiveCalibration.marginRightMm) * pxPerMm}px`,
                          top: `${Math.max(7.2, effectiveCalibration.marginTopMm - 11.8) * pxPerMm}px`,
                          display: 'flex',
                          alignItems: 'baseline',
                          gap: `${1.5 * pxPerMm}px`,
                          zIndex: 4
                        }}
                      >
                        <span
                          style={{
                            fontFamily: "'Helvetica Neue', Arial, sans-serif",
                            fontSize: `${3.0 * pxPerMm}px`,
                            color: '#4C7838',
                            userSelect: 'none'
                          }}
                        >
                          Date :
                        </span>
                        <input
                          className="paper-inline-meta"
                          value={note.noteDate || ''}
                          aria-label="Valiant pad date"
                          style={{
                            width: `${44 * pxPerMm}px`,
                            borderBottom: `${Math.max(1, 0.28 * pxPerMm)}px solid #5B833E`,
                            textAlign: 'center',
                            fontFamily: activeFontFamily,
                            fontSize: `${fontSizePx * 0.78}px`,
                            color: note.inkColor || '#111111',
                            lineHeight: 1.05
                          }}
                          onChange={(e) =>
                            onChangeNote({
                              ...note,
                              noteDate: sanitizePaperText(e.target.value, LIMITS.NOTE_DATE_MAX)
                            })
                          }
                        />
                      </div>

                      {/* Bottom-Right Authentic VALIANT Mark */}
                      <div
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          right: `${Math.max(12, effectiveCalibration.marginRightMm) * pxPerMm}px`,
                          bottom: `${Math.max(4, effectiveCalibration.marginBottomMm * 0.28) * pxPerMm}px`,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'flex-end',
                          pointerEvents: 'none',
                          userSelect: 'none'
                        }}
                      >
                        <span
                          style={{
                            fontFamily: "'Arial Black', 'Helvetica Neue', sans-serif",
                            fontSize: `${4.0 * pxPerMm}px`,
                            fontWeight: 800,
                            letterSpacing: '0.04em',
                            lineHeight: 1,
                            color: '#2D7A3C'
                          }}
                        >
                          VALIANT
                        </span>
                        <span
                          style={{
                            display: 'block',
                            width: '100%',
                            height: `${Math.max(2, 1.1 * pxPerMm)}px`,
                            marginTop: `${0.45 * pxPerMm}px`,
                            background: 'linear-gradient(90deg, #3C8B42 0%, #5CA84A 100%)',
                            borderRadius: 1
                          }}
                        />
                      </div>
                    </>
                  )}
                </>
              )}

              {showGuides && (
                <>
                  <div
                    style={{
                      position: 'absolute',
                      top: `${effectiveCalibration.marginTopMm * pxPerMm}px`,
                      left: `${effectiveCalibration.marginLeftMm * pxPerMm}px`,
                      right: `${effectiveCalibration.marginRightMm * pxPerMm}px`,
                      bottom: `${effectiveCalibration.marginBottomMm * pxPerMm}px`,
                      border: '1.5px dashed rgba(17, 17, 17, 0.55)',
                      pointerEvents: 'none',
                      zIndex: 6
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: 6,
                      right: 10,
                      fontFamily: 'var(--font-mono)',
                      fontSize: '10px',
                      color: '#111111',
                      background: 'rgba(255,255,255,0.92)',
                      border: '0.5px solid rgba(0,0,0,0.14)',
                      padding: '2px 7px',
                      borderRadius: 6,
                      zIndex: 7
                    }}
                  >
                    {printMode === 'ink_only' ? 'INK-ONLY PRINT (PAPER HIDDEN)' : 'FULL PAPER PRINT'}
                  </div>
                </>
              )}

              <div
                className="paper-sheet-ink"
                style={{
                  transform: `translate(${effectiveCalibration.offsetXMm * pxPerMm}px, ${effectiveCalibration.offsetYMm * pxPerMm}px) scale(${effectiveCalibration.scaleX / 100}, ${effectiveCalibration.scaleY / 100}) rotate(${effectiveCalibration.rotationDeg}deg)`,
                  color: note.inkColor || '#111111',
                  fontFamily: activeFontFamily,
                  fontSize: `${fontSizePx}px`,
                  wordSpacing: `${wordGapEm}em`,
                  pointerEvents: activeTool === 'text' ? 'auto' : 'none'
                }}
              >
                {note.showHeader && safePageIdx === 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${(paperPreset.hasRedMargin !== false ? effectiveCalibration.marginLeftMm + 2 : Math.max(10, effectiveCalibration.marginLeftMm * 0.5)) * pxPerMm}px`,
                      right: `${(paperPreset.padBrand === 'victory' || paperPreset.padBrand === 'valiant' ? 72 : effectiveCalibration.marginRightMm) * pxPerMm}px`,
                      top: `${Math.max(4, effectiveCalibration.marginTopMm - 15) * pxPerMm}px`,
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: `${fontSizePx * 0.82}px`,
                      lineHeight: 1.15
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div>
                      <div>
                        <input
                          className="paper-inline-meta"
                          value={note.studentName || ''}
                          placeholder="Name…"
                          style={{ fontFamily: activeFontFamily, color: note.inkColor || '#111111' }}
                          onChange={(e) =>
                            onChangeNote({
                              ...note,
                              studentName: sanitizePaperText(e.target.value, LIMITS.NOTE_NAME_MAX)
                            })
                          }
                        />
                      </div>
                      <div>
                        <input
                          className="paper-inline-meta"
                          value={note.section || ''}
                          placeholder="Section…"
                          style={{ fontFamily: activeFontFamily, color: note.inkColor || '#111111' }}
                          onChange={(e) =>
                            onChangeNote({
                              ...note,
                              section: sanitizePaperText(e.target.value, LIMITS.NOTE_SECTION_MAX)
                            })
                          }
                        />
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      {paperPreset.padBrand !== 'victory' && paperPreset.padBrand !== 'valiant' && (
                        <div>
                          <input
                            className="paper-inline-meta"
                            style={{ textAlign: 'right', fontFamily: activeFontFamily, color: note.inkColor || '#111111' }}
                            value={note.noteDate || ''}
                            placeholder="Date…"
                            onChange={(e) =>
                              onChangeNote({
                                ...note,
                                noteDate: sanitizePaperText(e.target.value, LIMITS.NOTE_DATE_MAX)
                              })
                            }
                          />
                        </div>
                      )}
                      <div>
                        <input
                          className="paper-inline-meta"
                          style={{ textAlign: 'right', fontFamily: activeFontFamily, color: note.inkColor || '#111111' }}
                          value={note.subject || ''}
                          placeholder="Subject…"
                          onChange={(e) =>
                            onChangeNote({
                              ...note,
                              subject: sanitizePaperText(e.target.value, LIMITS.NOTE_SUBJECT_MAX)
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}

                {activeTool === 'text' && directEditPaper ? (
                  <textarea
                    autoFocus
                    className="paper-direct-textarea"
                    value={draftContent}
                    maxLength={LIMITS.NOTE_CONTENT_MAX}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={() => {
                      flushDraftContent();
                      setDirectEditPaper(false);
                    }}
                    onChange={(e) => handleDraftContentChange(e.target.value)}
                    style={{
                      position: 'absolute',
                      left: `${(effectiveCalibration.marginLeftMm + 2.2) * pxPerMm}px`,
                      right: `${(effectiveCalibration.marginRightMm + 1.5) * pxPerMm}px`,
                      top: `${effectiveCalibration.marginTopMm * pxPerMm}px`,
                      bottom: `${effectiveCalibration.marginBottomMm * pxPerMm}px`,
                      fontFamily: activeFontFamily,
                      fontSize: `${fontSizePx}px`,
                      lineHeight: `${effectiveCalibration.lineSpacingMm * pxPerMm}px`,
                      color: note.inkColor || '#111111',
                      wordSpacing: `${wordGapEm}em`,
                      letterSpacing: `${charSpacing}em`,
                      textAlign
                    }}
                  />
                ) : (
                  currentLines.map((lineText, lIdx) => {
                    const globalLineIdx = safePageIdx * linesPerPage + lIdx;
                    const indentMm = computeLineIndentMm(globalLineIdx, deferredNoteMetrics);
                    const variantFamilies = activeFont?.isCustom
                      ? getCustomFontVariantFamilies(activeFont.cssFamily)
                      : [];
                    const baselineTopMm =
                      effectiveCalibration.marginTopMm +
                      (lIdx + 1) * effectiveCalibration.lineSpacingMm +
                      (effectiveCalibration.baselineShiftMm || 0) +
                      (activeFont?.baselineBiasMm || 0);
                    const topPx = baselineTopMm * pxPerMm - fontSizePx * 0.92;
                    return (
                      <div
                        key={lIdx}
                        style={{
                          position: 'absolute',
                          left: `${(effectiveCalibration.marginLeftMm + 2.2 + indentMm) * pxPerMm}px`,
                          right: `${effectiveCalibration.marginRightMm * pxPerMm}px`,
                          top: `${topPx}px`,
                          height: `${effectiveCalibration.lineSpacingMm * pxPerMm}px`,
                          lineHeight: `${fontSizePx * 1.05}px`,
                          textAlign,
                          whiteSpace: 'nowrap',
                          overflow: 'visible',
                          cursor: activeTool === 'text' ? 'text' : 'inherit'
                        }}
                      >
                        <OrganicText
                          text={lineText}
                          lineIndex={globalLineIdx}
                          note={deferredNoteMetrics}
                          pxPerMm={pxPerMm}
                          variantFamilies={variantFamilies}
                          inkColor={note.inkColor || '#111111'}
                        />
                      </div>
                    );
                  })
                )}
              </div>

              <PaperCanvasLayer
                pageIndex={safePageIdx}
                tool={activeTool}
                strokeWidthMm={strokeWidthMm}
                inkColor={note.inkColor || '#111111'}
                pxPerMm={pxPerMm}
                paperWidthMm={effectiveCalibration.paperWidthMm}
                paperHeightMm={effectiveCalibration.paperHeightMm}
                elements={canvasElements}
                onChangeElements={updateCanvasElements}
                activeFontFamily={activeFontFamily}
                variantFamilies={
                  activeFont?.isCustom ? getCustomFontVariantFamilies(activeFont.cssFamily) : []
                }
                noteStyle={deferredNoteMetrics}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
