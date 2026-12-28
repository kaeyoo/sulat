import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  Save,
  Plus,
  Trash2,
  SlidersHorizontal,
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
  Ruler
} from 'lucide-react';
import {
  PAPER_PRESETS,
  PAPER_PRESET_LIST,
  INK_COLORS,
  SAMPLE_LECTURE_NOTE
} from '../lib/paperPresets.js';
import {
  paginateNoteLines,
  printNotesDocument,
  exportPageToPng,
  seededUnit
} from '../lib/printEngine.js';
import { validateNote, LIMITS } from '../lib/validation.js';
import { PaperCanvasLayer } from './PaperCanvasLayer.jsx';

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
  const [printMode, setPrintMode] = useState('ink_only'); // 'ink_only' | 'full_paper'
  const [showGuides, setShowGuides] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [zoom, setZoom] = useState(0.76);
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

  // Parse persisted Excalidraw elements from note.canvasJson safely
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
    const serialized = JSON.stringify(nextElements);
    onChangeNote({
      ...note,
      canvasElements: nextElements,
      canvasJson: serialized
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

  // Keyboard shortcuts when not actively typing inside an input/textarea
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

  // Resolve effective margins: note-specific margins override paperPreset defaults, combined with active calibration offsets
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

  // Live validation across note fields + margins + canvas size
  const validation = useMemo(
    () =>
      validateNote(
        {
          ...note,
          marginTopMm,
          marginBottomMm,
          marginLeftMm,
          marginRightMm,
          lineSpacingMm,
          canvasJson: JSON.stringify(canvasElements)
        },
        paperPreset.paperWidthMm,
        paperPreset.paperHeightMm
      ),
    [
      note,
      marginTopMm,
      marginBottomMm,
      marginLeftMm,
      marginRightMm,
      lineSpacingMm,
      canvasElements,
      paperPreset
    ]
  );

  const { pages, linesPerPage, totalLines } = useMemo(
    () => paginateNoteLines(note, effectiveCalibration, activeFont),
    [note, effectiveCalibration, activeFont]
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
      note,
      calibration: effectiveCalibration,
      paperPreset,
      activeFont,
      canvasElements,
      inkOnly: printMode === 'ink_only'
    });
  };

  const handleExportPng = () => {
    exportPageToPng({
      note,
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

  const handleFormatHelper = (kind) => {
    const content = note.content || '';
    if (kind === 'bullets') {
      const next = content
        .split('\n')
        .map((line) => (line.trim() && !/^[-•*\d]/.test(line.trim()) ? `- ${line.trim()}` : line))
        .join('\n');
      onChangeNote({ ...note, content: next });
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
      onChangeNote({ ...note, content: next });
    } else if (kind === 'date') {
      const today = new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
      onChangeNote({ ...note, noteDate: today, showHeader: true });
    }
  };

  const renderHumanizedLine = (text, globalLineIndex) => {
    if (!text) return '\u00A0';
    const jitterStrength = (note.jitter || 0) / 100;
    const slantStrength = (note.slantVariance || 0) / 100;
    const pressureStrength = (note.pressureVariance || 0) / 100;
    const tokens = text.split(/(\s+)/);

    return tokens.map((tok, wIdx) => {
      if (/^\s+$/.test(tok)) {
        return <React.Fragment key={wIdx}>{tok.replace(/ /g, '\u00A0')}</React.Fragment>;
      }
      const seed = (globalLineIndex + 1) * 997 + (wIdx + 1) * 131;
      const dyPx = (seededUnit(seed) - 0.5) * 1.15 * jitterStrength * pxPerMm;
      const rot = (seededUnit(seed + 11) - 0.5) * 2.1 * slantStrength;
      const opacity = 1 - seededUnit(seed + 23) * 0.22 * pressureStrength;

      return (
        <span
          key={wIdx}
          style={{
            display: 'inline-block',
            transform: `translateY(${dyPx.toFixed(2)}px) rotate(${rot.toFixed(2)}deg)`,
            opacity: opacity.toFixed(2)
          }}
        >
          {tok}
        </span>
      );
    });
  };

  return (
    <div>
      <div className="workspace-header">
        <div>
          <h1 className="workspace-title">Notes Studio</h1>
          <p className="workspace-subtitle">
            Click directly on the paper to write or sketch like Excalidraw, dial in exact millimeter margins, and align-print onto physical pad paper.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            id="btn-new-note"
            type="button"
            className="btn"
            onClick={() => {
              onNewNote();
              setUndoStack([]);
              setRedoStack([]);
              setActivePageIdx(0);
            }}
          >
            <Plus size={15} /> New Note
          </button>
          <button
            id="btn-export-png"
            type="button"
            className="btn"
            onClick={handleExportPng}
            title="Download current page as PNG"
          >
            <Download size={15} /> PNG
          </button>
          <button
            id="btn-save-note"
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (!validation.valid) {
                onNotify?.(validation.firstError, true);
                return;
              }
              onSaveNote({
                ...note,
                marginTopMm,
                marginBottomMm,
                marginLeftMm,
                marginRightMm,
                lineSpacingMm,
                canvasJson: JSON.stringify(canvasElements)
              });
            }}
            disabled={savingNote || !validation.valid}
          >
            <Save size={15} /> {savingNote ? 'Saving…' : note.id ? 'Update Note' : 'Save Note'}
          </button>
          <button
            id="btn-print-note"
            type="button"
            className="btn btn-primary"
            onClick={handlePrint}
          >
            <Printer size={15} />{' '}
            {printMode === 'ink_only' ? 'Print Ink on Real Paper' : 'Print Full Paper'}
          </button>
        </div>
      </div>

      {!validation.valid && (
        <div className="validation-banner" role="alert">
          <AlertCircle size={15} />
          <span>{validation.firstError}</span>
        </div>
      )}

      <div className={`notes-layout ${focusMode ? 'focus-mode' : ''}`}>
        {/* Left Composition, Margins & Settings Column */}
        {!focusMode && (
          <div className="notes-sidebar">
            {/* Saved Notes Drawer */}
            <div className="folio-card">
              <div className="folio-section">
                <div className="section-label">
                  <span>Saved Notebook ({savedNotes.length})</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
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
                    <Sparkles size={13} /> Sample Notes
                  </button>
                </div>
                {savedNotes.length === 0 ? (
                  <p className="helper-note" style={{ margin: 0 }}>
                    Type or sketch on the paper and click <strong>Save Note</strong> to keep everything synced.
                  </p>
                ) : (
                  <div className="saved-list">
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
            </div>

            {/* Note Content & Pad Header */}
            <div className="folio-card">
              <div className="folio-section">
                <div className="section-label">
                  <span>
                    <FileText size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                    Note Content
                  </span>
                  <span className="mono-val">
                    {totalLines} lines • {pages.length} {pages.length === 1 ? 'page' : 'pages'}
                  </span>
                </div>

                <div className="field" style={{ marginBottom: 10 }}>
                  <label htmlFor="note-title">Note Title *</label>
                  <input
                    id="note-title"
                    className={`input ${validation.errors.title ? 'input-error' : ''}`}
                    value={note.title}
                    maxLength={LIMITS.NOTE_TITLE_MAX}
                    placeholder="e.g., Phil. History Lecture 3"
                    onChange={(e) => onChangeNote({ ...note, title: e.target.value })}
                  />
                  {validation.errors.title && (
                    <span className="field-error">{validation.errors.title}</span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.8rem', fontWeight: 500, color: '#111111', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(note.showHeader)}
                      onChange={(e) => onChangeNote({ ...note, showHeader: e.target.checked })}
                    />
                    School Pad Header (Name / Section / Date)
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
                    <div className="field">
                      <label htmlFor="note-student">Name</label>
                      <input
                        id="note-student"
                        className="input"
                        value={note.studentName || ''}
                        maxLength={LIMITS.NOTE_NAME_MAX}
                        onChange={(e) => onChangeNote({ ...note, studentName: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="note-section">Section</label>
                      <input
                        id="note-section"
                        className="input"
                        value={note.section || ''}
                        maxLength={LIMITS.NOTE_SECTION_MAX}
                        onChange={(e) => onChangeNote({ ...note, section: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="note-subject">Subject</label>
                      <input
                        id="note-subject"
                        className="input"
                        value={note.subject || ''}
                        maxLength={LIMITS.NOTE_SUBJECT_MAX}
                        onChange={(e) => onChangeNote({ ...note, subject: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="note-date">Date</label>
                      <input
                        id="note-date"
                        className="input"
                        value={note.noteDate || ''}
                        maxLength={LIMITS.NOTE_DATE_MAX}
                        onChange={(e) => onChangeNote({ ...note, noteDate: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                <div className="field">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <label htmlFor="note-body">Typed Notes</label>
                    <div style={{ display: 'flex', gap: 4 }}>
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
                    rows={8}
                    value={note.content}
                    maxLength={LIMITS.NOTE_CONTENT_MAX}
                    placeholder="Type here or click directly on the paper sheet to write…"
                    onChange={(e) => onChangeNote({ ...note, content: e.target.value })}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                    <span className="helper-note">Tip: Click the paper sheet to type inline.</span>
                    <span className="mono-val">
                      {(note.content || '').length.toLocaleString()} / {LIMITS.NOTE_CONTENT_MAX.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Dedicated Paper Margin Settings Card */}
            <div className="folio-card">
              <div className="folio-section">
                <div className="section-label">
                  <span>
                    <Ruler size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                    Margin &amp; Ruling Settings (mm)
                  </span>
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
                    <label htmlFor="margin-top">Top Header (mm)</label>
                    <input
                      id="margin-top"
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      className={`input ${validation.errors.marginTopMm ? 'input-error' : ''}`}
                      value={marginTopMm}
                      onChange={(e) =>
                        onChangeNote({ ...note, marginTopMm: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="margin-bottom">Bottom Margin (mm)</label>
                    <input
                      id="margin-bottom"
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      className={`input ${validation.errors.marginBottomMm ? 'input-error' : ''}`}
                      value={marginBottomMm}
                      onChange={(e) =>
                        onChangeNote({ ...note, marginBottomMm: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="margin-left">Left Margin (mm)</label>
                    <input
                      id="margin-left"
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      className={`input ${validation.errors.marginLeftMm ? 'input-error' : ''}`}
                      value={marginLeftMm}
                      onChange={(e) =>
                        onChangeNote({ ...note, marginLeftMm: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="margin-right">Right Margin (mm)</label>
                    <input
                      id="margin-right"
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      className={`input ${validation.errors.marginRightMm ? 'input-error' : ''}`}
                      value={marginRightMm}
                      onChange={(e) =>
                        onChangeNote({ ...note, marginRightMm: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>

                <div className="slider-row">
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
                    onChange={(e) =>
                      onChangeNote({ ...note, lineSpacingMm: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            </div>

            {/* Paper, Font & Humanizer Controls */}
            <div className="folio-card">
              <div className="folio-section">
                <div className="section-label">
                  <span>
                    <SlidersHorizontal size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                    Handwriting &amp; Paper Style
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={onOpenFontStudioTab}
                  >
                    + Make My Font
                  </button>
                </div>

                <div className="field-grid" style={{ marginBottom: 12 }}>
                  <div className="field">
                    <label htmlFor="note-font">Handwriting Font</label>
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

                  <div className="field">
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
                </div>

                {calibrations.length > 0 && (
                  <div className="field" style={{ marginBottom: 12 }}>
                    <label htmlFor="note-cal">Printer Alignment Profile</label>
                    <select
                      id="note-cal"
                      className="select"
                      value={activeCalibration?.id || ''}
                      onChange={(e) => onSelectCalibration(e.target.value)}
                    >
                      <option value="">Default Paper Geometry</option>
                      {calibrations.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.offsetXMm >= 0 ? '+' : ''}
                          {c.offsetXMm}mm, {c.offsetYMm >= 0 ? '+' : ''}
                          {c.offsetYMm}mm)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="field" style={{ marginBottom: 12 }}>
                  <label>Pen Ink Tone</label>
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
                    <span className="helper-note" style={{ marginLeft: 4 }}>
                      {INK_COLORS.find((c) => c.hex === note.inkColor)?.name || note.inkColor}
                    </span>
                  </div>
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
                    <span>Baseline Jitter</span>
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
                    onChange={(e) => onChangeNote({ ...note, slantVariance: Number(e.target.value) })}
                  />
                </div>

                <div className="slider-row">
                  <div className="slider-head">
                    <span>Ink Pressure Variation</span>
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
                    onChange={(e) => onChangeNote({ ...note, wordSpacing: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Right Interactive Excalidraw-Style Editable Paper Desk */}
        <div className="preview-desk">
          {/* Primary Print & View Toolbar */}
          <div className="preview-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className="segmented" role="group" aria-label="Print mode">
                <button
                  type="button"
                  className={printMode === 'ink_only' ? 'active' : ''}
                  onClick={() => setPrintMode('ink_only')}
                >
                  Ink Only (Real Pad)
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
                className={`btn btn-sm ${showGuides ? 'btn-primary' : ''}`}
                onClick={() => setShowGuides((s) => !s)}
              >
                <Eye size={14} /> {showGuides ? 'Guides On' : 'Guides'}
              </button>

              <button
                type="button"
                className={`btn btn-sm ${focusMode ? 'btn-primary' : ''}`}
                onClick={() => setFocusMode((f) => !f)}
              >
                {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}{' '}
                {focusMode ? 'Exit Focus' : 'Focus'}
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={onOpenCalibrationTab}
              >
                <Crosshair size={14} /> Calibrate
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="calibration-pill">
                M: {marginTopMm}/{marginRightMm}/{marginBottomMm}/{marginLeftMm}mm
              </span>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={safePageIdx === 0}
                  onClick={() => setActivePageIdx((p) => Math.max(0, p - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="mono-val" style={{ padding: '0 4px' }}>
                  {safePageIdx + 1}/{pages.length}
                </span>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={safePageIdx >= pages.length - 1}
                  onClick={() => setActivePageIdx((p) => Math.min(pages.length - 1, p + 1))}
                  aria-label="Next page"
                >
                  <ChevronRight size={14} />
                </button>
              </div>

              <input
                type="range"
                min={0.55}
                max={1.15}
                step={0.05}
                value={zoom}
                aria-label="Zoom preview"
                style={{ width: 68 }}
                onChange={(e) => setZoom(Number(e.target.value))}
              />
            </div>
          </div>

          {/* Floating Excalidraw-Style Canvas Tool Dock */}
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
                    onClick={() => {
                      setActiveTool(t.id);
                      if (t.id !== 'text') setDirectEditPaper(false);
                    }}
                  >
                    <Icon size={14} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="canvas-dock-divider" />

            <div className="canvas-dock-group">
              {activeTool !== 'text' && activeTool !== 'eraser' && activeTool !== 'callout' && (
                <div className="segmented" style={{ padding: 2 }}>
                  {STROKE_WIDTHS.map((sw) => (
                    <button
                      key={sw.label}
                      type="button"
                      className={strokeWidthMm === sw.mm ? 'active' : ''}
                      style={{ padding: '3px 7px', fontSize: '0.72rem' }}
                      onClick={() => setStrokeWidthMm(sw.mm)}
                    >
                      {sw.label}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title="Undo drawing (Ctrl+Z)"
              >
                <Undo2 size={14} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                title="Redo drawing (Ctrl+Shift+Z)"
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
                  title="Clear sketches on this page"
                >
                  Clear ({pageDrawingCount})
                </button>
              )}
            </div>
          </div>

          <div className="preview-stage">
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
              {/* Monochrome ruled paper layout preview */}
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

              {/* Margin & printable boundary guides */}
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
                    {printMode === 'ink_only'
                      ? 'INK-ONLY PRINT: Paper lines hidden on printout'
                      : 'FULL PRINT: Paper + Ink printed'}
                  </div>
                </>
              )}

              {/* Handwritten Text Layer */}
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
                {/* Inline-Editable School Pad Header */}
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

                {/* Direct On-Paper Inline Editor OR Rendered Humanized Lines */}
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
                          overflow: 'hidden',
                          cursor: activeTool === 'text' ? 'text' : 'inherit'
                        }}
                      >
                        {renderHumanizedLine(lineText, safePageIdx * linesPerPage + lIdx)}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Excalidraw-Style Interactive Drawing, Shape & Callout Layer */}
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

            <div className="helper-note" style={{ textAlign: 'center' }}>
              {activeTool === 'text'
                ? directEditPaper
                  ? 'Typing directly on paper — click outside to preview humanized ink & pagination.'
                  : 'Click anywhere on the sheet to type directly, or pick Pen / Box / Arrow / Label above to sketch.'
                : `Active tool: ${CANVAS_TOOLS.find((t) => t.id === activeTool)?.label} — Draw directly on the sheet. All drawings print onto real paper too.`}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
