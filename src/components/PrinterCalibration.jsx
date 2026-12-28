import React, { useMemo, useState } from 'react';
import {
  Printer,
  Save,
  Trash2,
  RotateCcw,
  Crosshair,
  Check,
  ZoomIn,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  ArrowLeft,
  AlertCircle
} from 'lucide-react';
import {
  PAPER_PRESETS,
  PAPER_PRESET_LIST,
  createDefaultCalibration
} from '../lib/paperPresets.js';
import { getLinesPerPage, printCalibrationSheet } from '../lib/printEngine.js';
import { validateCalibration } from '../lib/validation.js';
import { OrganicText } from './OrganicText.jsx';

export function PrinterCalibration({
  calibration,
  onChangeCalibration,
  savedCalibrations,
  onSelectCalibration,
  onSaveCalibration,
  onDeleteCalibration,
  onApplyToNotes,
  savingCalibration,
  onNotify
}) {
  const [focusZone, setFocusZone] = useState('full');
  const [showOverlayGrid, setShowOverlayGrid] = useState(true);

  const paperPreset =
    PAPER_PRESETS[calibration.paperPreset] || PAPER_PRESETS.yellow_legal;
  const linesPerPage = getLinesPerPage(calibration);
  const calValidation = useMemo(() => validateCalibration(calibration), [calibration]);

  const updateField = (key, value) => {
    onChangeCalibration({ ...calibration, [key]: value });
  };

  const stepField = (key, delta, min, max, decimals = 1) => {
    const next = Math.max(
      min,
      Math.min(max, Number(((calibration[key] || 0) + delta).toFixed(decimals)))
    );
    updateField(key, next);
  };

  const handlePaperPresetChange = (presetId) => {
    const p = PAPER_PRESETS[presetId];
    if (!p) return;
    onChangeCalibration({
      ...calibration,
      paperPreset: p.id,
      paperWidthMm: p.paperWidthMm,
      paperHeightMm: p.paperHeightMm,
      lineSpacingMm: p.lineSpacingMm,
      marginTopMm: p.marginTopMm,
      marginBottomMm: p.marginBottomMm,
      marginLeftMm: p.marginLeftMm,
      marginRightMm: p.marginRightMm
    });
  };

  const handleResetDefaults = () => {
    const fresh = createDefaultCalibration(calibration.paperPreset);
    onChangeCalibration({
      ...fresh,
      id: calibration.id,
      name: calibration.name,
      printerModel: calibration.printerModel
    });
  };

  const zoomScale = focusZone === 'full' ? 0.72 : 1.55;
  const pxPerMm = 3.5 * zoomScale;
  const sheetW = Math.max(50, Math.min(350, Number(calibration.paperWidthMm) || 215.9)) * pxPerMm;
  const sheetH = Math.max(50, Math.min(450, Number(calibration.paperHeightMm) || 330.2)) * pxPerMm;

  const checkLines = [1, 5, 10, 15, 20, 25, Math.min(30, linesPerPage)].filter(
    (n, idx, arr) => n <= linesPerPage && arr.indexOf(n) === idx
  );

  let viewportShiftY = 0;
  if (focusZone === 'top') viewportShiftY = -(calibration.marginTopMm - 18) * pxPerMm;
  if (focusZone === 'middle') {
    viewportShiftY = -(calibration.marginTopMm + Math.min(13, linesPerPage / 2) * calibration.lineSpacingMm) * pxPerMm;
  }
  if (focusZone === 'bottom') {
    viewportShiftY = -(calibration.paperHeightMm - 115) * pxPerMm;
  }

  return (
    <div>
      <div className="workspace-header">
        <div>
          <h1 className="workspace-title">Printer Alignment Calibration</h1>
          <p className="workspace-subtitle">
            Test-print a minimal-ink calibration sheet onto real physical yellow pad or pad paper, measure drift in millimeters, and lock your printer profile.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            id="btn-print-calibration"
            type="button"
            className="btn btn-primary"
            disabled={!calValidation.valid}
            onClick={() => {
              if (!calValidation.valid) {
                onNotify?.(calValidation.firstError, true);
                return;
              }
              printCalibrationSheet({ calibration, paperPreset });
            }}
          >
            <Printer size={15} /> Test-Print Calibration Sheet
          </button>
          <button
            id="btn-save-calibration"
            type="button"
            className="btn btn-primary"
            disabled={savingCalibration || !calValidation.valid}
            onClick={() => {
              if (!calValidation.valid) {
                onNotify?.(calValidation.firstError, true);
                return;
              }
              onSaveCalibration();
            }}
          >
            <Save size={15} /> {savingCalibration ? 'Saving…' : calibration.id ? 'Update Profile' : 'Save Profile'}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!calValidation.valid}
            onClick={onApplyToNotes}
          >
            <Check size={15} /> Use in Notes Studio
          </button>
        </div>
      </div>

      {!calValidation.valid && (
        <div className="validation-banner" role="alert">
          <AlertCircle size={15} />
          <span>{calValidation.firstError}</span>
        </div>
      )}

      {/* 3-Step Physical Calibration Guide */}
      <div className="wizard-steps">
        <div className="wizard-step">
          <div className="wizard-step-num">Step 01</div>
          <div className="wizard-step-title">Load Real Pad Paper &amp; Test-Print</div>
          <div className="wizard-step-desc">
            Place one sheet of yellow pad or intermediate pad face-up in your printer tray. Set printer scale to <strong>100% (Actual Size)</strong> and print the calibration sheet.
          </div>
        </div>
        <div className="wizard-step">
          <div className="wizard-step-num">Step 02</div>
          <div className="wizard-step-title">Check Line 1, Margin &amp; Line 30 Drift</div>
          <div className="wizard-step-desc">
            Use the millimeter ticks on the printout to dial in <strong>X/Y Offset</strong> for Line 1, then tweak <strong>Line Pitch / Y-Scale</strong> if lower lines drift off the blue rules.
          </div>
        </div>
        <div className="wizard-step">
          <div className="wizard-step-num">Step 03</div>
          <div className="wizard-step-title">Save Printer Profile</div>
          <div className="wizard-step-desc">
            Save separate profiles per printer and paper type (e.g., Epson L3210 Legal Yellow Pad vs. Intermediate Pad) so every future note prints aligned automatically.
          </div>
        </div>
      </div>

      <div className="calibration-layout">
        {/* Left Calibration Controls */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Saved Printer Profiles */}
          <div className="folio-card">
            <div className="folio-section">
              <div className="section-label">
                <span>Saved Printer Profiles ({savedCalibrations.length})</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => onChangeCalibration(createDefaultCalibration(calibration.paperPreset))}
                >
                  New Profile
                </button>
              </div>
              {savedCalibrations.length === 0 ? (
                <p className="helper-note" style={{ margin: 0 }}>
                  Dial in your offsets below and click <strong>Save Profile</strong> to store your printer calibration.
                </p>
              ) : (
                <div className="saved-list">
                  {savedCalibrations.map((c) => (
                    <div
                      key={c.id}
                      className={`saved-item ${calibration.id === c.id ? 'active' : ''}`}
                      onClick={() => onSelectCalibration(c.id)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="saved-item-title">{c.name}</div>
                        <div className="saved-item-meta">
                          {PAPER_PRESETS[c.paperPreset]?.shortName || c.paperPreset} • X:{c.offsetXMm}mm Y:{c.offsetYMm}mm • Pitch:{c.lineSpacingMm}mm
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCalibration(c.id);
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

          {/* Profile Info & Paper Dimensions */}
          <div className="folio-card">
            <div className="folio-section">
              <div className="section-label">
                <span>Paper &amp; Printer Specification</span>
                <button type="button" className="btn btn-ghost btn-xs" onClick={handleResetDefaults}>
                  <RotateCcw size={12} /> Reset
                </button>
              </div>

              <div className="field-grid" style={{ marginBottom: 10 }}>
                <div className="field">
                  <label htmlFor="cal-name">Profile Name</label>
                  <input
                    id="cal-name"
                    className="input"
                    value={calibration.name}
                    maxLength={80}
                    placeholder="e.g. Epson L3210 Yellow Pad"
                    onChange={(e) => updateField('name', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="cal-printer">Printer Model</label>
                  <input
                    id="cal-printer"
                    className="input"
                    value={calibration.printerModel || ''}
                    maxLength={80}
                    placeholder="e.g. Canon G2010 / HP DeskJet"
                    onChange={(e) => updateField('printerModel', e.target.value)}
                  />
                </div>
              </div>

              <div className="field" style={{ marginBottom: 10 }}>
                <label htmlFor="cal-preset">Physical Pad Paper Preset</label>
                <select
                  id="cal-preset"
                  className="select"
                  value={calibration.paperPreset}
                  onChange={(e) => handlePaperPresetChange(e.target.value)}
                >
                  {PAPER_PRESET_LIST.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.sizeLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-grid">
                <div className="field">
                  <label htmlFor="cal-w">Width (mm)</label>
                  <input
                    id="cal-w"
                    type="number"
                    step="0.1"
                    min="50"
                    max="350"
                    className="input"
                    value={calibration.paperWidthMm}
                    onChange={(e) => updateField('paperWidthMm', Number(e.target.value) || 215.9)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="cal-h">Height (mm)</label>
                  <input
                    id="cal-h"
                    type="number"
                    step="0.1"
                    min="50"
                    max="450"
                    className="input"
                    value={calibration.paperHeightMm}
                    onChange={(e) => updateField('paperHeightMm', Number(e.target.value) || 330.2)}
                  />
                </div>
              </div>
            </div>

            {/* Quick Problem Solvers */}
            <div className="folio-section">
              <div className="section-label">
                <span>Quick Visual Nudge Fixes</span>
              </div>
              <div className="quick-fix-grid">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => stepField('offsetYMm', 1.0, -25, 25, 1)}
                >
                  <ArrowDown size={13} /> Landed too high (+1mm)
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => stepField('offsetYMm', -1.0, -25, 25, 1)}
                >
                  <ArrowUp size={13} /> Landed too low (-1mm)
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => stepField('offsetXMm', 1.5, -25, 25, 1)}
                >
                  <ArrowRight size={13} /> Hit red margin (+1.5mm)
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => stepField('offsetXMm', -1.5, -25, 25, 1)}
                >
                  <ArrowLeft size={13} /> Too far right (-1.5mm)
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => stepField('lineSpacingMm', -0.1, 4.5, 14, 2)}
                >
                  Bottom sank below (-0.1mm)
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => stepField('lineSpacingMm', 0.1, 4.5, 14, 2)}
                >
                  Bottom rose above (+0.1mm)
                </button>
              </div>
            </div>

            {/* Precision Millimeter Sliders & Steppers */}
            <div className="folio-section">
              <div className="section-label">
                <span>Precision Millimeter Offsets</span>
              </div>

              <CalibrationSlider
                label="Horizontal Feed Offset (X)"
                value={calibration.offsetXMm}
                unit="mm"
                min={-20}
                max={20}
                step={0.1}
                onChange={(v) => updateField('offsetXMm', v)}
                onStep={(d) => stepField('offsetXMm', d, -20, 20, 1)}
                stepDelta={0.5}
              />

              <CalibrationSlider
                label="Vertical Feed Offset (Y)"
                value={calibration.offsetYMm}
                unit="mm"
                min={-20}
                max={20}
                step={0.1}
                onChange={(v) => updateField('offsetYMm', v)}
                onStep={(d) => stepField('offsetYMm', d, -20, 20, 1)}
                stepDelta={0.5}
              />

              <CalibrationSlider
                label="Ruled Line Pitch (Line-to-Line)"
                value={calibration.lineSpacingMm}
                unit="mm"
                min={5.0}
                max={12.0}
                step={0.05}
                onChange={(v) => updateField('lineSpacingMm', v)}
                onStep={(d) => stepField('lineSpacingMm', d, 5, 12, 2)}
                stepDelta={0.1}
              />

              <CalibrationSlider
                label="Baseline Sit Height"
                value={calibration.baselineShiftMm}
                unit="mm"
                min={-3.0}
                max={3.0}
                step={0.1}
                onChange={(v) => updateField('baselineShiftMm', v)}
                onStep={(d) => stepField('baselineShiftMm', d, -3, 3, 1)}
                stepDelta={0.2}
              />

              <CalibrationSlider
                label="Top Header Distance (Edge to Line 1)"
                value={calibration.marginTopMm}
                unit="mm"
                min={8}
                max={60}
                step={0.5}
                onChange={(v) => updateField('marginTopMm', v)}
                onStep={(d) => stepField('marginTopMm', d, 8, 60, 1)}
                stepDelta={1.0}
              />

              <CalibrationSlider
                label="Left Red Margin Position"
                value={calibration.marginLeftMm}
                unit="mm"
                min={8}
                max={50}
                step={0.5}
                onChange={(v) => updateField('marginLeftMm', v)}
                onStep={(d) => stepField('marginLeftMm', d, 8, 50, 1)}
                stepDelta={1.0}
              />

              <CalibrationSlider
                label="Right Printable Margin"
                value={calibration.marginRightMm}
                unit="mm"
                min={6}
                max={40}
                step={0.5}
                onChange={(v) => updateField('marginRightMm', v)}
                onStep={(d) => stepField('marginRightMm', d, 6, 40, 1)}
                stepDelta={1.0}
              />
            </div>

            {/* Roller Scale & Skew Compensation */}
            <div className="folio-section">
              <div className="section-label">
                <span>Roller Scale &amp; Paper Skew Correction</span>
              </div>

              <CalibrationSlider
                label="Vertical Roller Scale (Y)"
                value={calibration.scaleY}
                unit="%"
                min={95}
                max={105}
                step={0.1}
                onChange={(v) => updateField('scaleY', v)}
                onStep={(d) => stepField('scaleY', d, 95, 105, 1)}
                stepDelta={0.2}
              />

              <CalibrationSlider
                label="Horizontal Scale (X)"
                value={calibration.scaleX}
                unit="%"
                min={95}
                max={105}
                step={0.1}
                onChange={(v) => updateField('scaleX', v)}
                onStep={(d) => stepField('scaleX', d, 95, 105, 1)}
                stepDelta={0.2}
              />

              <CalibrationSlider
                label="Paper Tray Feed Skew"
                value={calibration.rotationDeg}
                unit="°"
                min={-2.5}
                max={2.5}
                step={0.05}
                onChange={(v) => updateField('rotationDeg', v)}
                onStep={(d) => stepField('rotationDeg', d, -2.5, 2.5, 2)}
                stepDelta={0.1}
              />
            </div>
          </div>
        </div>

        {/* Right Interactive Physical Alignment Simulator & Loupe */}
        <div className="preview-desk">
          <div className="preview-toolbar">
            <div className="loupe-bar">
              <ZoomIn size={15} color="var(--ink)" />
              <div className="segmented" role="group" aria-label="Inspection zoom">
                <button
                  type="button"
                  className={focusZone === 'full' ? 'active' : ''}
                  onClick={() => setFocusZone('full')}
                >
                  Full Sheet
                </button>
                <button
                  type="button"
                  className={focusZone === 'top' ? 'active' : ''}
                  onClick={() => setFocusZone('top')}
                >
                  Loupe: Line 1
                </button>
                <button
                  type="button"
                  className={focusZone === 'middle' ? 'active' : ''}
                  onClick={() => setFocusZone('middle')}
                >
                  Loupe: Mid Page
                </button>
                <button
                  type="button"
                  className={focusZone === 'bottom' ? 'active' : ''}
                  onClick={() => setFocusZone('bottom')}
                >
                  Loupe: Bottom Drift
                </button>
              </div>
            </div>

            <button
              type="button"
              className={`btn btn-sm ${showOverlayGrid ? 'btn-ink' : ''}`}
              onClick={() => setShowOverlayGrid((v) => !v)}
            >
              <Crosshair size={14} /> {showOverlayGrid ? 'Crosshairs On' : 'Crosshairs Off'}
            </button>
          </div>

          <div
            className="preview-stage"
            style={{
              alignItems: focusZone === 'full' ? 'center' : 'flex-start',
              maxHeight: 740,
              overflow: 'auto'
            }}
          >
            <div
              style={{
                position: 'relative',
                width: `${sheetW}px`,
                height: focusZone === 'full' ? `${sheetH}px` : '580px',
                overflow: 'hidden',
                boxShadow: 'var(--shadow-sheet)',
                border: '0.5px solid rgba(0,0,0,0.16)',
                background: '#FFFFFF',
                flexShrink: 0
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: `${sheetW}px`,
                  height: `${sheetH}px`,
                  transform: `translateY(${viewportShiftY}px)`,
                  transition: 'transform 0.25s ease'
                }}
              >
                {/* Physical Unshifted Paper Ruling (monochrome wireframe preview) */}
                {paperPreset.ruled && (
                  <>
                    {Array.from({ length: linesPerPage + 2 }, (_, i) => {
                      const topPx = (paperPreset.marginTopMm + i * paperPreset.lineSpacingMm) * pxPerMm;
                      return (
                        <div
                          key={i}
                          style={{
                            position: 'absolute',
                            left: 0,
                            right: 0,
                            top: `${topPx}px`,
                            borderTop: `${Math.max(1, 0.26 * pxPerMm)}px solid #D1D1D6`
                          }}
                        />
                      );
                    })}
                    <div
                      style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        left: `${paperPreset.marginLeftMm * pxPerMm}px`,
                        borderLeft: `${Math.max(1, 0.36 * pxPerMm)}px solid #8E8E93`
                      }}
                    />
                    {paperPreset.doubleMargin && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          left: `${(paperPreset.marginLeftMm + 1.4) * pxPerMm}px`,
                          borderLeft: `${Math.max(1, 0.24 * pxPerMm)}px solid #AEAEB2`
                        }}
                      />
                    )}
                  </>
                )}

                {/* Printer Output Ink Overlay (moves live as user adjusts calibration!) */}
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    transformOrigin: 'top left',
                    transform: `translate(${calibration.offsetXMm * pxPerMm}px, ${calibration.offsetYMm * pxPerMm}px) scale(${calibration.scaleX / 100}, ${calibration.scaleY / 100}) rotate(${calibration.rotationDeg}deg)`
                  }}
                >
                  {showOverlayGrid && (
                    <>
                      {/* Margin Alignment Line & Crosshair */}
                      <div
                        style={{
                          position: 'absolute',
                          left: `${calibration.marginLeftMm * pxPerMm}px`,
                          top: `${Math.max(2, calibration.marginTopMm - 6) * pxPerMm}px`,
                          height: `${(calibration.paperHeightMm - calibration.marginTopMm - calibration.marginBottomMm + 8) * pxPerMm}px`,
                          borderLeft: '1.5px solid #111111'
                        }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          left: `${Math.max(4, calibration.marginLeftMm - 8) * pxPerMm}px`,
                          top: `${calibration.marginTopMm * pxPerMm}px`,
                          width: `${16 * pxPerMm}px`,
                          borderTop: '1.5px solid #111111'
                        }}
                      />

                      {/* 100mm Scale Bar */}
                      <div
                        style={{
                          position: 'absolute',
                          left: `${(calibration.marginLeftMm + 3) * pxPerMm}px`,
                          top: `${Math.max(8, calibration.marginTopMm - 11) * pxPerMm}px`,
                          width: `${100 * pxPerMm}px`,
                          height: `${2.5 * pxPerMm}px`,
                          borderBottom: '1.5px solid #111111',
                          borderLeft: '1.5px solid #111111',
                          borderRight: '1.5px solid #111111'
                        }}
                      >
                        <span
                          style={{
                            position: 'absolute',
                            right: 3,
                            top: -13,
                            fontFamily: 'var(--font-mono)',
                            fontSize: `${Math.max(8, 2.2 * pxPerMm)}px`,
                            color: '#111111',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          100 mm verification bar
                        </span>
                      </div>
                    </>
                  )}

                  {/* Baseline Test Lines */}
                  {checkLines.map((lineNum) => {
                    const yMm =
                      calibration.marginTopMm +
                      lineNum * calibration.lineSpacingMm +
                      (calibration.baselineShiftMm || 0);
                    return (
                      <React.Fragment key={lineNum}>
                        {showOverlayGrid && (
                          <div
                            style={{
                              position: 'absolute',
                              left: `${calibration.marginLeftMm * pxPerMm}px`,
                              top: `${yMm * pxPerMm}px`,
                              width: `${(calibration.paperWidthMm - calibration.marginLeftMm - calibration.marginRightMm) * pxPerMm}px`,
                              borderTop: '1px dashed rgba(17, 17, 17, 0.55)'
                            }}
                          />
                        )}
                        <div
                          style={{
                            position: 'absolute',
                            left: `${(calibration.marginLeftMm + 2.2) * pxPerMm}px`,
                            top: `${(yMm - 4.5) * pxPerMm}px`,
                            fontFamily: "'Kalam', cursive",
                            fontSize: `${4.5 * pxPerMm}px`,
                            color: '#111111',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          <OrganicText
                            text={`Line ${lineNum} — Baseline test: letters should rest smoothly on rule #${lineNum}.`}
                            lineIndex={lineNum}
                            pxPerMm={pxPerMm}
                          />
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CalibrationSlider({
  label,
  value,
  unit,
  min,
  max,
  step,
  onChange,
  onStep,
  stepDelta
}) {
  const formatted = value > 0 && (unit === 'mm' || unit === '°') && min < 0 ? `+${value}` : `${value}`;
  return (
    <div style={{ marginBottom: 11 }}>
      <div className="nudge-control" style={{ marginBottom: 4 }}>
        <span style={{ fontSize: '0.78rem', color: 'var(--handwriting)' }}>{label}</span>
        <div className="stepper-group">
          <button
            type="button"
            className="stepper-btn"
            aria-label={`Decrease ${label}`}
            onClick={() => onStep(-stepDelta)}
          >
            −
          </button>
          <span className="mono-val" style={{ minWidth: 54, textAlign: 'center' }}>
            {formatted}
            {unit}
          </span>
          <button
            type="button"
            className="stepper-btn"
            aria-label={`Increase ${label}`}
            onClick={() => onStep(stepDelta)}
          >
            +
          </button>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}
