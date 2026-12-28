import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowLeft,
  Check,
  PenTool,
  ScanLine,
  Crosshair,
  FileText,
  Printer,
  LogIn,
  Download,
  Eraser
} from 'lucide-react';
import { SulatLogo } from './SulatLogo.jsx';
import { PAPER_PRESET_LIST, PAPER_PRESETS } from '../lib/paperPresets.js';

const ONBOARDING_PAPERS = PAPER_PRESET_LIST.filter((p) =>
  ['yellow_legal', 'yellow_letter', 'intermediate', 'crosswise', 'a4_ruled'].includes(p.id)
);

export function OnboardingModal({
  initialPaperPreset,
  user,
  canInstallPwa,
  onInstallPwa,
  onSignIn,
  onComplete,
  onSkip
}) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState('forward');
  const [selectedPaper, setSelectedPaper] = useState(initialPaperPreset || 'yellow_legal');
  const [startPath, setStartPath] = useState('notes');
  const [sampleText, setSampleText] = useState('Write naturally on every line.');

  // Interactive mini-sketch pad inside Step 2
  const miniCanvasRef = useRef(null);
  const [miniDrawing, setMiniDrawing] = useState(false);
  const [miniHasStroke, setMiniHasStroke] = useState(false);

  const totalSteps = 4;
  const activePaperSpec = PAPER_PRESETS[selectedPaper] || PAPER_PRESETS.yellow_legal;

  const goStep = (nextStep) => {
    setDirection(nextStep >= step ? 'forward' : 'back');
    setStep(nextStep);
  };

  const handleFinish = () => {
    onComplete({
      paperPreset: selectedPaper,
      startPath
    });
  };

  const getMiniPos = (e) => {
    const rect = miniCanvasRef.current.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return [
      ((cx - rect.left) / rect.width) * miniCanvasRef.current.width,
      ((cy - rect.top) / rect.height) * miniCanvasRef.current.height
    ];
  };

  const startMiniStroke = (e) => {
    e.preventDefault();
    const ctx = miniCanvasRef.current.getContext('2d');
    const [x, y] = getMiniPos(e);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setMiniDrawing(true);
    setMiniHasStroke(true);
  };

  const moveMiniStroke = (e) => {
    if (!miniDrawing) return;
    e.preventDefault();
    const ctx = miniCanvasRef.current.getContext('2d');
    const [x, y] = getMiniPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endMiniStroke = () => {
    setMiniDrawing(false);
  };

  const clearMiniCanvas = () => {
    const c = miniCanvasRef.current;
    if (!c) return;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    setMiniHasStroke(false);
  };

  return (
    <div
      className="ios-onboarding-screen"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-heading"
    >
      <div className="ios-onboarding-card">
        {/* Top Progress Header */}
        <div className="ios-onboarding-header">
          <div className="onboarding-dots" aria-label={`Step ${step + 1} of ${totalSteps}`}>
            {Array.from({ length: totalSteps }, (_, i) => (
              <span
                key={i}
                className={`onboarding-dot ${i === step ? 'active' : i < step ? 'passed' : ''}`}
              />
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onSkip}>
            Skip
          </button>
        </div>

        {/* Animated Step Stage */}
        <div
          key={step}
          className={`ios-onboarding-stage ${direction === 'forward' ? 'slide-forward' : 'slide-back'}`}
        >
          {step === 0 && (
            <div className="ios-ob-hero">
              <div className="ios-ob-icon-badge">
                <SulatLogo size={64} />
              </div>
              <div className="onboarding-kicker">Welcome to Sulat</div>
              <h2 id="onboarding-heading" className="ios-ob-title">
                Your handwriting, ready for real paper.
              </h2>
              <p className="ios-ob-desc">
                Write, sketch, and annotate directly on ruled sheets, turn your handwriting into a real font, and align-print onto physical yellow pad.
              </p>

              <div className="ios-ob-feature-list">
                <div className="ios-ob-feature-row" style={{ animationDelay: '60ms' }}>
                  <span className="ios-ob-feature-icon">
                    <PenTool size={17} />
                  </span>
                  <div>
                    <div className="ios-ob-feature-title">Editable Paper &amp; Freehand Sketching</div>
                    <div className="ios-ob-feature-sub">
                      Type directly on ruled lines or draw diagrams, arrows, and callouts like Excalidraw.
                    </div>
                  </div>
                </div>
                <div className="ios-ob-feature-row" style={{ animationDelay: '130ms' }}>
                  <span className="ios-ob-feature-icon">
                    <ScanLine size={17} />
                  </span>
                  <div>
                    <div className="ios-ob-feature-title">Handwriting-to-Font &amp; Lecture Scanner</div>
                    <div className="ios-ob-feature-sub">
                      Scan your glyph template or past notes into a real .ttf font and parse handouts in seconds.
                    </div>
                  </div>
                </div>
                <div className="ios-ob-feature-row" style={{ animationDelay: '200ms' }}>
                  <span className="ios-ob-feature-icon">
                    <Crosshair size={17} />
                  </span>
                  <div>
                    <div className="ios-ob-feature-title">Millimeter Printer Calibration</div>
                    <div className="ios-ob-feature-sub">
                      Test-print onto physical yellow pad or intermediate pad so every line sits cleanly on the rules.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <div className="onboarding-kicker">Step 2 of 4 • Physical Pad Size</div>
              <h2 id="onboarding-heading" className="ios-ob-title">
                Pick your go-to paper pad
              </h2>
              <p className="ios-ob-desc">
                We match real-world dimensions, ruling pitch, and margins automatically.
              </p>

              <div className="ios-ob-paper-split">
                <div className="onboarding-list">
                  {ONBOARDING_PAPERS.map((paper) => {
                    const isSel = selectedPaper === paper.id;
                    return (
                      <button
                        key={paper.id}
                        type="button"
                        className={`onboarding-option ${isSel ? 'selected' : ''}`}
                        onClick={() => setSelectedPaper(paper.id)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                          <span className="onboarding-option-icon">
                            <FileText size={15} />
                          </span>
                          <div>
                            <div className="onboarding-option-title">{paper.name}</div>
                            <div className="onboarding-option-sub">
                              {paper.sizeLabel} • {paper.lineSpacingMm} mm
                            </div>
                          </div>
                        </div>
                        <span className="onboarding-check">
                          {isSel && <Check size={13} strokeWidth={2.8} />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Live Morphing Miniature Paper Preview */}
                <div className="ios-ob-mini-sheet-stage">
                  <div
                    className="ios-ob-mini-sheet"
                    style={{
                      aspectRatio: `${activePaperSpec.paperWidthMm} / ${activePaperSpec.paperHeightMm}`
                    }}
                  >
                    <div
                      className="ios-ob-mini-margin"
                      style={{ left: `${(activePaperSpec.marginLeftMm / activePaperSpec.paperWidthMm) * 100}%` }}
                    />
                    <div className="ios-ob-mini-lines">
                      {Array.from({ length: 10 }, (_, idx) => (
                        <div key={idx} className="ios-ob-mini-line" />
                      ))}
                    </div>
                    <div className="ios-ob-mini-badge">
                      {activePaperSpec.paperWidthMm} × {activePaperSpec.paperHeightMm} mm
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="onboarding-kicker">Step 3 of 4 • Try Interactive Paper</div>
              <h2 id="onboarding-heading" className="ios-ob-title">
                Type or sketch right on the sheet
              </h2>
              <p className="ios-ob-desc">
                Test the interactive paper below—type a line and draw a quick underline or diagram, then choose your starting workspace.
              </p>

              {/* Live Interactive Mini Paper Sandbox */}
              <div className="ios-ob-sandbox">
                <div className="ios-ob-sandbox-header">
                  <span className="mono-val">Interactive Paper Sandbox</span>
                  {miniHasStroke && (
                    <button type="button" className="btn btn-ghost btn-xs" onClick={clearMiniCanvas}>
                      <Eraser size={12} /> Clear Ink
                    </button>
                  )}
                </div>
                <div className="ios-ob-sandbox-paper">
                  <input
                    className="ios-ob-sandbox-input"
                    value={sampleText}
                    maxLength={60}
                    onChange={(e) => setSampleText(e.target.value)}
                    aria-label="Try typing handwritten text"
                  />
                  <canvas
                    ref={miniCanvasRef}
                    width={480}
                    height={92}
                    className="ios-ob-sandbox-canvas"
                    onMouseDown={startMiniStroke}
                    onMouseMove={moveMiniStroke}
                    onMouseUp={endMiniStroke}
                    onMouseLeave={endMiniStroke}
                    onTouchStart={startMiniStroke}
                    onTouchMove={moveMiniStroke}
                    onTouchEnd={endMiniStroke}
                  />
                  {!miniHasStroke && (
                    <span className="ios-ob-sandbox-hint">Draw a quick sketch or underline here →</span>
                  )}
                </div>
              </div>

              <div className="onboarding-list" style={{ marginTop: 14 }}>
                {[
                  { id: 'notes', icon: FileText, title: 'Open Editable Notes Studio', sub: 'Type, sketch, adjust margins & print' },
                  { id: 'fonts_template', icon: PenTool, title: 'Create My Handwriting Font', sub: 'Print template or upload past notes' },
                  { id: 'calibration', icon: Crosshair, title: 'Calibrate Printer Alignment', sub: 'Align text onto real yellow pad' }
                ].map((opt) => {
                  const Icon = opt.icon;
                  const isSel = startPath === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`onboarding-option ${isSel ? 'selected' : ''}`}
                      onClick={() => setStartPath(opt.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                        <span className="onboarding-option-icon">
                          <Icon size={15} />
                        </span>
                        <div>
                          <div className="onboarding-option-title">{opt.title}</div>
                          <div className="onboarding-option-sub">{opt.sub}</div>
                        </div>
                      </div>
                      <span className="onboarding-check">
                        {isSel && <Check size={13} strokeWidth={2.8} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <div className="onboarding-kicker">Step 4 of 4 • Print, Sync &amp; Install</div>
              <h2 id="onboarding-heading" className="ios-ob-title">
                Ready for real physical pad printing
              </h2>
              <p className="ios-ob-desc">
                Set your printer dialog to <strong>100% Actual Size</strong> (disable <em>Fit to Page</em>) so Ink-Only mode lands accurately on physical yellow pad lines.
              </p>

              {/* Animated Alignment Demonstration */}
              <div className="ios-ob-align-demo" aria-hidden="true">
                <div className="ios-ob-align-rule" />
                <div className="ios-ob-align-text">The quick brown fox aligns on Line 1.</div>
                <div className="ios-ob-align-rule" />
              </div>

              <div className="ios-ob-action-cards">
                {!user ? (
                  <div className="ios-ob-action-row">
                    <div>
                      <div className="ios-ob-feature-title">Sync Notes, Fonts &amp; Profiles</div>
                      <div className="ios-ob-feature-sub">Optional Google Sign-In keeps your workspace synced.</div>
                    </div>
                    <button type="button" className="btn btn-sm btn-primary" onClick={onSignIn}>
                      <LogIn size={13} /> Sign in
                    </button>
                  </div>
                ) : (
                  <div className="ios-ob-action-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', fontWeight: 600 }}>
                      <Check size={15} /> Signed in as {user.displayName || user.email}
                    </div>
                  </div>
                )}

                <div className="ios-ob-action-row">
                  <div>
                    <div className="ios-ob-feature-title">Install Sulat as an App</div>
                    <div className="ios-ob-feature-sub">
                      {canInstallPwa
                        ? 'Install directly to your desktop or home screen for instant launch.'
                        : 'Use Share → Add to Home Screen on iOS or the Install button in Chrome/Edge.'}
                    </div>
                  </div>
                  {canInstallPwa ? (
                    <button type="button" className="btn btn-sm" onClick={onInstallPwa}>
                      <Download size={13} /> Install App
                    </button>
                  ) : (
                    <span className="mono-val">PWA Ready</span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Navigation Bar */}
        <div className="ios-onboarding-footer">
          {step > 0 ? (
            <button type="button" className="btn btn-ghost" onClick={() => goStep(step - 1)}>
              <ArrowLeft size={14} /> Back
            </button>
          ) : (
            <span className="mono-val">Sulat v2 • Monochrome</span>
          )}

          {step < totalSteps - 1 ? (
            <button
              id="btn-onboarding-next"
              type="button"
              className="btn btn-primary"
              onClick={() => goStep(step + 1)}
            >
              Continue <ArrowRight size={14} />
            </button>
          ) : (
            <button
              id="btn-onboarding-finish"
              type="button"
              className="btn btn-primary"
              onClick={handleFinish}
            >
              Get Started <ArrowRight size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
