import React, { useMemo, useState } from 'react';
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
  Minimize2
} from 'lucide-react';
import {
  PAPER_PRESETS,
  PAPER_PRESET_LIST,
  INK_COLORS,
  SAMPLE_LECTURE_NOTE
} from '../lib/paperPresets.js';
import { paginateNoteLines, printNotesDocument, seededUnit } from '../lib/printEngine.js';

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
  onOpenFontStudioTab
}) {
  const [printMode, setPrintMode] = useState('ink_only'); // 'ink_only' | 'full_paper'
  const [showGuides, setShowGuides] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [zoom, setZoom] = useState(0.76);
  const [activePageIdx, setActivePageIdx] = useState(0);

  const paperPreset = PAPER_PRESETS[note.paperPreset] || PAPER_PRESETS.yellow_legal;
  const activeFont =
    allFonts.find((f) => f.id === note.fontId) || allFonts[0];

  // Combine selected paper preset geometry with active calibration offsets/pitch
  const effectiveCalibration = useMemo(() => {
    if (activeCalibration && activeCalibration.paperPreset === note.paperPreset) {
      return activeCalibration;
    }
    return {
      ...activeCalibration,
      paperPreset: paperPreset.id,
      paperWidthMm: paperPreset.paperWidthMm,
      paperHeightMm: paperPreset.paperHeightMm,
      lineSpacingMm: activeCalibration?.paperPreset === paperPreset.id ? activeCalibration.lineSpacingMm : paperPreset.lineSpacingMm,
      marginTopMm: activeCalibration?.paperPreset === paperPreset.id ? activeCalibration.marginTopMm : paperPreset.marginTopMm,
      marginBottomMm: activeCalibration?.paperPreset === paperPreset.id ? activeCalibration.marginBottomMm : paperPreset.marginBottomMm,
      marginLeftMm: activeCalibration?.paperPreset === paperPreset.id ? activeCalibration.marginLeftMm : paperPreset.marginLeftMm,
      marginRightMm: activeCalibration?.paperPreset === paperPreset.id ? activeCalibration.marginRightMm : paperPreset.marginRightMm,
      offsetXMm: activeCalibration?.offsetXMm || 0,
      offsetYMm: activeCalibration?.offsetYMm || 0,
      baselineShiftMm: activeCalibration?.baselineShiftMm ?? -0.5,
      scaleX: activeCalibration?.scaleX ?? 100,
      scaleY: activeCalibration?.scaleY ?? 100,
      rotationDeg: activeCalibration?.rotationDeg ?? 0
    };
  }, [activeCalibration, note.paperPreset, paperPreset]);

  const { pages, linesPerPage, totalLines } = useMemo(
    () => paginateNoteLines(note, effectiveCalibration),
    [note, effectiveCalibration]
  );

  const safePageIdx = Math.min(activePageIdx, Math.max(0, pages.length - 1));
  const currentLines = pages[safePageIdx] || [''];

  // Scale millimeter paper coordinates to clean screen pixels (3.78 px per mm at 1.0x)
  const pxPerMm = 3.6 * zoom;
  const sheetW = effectiveCalibration.paperWidthMm * pxPerMm;
  const sheetH = effectiveCalibration.paperHeightMm * pxPerMm;
  const fontSizePx =
    (note.fontSizePt || 14) * 0.35278 * (activeFont?.sizeMultiplier || 1) * pxPerMm;
  const wordGapEm = ((note.wordSpacing || 100) / 100) * 0.24;

  const handlePrint = () => {
    printNotesDocument({
      note,
      calibration: effectiveCalibration,
      paperPreset,
      activeFont,
      inkOnly: printMode === 'ink_only'
    });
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
            Type or import lecture notes, render in your personal handwriting font, and align-print onto physical yellow pad or pad paper.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            id="btn-new-note"
            type="button"
            className="btn"
            onClick={() => {
              onNewNote();
              setActivePageIdx(0);
            }}
          >
            <Plus size={15} /> New Note
          </button>
          <button
            id="btn-save-note"
            type="button"
            className="btn btn-ink"
            onClick={onSaveNote}
            disabled={savingNote}
          >
            <Save size={15} /> {savingNote ? 'Saving…' : note.id ? 'Update Note' : 'Save Note'}
          </button>
          <button
            id="btn-print-note"
            type="button"
            className="btn btn-stamp"
            onClick={handlePrint}
          >
            <Printer size={15} />{' '}
            {printMode === 'ink_only' ? 'Print Ink on Real Paper' : 'Print Full Paper'}
          </button>
        </div>
      </div>

      <div className={`notes-layout ${focusMode ? 'focus-mode' : ''}`}>
        {/* Left Composition & Settings Column */}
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
                    onChangeNote({ ...SAMPLE_LECTURE_NOTE, id: null });
                    setActivePageIdx(0);
                  }}
                >
                  <Sparkles size={13} /> Sample Notes
                </button>
              </div>
              {savedNotes.length === 0 ? (
                <p className="helper-note" style={{ margin: 0 }}>
                  Start typing below and click <strong>Save Note</strong> to keep your handwritten notes synced across sessions.
                </p>
              ) : (
                <div className="saved-list">
                  {savedNotes.map((item) => (
                    <div
                      key={item.id}
                      className={`saved-item ${note.id === item.id ? 'active' : ''}`}
                      onClick={() => {
                        onSelectNote(item);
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
                <label htmlFor="note-title">Note Title</label>
                <input
                  id="note-title"
                  className="input"
                  value={note.title}
                  maxLength={140}
                  placeholder="e.g., Phil. History Lecture 3"
                  onChange={(e) => onChangeNote({ ...note, title: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(note.showHeader)}
                    onChange={(e) => onChangeNote({ ...note, showHeader: e.target.checked })}
                  />
                  Include School Pad Header (Name / Section / Date)
                </label>
              </div>

              {note.showHeader && (
                <div className="field-grid" style={{ marginBottom: 10 }}>
                  <div className="field">
                    <label htmlFor="note-student">Name</label>
                    <input
                      id="note-student"
                      className="input"
                      value={note.studentName || ''}
                      maxLength={80}
                      onChange={(e) => onChangeNote({ ...note, studentName: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="note-section">Section</label>
                    <input
                      id="note-section"
                      className="input"
                      value={note.section || ''}
                      maxLength={60}
                      onChange={(e) => onChangeNote({ ...note, section: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="note-subject">Subject</label>
                    <input
                      id="note-subject"
                      className="input"
                      value={note.subject || ''}
                      maxLength={80}
                      onChange={(e) => onChangeNote({ ...note, subject: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="note-date">Date</label>
                    <input
                      id="note-date"
                      className="input"
                      value={note.noteDate || ''}
                      maxLength={40}
                      onChange={(e) => onChangeNote({ ...note, noteDate: e.target.value })}
                    />
                  </div>
                </div>
              )}

              <div className="field">
                <label htmlFor="note-body">Typed Notes</label>
                <textarea
                  id="note-body"
                  className="textarea"
                  rows={10}
                  value={note.content}
                  maxLength={25000}
                  placeholder="Type your lecture notes here, or send scanned text from the Parsing Scanner..."
                  onChange={(e) => onChangeNote({ ...note, content: e.target.value })}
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
                      onChangeNote({ ...note, paperPreset: e.target.value });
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
                <label>Pen Ink Color</label>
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
                  <span>Baseline Jitter (Human Drift)</span>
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
                  <span>Letter Tilt / Slant Variance</span>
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
                  <span>Pen Ink Pressure Variation</span>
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

        {/* Right Physical Paper Preview Desk */}
        <div className="preview-desk">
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
                title="Distraction-free reader & proofing mode"
              >
                {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}{' '}
                {focusMode ? 'Exit Focus' : 'Focus'}
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={onOpenCalibrationTab}
                title="Adjust physical printer alignment"
              >
                <Crosshair size={14} /> Calibrate
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="calibration-pill">
                {effectiveCalibration.offsetXMm >= 0 ? '+' : ''}
                {effectiveCalibration.offsetXMm}mm X,{' '}
                {effectiveCalibration.offsetYMm >= 0 ? '+' : ''}
                {effectiveCalibration.offsetYMm}mm Y • {effectiveCalibration.lineSpacingMm}mm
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
                min={0.5}
                max={1.15}
                step={0.05}
                value={zoom}
                aria-label="Zoom preview"
                style={{ width: 72 }}
                onChange={(e) => setZoom(Number(e.target.value))}
              />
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
            >
              {/* Monochrome ruled paper layout preview */}
              {paperPreset.ruled && (
                <>
                  {Array.from({ length: linesPerPage + 1 }, (_, i) => {
                    const yPx = (effectiveCalibration.marginTopMm + i * effectiveCalibration.lineSpacingMm) * pxPerMm;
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

              {/* Optional alignment & printable boundary guides */}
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
                      pointerEvents: 'none'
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
                      background: 'rgba(255,255,255,0.9)',
                      border: '0.5px solid rgba(0,0,0,0.14)',
                      padding: '2px 7px',
                      borderRadius: 6
                    }}
                  >
                    {printMode === 'ink_only'
                      ? 'INK-ONLY PRINT: Paper lines hidden on printout'
                      : 'FULL PRINT: Paper + Ink printed'}
                  </div>
                </>
              )}

              {/* Handwritten Ink Layer transformed by Printer Alignment Calibration */}
              <div
                className="paper-sheet-ink"
                style={{
                  transform: `translate(${effectiveCalibration.offsetXMm * pxPerMm}px, ${effectiveCalibration.offsetYMm * pxPerMm}px) scale(${effectiveCalibration.scaleX / 100}, ${effectiveCalibration.scaleY / 100}) rotate(${effectiveCalibration.rotationDeg}deg)`,
                  color: note.inkColor || '#111111',
                  fontFamily: activeFont?.isCustom
                    ? `'${activeFont.cssFamily}', cursive`
                    : activeFont?.cssFamily || "'Kalam', cursive",
                  fontSize: `${fontSizePx}px`,
                  wordSpacing: `${wordGapEm}em`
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
                  >
                    <div>
                      <div>{note.studentName ? `Name: ${note.studentName}` : ''}</div>
                      <div>{note.section ? `Section: ${note.section}` : ''}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div>{note.noteDate || ''}</div>
                      <div>{note.subject || ''}</div>
                    </div>
                  </div>
                )}

                {currentLines.map((lineText, lIdx) => {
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
                        overflow: 'visible'
                      }}
                    >
                      {renderHumanizedLine(lineText, safePageIdx * linesPerPage + lIdx)}
                    </div>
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
