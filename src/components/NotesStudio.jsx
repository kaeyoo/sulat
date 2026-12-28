import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  Save,
  Plus,
  Trash2,
  Eye,
  FileText,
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
  Ruler,
  BookOpen,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import {
  PAPER_PRESETS,
  PAPER_PRESET_LIST,
  INK_COLORS,
  HANDWRITING_PRESETS,
  SAMPLE_LECTURE_NOTE
} from '../lib/paperPresets.js';
import {
  paginateNoteLines,
  printNotesDocument,
  exportPageToPng
} from '../lib/printEngine.js';
import {
  validateNote,
  validateHandwritingNaturalness,
  sanitizePaperText,
  LIMITS
} from '../lib/validation.js';
import { PaperCanvasLayer } from './PaperCanvasLayer.jsx';
import { OrganicText } from './OrganicText.jsx';

const INSPECTOR_TABS = [
  { id: 'write', label: 'Write', icon: FileText },
  { id: 'style', label: 'Style', icon: Type },
  { id: 'margins', label: 'Margins', icon: Ruler },
  { id: 'saved', label: 'Notes', icon: BookOpen }
];

const CANVAS_TOOLS = [
  { id: 'text', label: 'Type', shortcut: 'T', icon: Type },
  { id: 'pen', label: 'Pen', shortcut: 'P', icon: PenTool },
  { id: 'highlighter', label: 'Highlight', shortcut: 'H', icon: Highlighter },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: MoveUpRight },
  { id: 'rect', label: 'Box', shortcut: 'R', icon: Square },
  { id: 'ellipse', label: 'Circle', shortcut: 'O', icon: Circle },
  { id: 'callout', label: 'Label', shortcut: 'N', icon: StickyNote },
  { id: 'eraser', label: 'Erase', shortcut: 'E', icon: Eraser }
];

const STROKE_WIDTHS = [
  { label: 'Fine', mm: 0.45 },
  { label: 'Med', mm: 0.75 },
  { label: 'Bold', mm: 1.25 }
];

export function NotesStudio({
  note,
  onChangeNote,
  savedNotes,
  onSelectNote,
  onNewNote,
  onSaveNote,
  onDeleteNote,
  savingNote,
  allFonts,
  calibrations,
  activeCalibration,
  onSelectCalibration,
  onOpenCalibrationTab,
  onOpenFontStudioTab,
  onNotify
}) {
  const [inspectorTab, setInspectorTab] = useState('write'); // 'write' | 'style' | 'margins' | 'saved'
  const [showAdvancedRhythm, setShowAdvancedRhythm] = useState(false);
  const [printMode, setPrintMode] = useState('ink_only'); // 'ink_only' | 'full_paper'
  const [showGuides, setShowGuides] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [zoom, setZoom] = useState(0.74);
  const [activePageIdx, setActivePageIdx] = useState(0);

  // Excalidraw-style canvas tools + Undo/Redo stack
  const [activeTool, setActiveTool] = useState('text');
  const [strokeWidthMm, setStrokeWidthMm] = useState(0.75);
  const [directEditPaper, setDirectEditPaper] = useState(false);
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);

  const paperPreset = PAPER_PRESETS[note.paperPreset] || PAPER_PRESETS.yellow_legal;
  const activeFont = allFonts.find((f) => f.id === note.fontId) || allFonts[0];
  const activeFontFamily = activeFont?.isCustom
    ? `'${activeFont.cssFamily}', 'Kalam', cursive`
    : activeFont?.cssFamily || "'Kalam', cursive";

  const letterSkew = Number.isFinite(Number(note.letterSkew)) ? Number(note.letterSkew) : -5;
  const sizeVariance = Number.isFinite(Number(note.sizeVariance)) ? Number(note.sizeVariance) : 36;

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

  const updateCanvasElements = (nextElements, recordUndo = true) => {
    if (recordUndo) {
      setUndoStack((prev) => [...prev.slice(-24), canvasElements]);
      setRedoStack([]);
    }
    onChangeNote({
      ...note,
      canvasElements: nextElements,
      canvasJson: JSON.stringify(nextElements)
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r.slice(-24), canvasElements]);
    setUndoStack((u) => u.slice(0, -1));
    updateCanvasElements(prev, false);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u.slice(-24), canvasElements]);
    setRedoStack((r) => r.slice(0, -1));
    updateCanvasElements(next, false);
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onSaveNote?.();
        return;
      }
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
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
  });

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

  const noteWithMetrics = useMemo(
    () => ({
      ...note,
      letterSkew,
      sizeVariance,
      marginTopMm,
      marginBottomMm,
      marginLeftMm,
      marginRightMm,
      lineSpacingMm,
      canvasJson: JSON.stringify(canvasElements)
    }),
    [
      note,
      letterSkew,
      sizeVariance,
      marginTopMm,
      marginBottomMm,
      marginLeftMm,
      marginRightMm,
      lineSpacingMm,
      canvasElements
    ]
  );

  const validation = useMemo(
    () => validateNote(noteWithMetrics, paperPreset.paperWidthMm, paperPreset.paperHeightMm),
    [noteWithMetrics, paperPreset]
  );

  const naturalness = useMemo(
    () => validateHandwritingNaturalness(noteWithMetrics),
    [noteWithMetrics]
  );

  const { pages, linesPerPage, totalLines } = useMemo(
    () => paginateNoteLines(noteWithMetrics, effectiveCalibration, activeFont),
    [noteWithMetrics, effectiveCalibration, activeFont]
  );

  const safePageIdx = Math.min(activePageIdx, Math.max(0, pages.length - 1));
  const currentLines = pages[safePageIdx] || [''];
  const pageDrawingCount = canvasElements.filter((el) => (el.page ?? 0) === safePageIdx).length;

  const pxPerMm = 3.6 * zoom;
  const sheetW = effectiveCalibration.paperWidthMm * pxPerMm;
  const sheetH = effectiveCalibration.paperHeightMm * pxPerMm;
  const fontSizePx =
    (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1) * pxPerMm;
  const wordGapEm = ((note.wordSpacing || 100) / 100) * 0.24;

  const handlePrint = () => {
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
      inkOnly: printMode === 'ink_only'
    });
  };

  const handleExportPng = () => {
    exportPageToPng({
      note: noteWithMetrics,
      calibration: effectiveCalibration,
      paperPreset,
      activeFont,
      lines: currentLines,
      pageIndex: safePageIdx,
      linesPerPage,
      canvasElements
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

  const handleFormatHelper = (kind) => {
    const content = note.content || '';
    if (kind === 'bullets') {
      const next = content
        .split('\n')
        .map((line) => (line.trim() && !/^[-•*\d]/.test(line.trim()) ? `- ${line.trim()}` : line))
        .join('\n');
      onChangeNote({ ...note, content: sanitizePaperText(next) });
    } else if (kind === 'numbered') {
      let n = 1;
      const next = content
        .split('\n')
        .map((line) => {
          if (!line.trim()) return line;
          const clean = line.trim().replace(/^[-•*\d.)]+\s*/, '');
          return `${n++}. ${clean}`;
        })
        .join('\n');
      onChangeNote({ ...note, content: sanitizePaperText(next) });
    } else if (kind === 'date') {
      const today = new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
      onChangeNote({ ...note, noteDate: today, showHeader: true });
    }
  };

  const renderHumanizedLine = (text, globalLineIndex) => (
    <OrganicText
      text={text}
      lineIndex={globalLineIndex}
      note={noteWithMetrics}
      pxPerMm={pxPerMm}
    />
  );

  return (
    <div className="studio-viewport-wrap">
      {!validation.valid && (
        <div className="validation-banner" role="alert">
          <AlertCircle size={15} />
          <span>{validation.firstError}</span>
        </div>
      )}

      <div className={`notes-studio-split ${focusMode ? 'focus-mode' : ''}`}>
        {/* Compact Sticky Apple Inspector Panel — NEVER scrolls paper off screen! */}
        {!focusMode && (
          <aside className="studio-inspector folio-card" aria-label="Note inspector">
            {/* Compact Apple SF-Symbol Icon Tab Bar */}
            <div className="inspector-tabbar" role="tablist" aria-label="Inspector sections">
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

            <div className="inspector-scroll-body">
              {/* TAB 1: WRITE */}
              {inspectorTab === 'write' && (
                <div className="inspector-pane">
                  <div className="field" style={{ marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label htmlFor="note-title">Title *</label>
                      <span className="mono-val">
                        {totalLines}L • {pages.length}P
                      </span>
                    </div>
                    <input
                      id="note-title"
                      className={`input ${validation.errors.title ? 'input-error' : ''}`}
                      value={note.title}
                      maxLength={LIMITS.NOTE_TITLE_MAX}
                      placeholder="Lecture title…"
                      onChange={(e) => onChangeNote({ ...note, title: e.target.value })}
                    />
                    {validation.errors.title && (
                      <span className="field-error">{validation.errors.title}</span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 500, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(note.showHeader)}
                        onChange={(e) => onChangeNote({ ...note, showHeader: e.target.checked })}
                      />
                      Pad Header (Name / Date)
                    </label>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => handleFormatHelper('date')}
                    >
                      Today
                    </button>
                  </div>

                  {note.showHeader && (
                    <div className="field-grid" style={{ marginBottom: 10 }}>
                      <input
                        id="note-student"
                        className="input"
                        placeholder="Name"
                        value={note.studentName || ''}
                        maxLength={LIMITS.NOTE_NAME_MAX}
                        onChange={(e) => onChangeNote({ ...note, studentName: e.target.value })}
                      />
                      <input
                        id="note-section"
                        className="input"
                        placeholder="Section"
                        value={note.section || ''}
                        maxLength={LIMITS.NOTE_SECTION_MAX}
                        onChange={(e) => onChangeNote({ ...note, section: e.target.value })}
                      />
                      <input
                        id="note-subject"
                        className="input"
                        placeholder="Subject"
                        value={note.subject || ''}
                        maxLength={LIMITS.NOTE_SUBJECT_MAX}
                        onChange={(e) => onChangeNote({ ...note, subject: e.target.value })}
                      />
                      <input
                        id="note-date"
                        className="input"
                        placeholder="Date"
                        value={note.noteDate || ''}
                        maxLength={LIMITS.NOTE_DATE_MAX}
                        onChange={(e) => onChangeNote({ ...note, noteDate: e.target.value })}
                      />
                    </div>
                  )}

                  <div className="field" style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <label htmlFor="note-body">Notes</label>
                      <div style={{ display: 'flex', gap: 2 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleFormatHelper('bullets')}
                        >
                          • Bullets
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleFormatHelper('numbered')}
                        >
                          1. List
                        </button>
                      </div>
                    </div>
                    <textarea
                      id="note-body"
                      className={`textarea ${validation.errors.content ? 'input-error' : ''}`}
                      rows={13}
                      value={note.content}
                      maxLength={LIMITS.NOTE_CONTENT_MAX}
                      placeholder="Type here or click directly on the paper…"
                      onChange={(e) => onChangeNote({ ...note, content: e.target.value })}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 3 }}>
                      <span className="helper-note">Click sheet to edit inline</span>
                      <span className="mono-val">
                        {(note.content || '').length.toLocaleString()} / 25k
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: STYLE & REALISTIC HANDWRITING */}
              {inspectorTab === 'style' && (
                <div className="inspector-pane">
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

                  {/* Ink Tone Swatches */}
                  <div className="field" style={{ marginBottom: 14 }}>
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

                  {/* 1-Tap Handwriting Realism Presets */}
                  <div className="field" style={{ marginBottom: 14 }}>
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
                          border: '0.5px solid #111111',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8
                        }}
                      >
                        <span style={{ fontSize: '0.73rem', color: '#111111', lineHeight: 1.35 }}>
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

                  {/* Primary Realism Sliders (Live beside paper!) */}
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
                      <span>Big / Small Letter Mix</span>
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

                  {/* Collapsible Fine-Tune Rhythm (keeps inspector compact & calm!) */}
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
                          <span>Letter Tilt Variance</span>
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

              {/* TAB 3: MARGINS & PAPER */}
              {inspectorTab === 'margins' && (
                <div className="inspector-pane">
                  <div className="field" style={{ marginBottom: 12 }}>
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

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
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

                  <div className="field-grid" style={{ marginBottom: 12 }}>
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

                  <div className="slider-row" style={{ marginBottom: 14 }}>
                    <div className="slider-head">
                      <span>Line Spacing</span>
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

                  {calibrations.length > 0 && (
                    <div className="field" style={{ marginBottom: 12 }}>
                      <label htmlFor="note-cal">Printer Profile</label>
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
                    </div>
                  )}

                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ width: '100%' }}
                    onClick={onOpenCalibrationTab}
                  >
                    <Crosshair size={14} /> Open Printer Calibration
                  </button>
                </div>
              )}

              {/* TAB 4: SAVED NOTEBOOK */}
              {inspectorTab === 'saved' && (
                <div className="inspector-pane">
                  <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                    <button
                      id="btn-new-note"
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => {
                        onNewNote();
                        setUndoStack([]);
                        setRedoStack([]);
                        setActivePageIdx(0);
                        setInspectorTab('write');
                      }}
                    >
                      <Plus size={14} /> New Note
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        onChangeNote({
                          ...SAMPLE_LECTURE_NOTE,
                          id: null,
                          canvasElements: [],
                          canvasJson: '[]'
                        });
                        setActivePageIdx(0);
                      }}
                    >
                      <Sparkles size={13} /> Sample
                    </button>
                  </div>

                  {savedNotes.length === 0 ? (
                    <p className="helper-note" style={{ margin: 0 }}>
                      No saved notes yet. Click the Save icon above the paper to sync your notes.
                    </p>
                  ) : (
                    <div className="saved-list" style={{ maxHeight: 'none' }}>
                      {savedNotes.map((item) => (
                        <div
                          key={item.id}
                          className={`saved-item ${note.id === item.id ? 'active' : ''}`}
                          onClick={() => {
                            onSelectNote(item);
                            setUndoStack([]);
                            setRedoStack([]);
                            setActivePageIdx(0);
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div className="saved-item-title">{item.title || 'Untitled Note'}</div>
                            <div className="saved-item-meta">
                              {PAPER_PRESETS[item.paperPreset]?.shortName || 'Pad'} •{' '}
                              {item.subject || 'General'}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            title="Delete note"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteNote(item.id);
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Right Interactive Excalidraw-Style Editable Paper Desk (Always Visible!) */}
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

              <button
                type="button"
                className={`apple-icon-btn ${focusMode ? 'active' : ''}`}
                onClick={() => setFocusMode((f) => !f)}
                title={focusMode ? 'Show inspector panel' : 'Distraction-free focus mode'}
                aria-label="Toggle focus mode"
              >
                {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>

              <button
                type="button"
                className="apple-icon-btn"
                onClick={onOpenCalibrationTab}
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
                min={0.55}
                max={1.15}
                step={0.05}
                value={zoom}
                aria-label="Zoom preview"
                style={{ width: 64 }}
                onChange={(e) => setZoom(Number(e.target.value))}
              />
            </div>

            {/* Right Apple Action Cluster */}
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
                onClick={() => {
                  if (!validation.valid) {
                    onNotify?.(validation.firstError, true);
                    return;
                  }
                  onSaveNote(noteWithMetrics);
                }}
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
                title={printMode === 'ink_only' ? 'Print Ink on Real Paper' : 'Print Full Paper'}
              >
                <Printer size={14} /> Print
              </button>
            </div>
          </div>

          {/* Floating Excalidraw-Style Canvas Icon Tool Dock */}
          <div className="canvas-dock" role="toolbar" aria-label="Paper drawing tools">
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
                      canvasElements.filter((el) => (el.page ?? 0) !== safePageIdx)
                    )
                  }
                >
                  Clear ({pageDrawingCount})
                </button>
              )}
            </div>
          </div>

          <div className="preview-stage studio-paper-stage">
            <div
              className="paper-sheet-frame"
              style={{
                width: `${sheetW}px`,
                height: `${sheetH}px`,
                backgroundColor: '#FFFFFF'
              }}
              onClick={() => {
                if (activeTool === 'text' && !directEditPaper) {
                  setDirectEditPaper(true);
                }
              }}
            >
              {paperPreset.ruled && (
                <>
                  {Array.from({ length: linesPerPage + 1 }, (_, i) => {
                    const yPx =
                      (effectiveCalibration.marginTopMm + i * effectiveCalibration.lineSpacingMm) *
                      pxPerMm;
                    return (
                      <div
                        key={i}
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          top: `${yPx}px`,
                          borderTop: `${Math.max(1, 0.25 * pxPerMm)}px solid #D1D1D6`,
                          opacity: printMode === 'ink_only' ? 0.65 : 0.95
                        }}
                      />
                    );
                  })}
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${effectiveCalibration.marginLeftMm * pxPerMm}px`,
                      borderLeft: `${Math.max(1, 0.35 * pxPerMm)}px solid #8E8E93`
                    }}
                  />
                  {paperPreset.doubleMargin && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        left: `${(effectiveCalibration.marginLeftMm + 1.4) * pxPerMm}px`,
                        borderLeft: `${Math.max(1, 0.25 * pxPerMm)}px solid #AEAEB2`
                      }}
                    />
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
                    {printMode === 'ink_only' ? 'INK-ONLY PRINT' : 'FULL PAPER PRINT'}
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
                      left: `${(effectiveCalibration.marginLeftMm + 2) * pxPerMm}px`,
                      right: `${effectiveCalibration.marginRightMm * pxPerMm}px`,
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
                          onChange={(e) => onChangeNote({ ...note, studentName: e.target.value })}
                        />
                      </div>
                      <div>
                        <input
                          className="paper-inline-meta"
                          value={note.section || ''}
                          placeholder="Section…"
                          style={{ fontFamily: activeFontFamily, color: note.inkColor || '#111111' }}
                          onChange={(e) => onChangeNote({ ...note, section: e.target.value })}
                        />
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div>
                        <input
                          className="paper-inline-meta"
                          style={{ textAlign: 'right', fontFamily: activeFontFamily, color: note.inkColor || '#111111' }}
                          value={note.noteDate || ''}
                          placeholder="Date…"
                          onChange={(e) => onChangeNote({ ...note, noteDate: e.target.value })}
                        />
                      </div>
                      <div>
                        <input
                          className="paper-inline-meta"
                          style={{ textAlign: 'right', fontFamily: activeFontFamily, color: note.inkColor || '#111111' }}
                          value={note.subject || ''}
                          placeholder="Subject…"
                          onChange={(e) => onChangeNote({ ...note, subject: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {activeTool === 'text' && directEditPaper ? (
                  <textarea
                    autoFocus
                    className="paper-direct-textarea"
                    value={note.content}
                    maxLength={LIMITS.NOTE_CONTENT_MAX}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={() => setDirectEditPaper(false)}
                    onChange={(e) => onChangeNote({ ...note, content: e.target.value })}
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
                      wordSpacing: `${wordGapEm}em`
                    }}
                  />
                ) : (
                  currentLines.map((lineText, lIdx) => {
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
                          left: `${(effectiveCalibration.marginLeftMm + 2.2) * pxPerMm}px`,
                          right: `${effectiveCalibration.marginRightMm * pxPerMm}px`,
                          top: `${topPx}px`,
                          height: `${effectiveCalibration.lineSpacingMm * pxPerMm}px`,
                          lineHeight: `${fontSizePx * 1.05}px`,
                          whiteSpace: 'nowrap',
                          overflow: 'visible',
                          cursor: activeTool === 'text' ? 'text' : 'inherit'
                        }}
                      >
                        {renderHumanizedLine(lineText, safePageIdx * linesPerPage + lIdx)}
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
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
