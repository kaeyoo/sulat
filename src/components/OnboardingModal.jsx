import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowLeft,
  Check,
  PenTool,
  ScanLine,
  Crosshair,
  FileText,
  Printer,
  LogIn
} from 'lucide-react';
import { SulatLogo } from './SulatLogo.jsx';
import { PAPER_PRESET_LIST } from '../lib/paperPresets.js';

const ONBOARDING_PAPERS = PAPER_PRESET_LIST.filter((p) =>
  ['yellow_legal', 'yellow_letter', 'intermediate', 'crosswise', 'a4_ruled'].includes(p.id)
);

export function OnboardingModal({
  initialPaperPreset,
  user,
  onSignIn,
  onComplete,
  onSkip
}) {
  const [step, setStep] = useState(0);
  const [selectedPaper, setSelectedPaper] = useState(initialPaperPreset || 'yellow_legal');
  const [startPath, setStartPath] = useState('notes'); // 'notes' | 'fonts_template' | 'fonts_notes' | 'calibration'

  const totalSteps = 4;

  const handleFinish = () => {
    onComplete({
      paperPreset: selectedPaper,
      startPath
    });
  };

  return (
    <div className="onboarding-backdrop" role="dialog" aria-modal="true" aria-labelledby="onboarding-heading">
      <div className="onboarding-sheet">
        <div className="onboarding-topbar">
          <div className="onboarding-dots" aria-label={`Step ${step + 1} of ${totalSteps}`}>
            {Array.from({ length: totalSteps }, (_, i) => (
              <span key={i} className={`onboarding-dot ${i === step ? 'active' : ''}`} />
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onSkip}>
            Skip
          </button>
        </div>

        <div className="onboarding-body">
          {step === 0 && (
            <div>
              <div style={{ marginBottom: 16 }}>
                <SulatLogo size={48} />
              </div>
              <div className="onboarding-kicker">Welcome to Sulat</div>
              <h2 id="onboarding-heading" className="onboarding-title">
                Type your notes. Print them in your own handwriting.
              </h2>
              <p className="onboarding-desc">
                Built for calm, distraction-free study sessions. Turn your real handwriting into a font, scan lecture handouts, and align-print cleanly onto real pad paper.
              </p>

              <div className="onboarding-pillars">
                <div className="onboarding-pillar">
                  <PenTool size={18} color="#111111" />
                  <div className="onboarding-pillar-title">Your Handwriting</div>
                  <div className="onboarding-pillar-desc">
                    Scan a template or past notes into a real .ttf font.
                  </div>
                </div>
                <div className="onboarding-pillar">
                  <ScanLine size={18} color="#111111" />
                  <div className="onboarding-pillar-title">Parsing Scanner</div>
                  <div className="onboarding-pillar-desc">
                    Turn slide photos &amp; handouts into neat pad-ready notes.
                  </div>
                </div>
                <div className="onboarding-pillar">
                  <Crosshair size={18} color="#111111" />
                  <div className="onboarding-pillar-title">Pad Calibration</div>
                  <div className="onboarding-pillar-desc">
                    Dial in exact millimeter alignment for real yellow pad.
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <div className="onboarding-kicker">Step 2 of 4 • Paper Format</div>
              <h2 id="onboarding-heading" className="onboarding-title">
                Which pad paper do you write on most?
              </h2>
              <p className="onboarding-desc">
                Sulat pre-configures physical page dimensions, ruling pitch, and margin rules to match your real sheets. You can switch anytime.
              </p>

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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span className="onboarding-option-icon">
                          <FileText size={16} />
                        </span>
                        <div>
                          <div className="onboarding-option-title">{paper.name}</div>
                          <div className="onboarding-option-sub">
                            {paper.sizeLabel} • {paper.lineSpacingMm} mm line spacing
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
            </div>
          )}

          {step === 2 && (
            <div>
              <div className="onboarding-kicker">Step 3 of 4 • Starting Workspace</div>
              <h2 id="onboarding-heading" className="onboarding-title">
                How would you like to begin?
              </h2>
              <p className="onboarding-desc">
                Choose your first workspace. Every tool stays one tap away in the top bar.
              </p>

              <div className="onboarding-list">
                {[
                  {
                    id: 'notes',
                    icon: FileText,
                    title: 'Start Writing in Notes Studio',
                    sub: 'Jump straight into typing notes with realistic starter handwriting.'
                  },
                  {
                    id: 'fonts_template',
                    icon: PenTool,
                    title: 'Print & Upload a Handwriting Template',
                    sub: 'Fill out the 68-character Sulat sheet to compile your custom .ttf font.'
                  },
                  {
                    id: 'fonts_notes',
                    icon: ScanLine,
                    title: 'Extract Font from Past Handwritten Notes',
                    sub: 'Upload a photo of your existing pad notes to crop letters into a font.'
                  },
                  {
                    id: 'calibration',
                    icon: Crosshair,
                    title: 'Calibrate My Printer First',
                    sub: 'Test-print an alignment grid onto physical yellow pad or pad paper.'
                  }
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span className="onboarding-option-icon">
                          <Icon size={16} />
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
              <div className="onboarding-kicker">Step 4 of 4 • Print &amp; Sync Ready</div>
              <h2 id="onboarding-heading" className="onboarding-title">
                One quick tip for real pad printing
              </h2>
              <p className="onboarding-desc">
                When printing onto physical yellow pad or intermediate pad, always set your printer dialog to <strong>100% (Actual Size)</strong> and disable <em>Fit to Page</em> so your calibration stays millimeter-accurate.
              </p>

              <div className="onboarding-list" style={{ marginBottom: 14 }}>
                <div className="onboarding-option" style={{ cursor: 'default' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="onboarding-option-icon">
                      <Printer size={16} />
                    </span>
                    <div>
                      <div className="onboarding-option-title">Ink-Only Physical Pad Mode</div>
                      <div className="onboarding-option-sub">
                        Hides digital lines automatically so only your handwriting lands on real paper.
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {!user ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-grouped)',
                    border: '0.5px solid var(--separator-strong)'
                  }}
                >
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>Sync across devices (optional)</div>
                    <div className="helper-note">Save your custom fonts, notes, and printer profiles.</div>
                  </div>
                  <button type="button" className="btn btn-sm btn-primary" onClick={onSignIn}>
                    <LogIn size={13} /> Sign in with Google
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-grouped)',
                    fontSize: '0.83rem',
                    fontWeight: 500
                  }}
                >
                  <Check size={15} /> Signed in as {user.displayName || user.email}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="onboarding-footer">
          {step > 0 ? (
            <button type="button" className="btn btn-ghost" onClick={() => setStep((s) => s - 1)}>
              <ArrowLeft size={14} /> Back
            </button>
          ) : (
            <span className="helper-note">Monochrome Edition</span>
          )}

          {step < totalSteps - 1 ? (
            <button
              id="btn-onboarding-next"
              type="button"
              className="btn btn-primary"
              onClick={() => setStep((s) => s + 1)}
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
              Enter Sulat <ArrowRight size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
