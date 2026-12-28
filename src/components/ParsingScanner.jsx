import React, { useState } from 'react';
import {
  ScanLine,
  Upload,
  FileText,
  Sparkles,
  ArrowRight,
  Save,
  Trash2,
  ClipboardCheck,
  AlertCircle
} from 'lucide-react';
import {
  runNoteOcr,
  formatParsedNote,
  countWords,
  SAMPLE_SCAN_TEXT
} from '../lib/noteParser.js';
import { validateScannerFile, validateScan } from '../lib/validation.js';

const PARSE_MODES = [
  { id: 'lecture', label: 'Lecture Notes', desc: 'Clean numbered headings & pad-ready bullets' },
  { id: 'summary', label: 'Concise Reviewer', desc: 'Key points condensed for fast writing' },
  { id: 'qa', label: 'Q&A Outline', desc: 'Question-and-answer study format' },
  { id: 'verbatim', label: 'Verbatim', desc: 'Cleaned exact text without restructuring' }
];

export function ParsingScanner({
  savedScans,
  onSaveScan,
  onDeleteScan,
  onSendToNotes,
  savingScan,
  onNotify
}) {
  const [title, setTitle] = useState('Cellular Respiration — Lecture Notes');
  const [mode, setMode] = useState('lecture');
  const [rawText, setRawText] = useState('');
  const [parsedText, setParsedText] = useState('');
  const [imagePreview, setImagePreview] = useState(null);
  const [ocrState, setOcrState] = useState({ running: false, status: '', progress: 0, confidence: null });

  const parsedWordCount = countWords(parsedText);
  const scanValidation = validateScan({
    title,
    rawText: rawText || parsedText,
    parsedText,
    wordCount: parsedWordCount
  });

  const handleFileUpload = async (file) => {
    if (!file) return;
    const fileErr = validateScannerFile(file);
    if (fileErr) {
      onNotify(fileErr, true);
      return;
    }

    const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 140);
    setTitle(baseTitle || 'Scanned Note');

    if (file.type.startsWith('text/') || /\.(txt|md)$/i.test(file.name)) {
      const text = (await file.text()).slice(0, 25000);
      setImagePreview(null);
      setRawText(text);
      const formatted = formatParsedNote(text, mode, baseTitle);
      setParsedText(formatted);
      onNotify(`Loaded text file (${countWords(formatted)} words parsed).`);
      return;
    }

    if (file.type.startsWith('image/')) {
      const previewUrl = URL.createObjectURL(file);
      setImagePreview(previewUrl);
      setOcrState({ running: true, status: 'Preparing image…', progress: 5, confidence: null });

      try {
        const result = await runNoteOcr(file, (prog) => {
          setOcrState((prev) => ({ ...prev, ...prog, running: true }));
        });
        if (!result.rawText.trim()) {
          setOcrState({ running: false, status: 'No text detected', progress: 100, confidence: 0 });
          onNotify('No readable text detected in this photo. Try a sharper, brighter shot.', true);
          return;
        }
        setRawText(result.rawText.slice(0, 25000));
        const formatted = formatParsedNote(result.rawText, mode, baseTitle).slice(0, 25000);
        setParsedText(formatted);
        setOcrState({
          running: false,
          status: 'Completed',
          progress: 100,
          confidence: result.confidence
        });
        onNotify(
          `Parsed ${countWords(formatted)} words from image (${result.confidence}% OCR confidence).`
        );
      } catch (err) {
        setOcrState({ running: false, status: 'OCR failed', progress: 0, confidence: null });
        onNotify(`Could not scan image: ${err.message}`, true);
      }
    }
  };

  const handleApplyParse = (nextMode = mode, sourceText = rawText) => {
    setMode(nextMode);
    if (!sourceText.trim()) return;
    const formatted = formatParsedNote(sourceText, nextMode, title);
    setParsedText(formatted);
  };

  const handleLoadSample = () => {
    const sampleTitle = 'Cellular Respiration & ATP Production';
    setTitle(sampleTitle);
    setImagePreview(null);
    setRawText(SAMPLE_SCAN_TEXT);
    setParsedText(formatParsedNote(SAMPLE_SCAN_TEXT, mode, sampleTitle));
    onNotify('Loaded sample handout text and parsed into pad-ready notes.');
  };

  const handleSaveCurrentScan = async () => {
    if (!scanValidation.valid) {
      onNotify(scanValidation.firstError, true);
      return;
    }
    await onSaveScan({
      title: title.trim(),
      mode,
      rawText: rawText || parsedText,
      parsedText,
      wordCount: parsedWordCount
    });
  };

  const estYellowPadPages = Math.max(1, Math.ceil(parsedWordCount / 185));

  return (
    <div>
      <div className="workspace-header">
        <div>
          <h1 className="workspace-title">Parsing Scanner</h1>
          <p className="workspace-subtitle">
            Upload photos of lecture slides, printed handouts, whiteboards, or messy notes — extract, structure, and send straight to pad paper in your handwriting.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={handleLoadSample}>
            <Sparkles size={15} /> Sample Handout
          </button>
          <button
            id="btn-save-scan"
            type="button"
            className="btn btn-primary"
            disabled={savingScan || !scanValidation.valid}
            onClick={handleSaveCurrentScan}
          >
            <Save size={15} /> {savingScan ? 'Saving…' : 'Save Scan'}
          </button>
          <button
            id="btn-send-to-notes"
            type="button"
            className="btn btn-primary"
            disabled={!parsedText.trim()}
            onClick={() => onSendToNotes({ title: title.trim() || 'Scanned Lecture Notes', content: parsedText })}
          >
            Send to Notes Studio <ArrowRight size={15} />
          </button>
        </div>
      </div>

      {!scanValidation.valid && (title.trim() === '' || scanValidation.errors.wordCount || scanValidation.errors.parsedText && parsedText.length > 0) && (
        <div className="validation-banner" role="alert">
          <AlertCircle size={15} />
          <span>{scanValidation.firstError}</span>
        </div>
      )}

      <div className="scanner-layout">
        {/* Left Upload, Mode & History */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="folio-card">
            <div className="folio-section">
              <div className="section-label">
                <span>1. Scan Source Page or Text</span>
                {ocrState.confidence !== null && (
                  <span className="mono-val">{ocrState.confidence}% confidence</span>
                )}
              </div>

              <label className="upload-dropzone" htmlFor="scanner-file-input" style={{ display: 'block', marginBottom: 12 }}>
                <Upload size={22} color="var(--ink)" />
                <div style={{ fontWeight: 600, fontSize: '0.88rem', marginTop: 6, color: 'var(--ink)' }}>
                  {ocrState.running ? ocrState.status : 'Upload Slide Photo, Handout, or Text File'}
                </div>
                <div className="helper-note">PNG, JPG, WEBP (built-in OCR) or .TXT / .MD</div>
                <input
                  id="scanner-file-input"
                  type="file"
                  accept="image/*,.txt,.md"
                  style={{ display: 'none' }}
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                />
              </label>

              {ocrState.running && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: 4 }}>
                    <span>{ocrState.status}</span>
                    <span className="mono-val">{ocrState.progress}%</span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${ocrState.progress}%` }} />
                  </div>
                </div>
              )}

              {imagePreview && (
                <div style={{ marginBottom: 12 }}>
                  <img
                    src={imagePreview}
                    alt="Scanned page preview"
                    style={{
                      width: '100%',
                      maxHeight: 200,
                      objectFit: 'contain',
                      borderRadius: 6,
                      border: '1px solid var(--linen-stone)',
                      background: '#fff'
                    }}
                  />
                </div>
              )}

              <div className="field" style={{ marginBottom: 10 }}>
                <label htmlFor="scan-title">Document Title</label>
                <input
                  id="scan-title"
                  className="input"
                  value={title}
                  maxLength={140}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="scan-raw">Raw Extracted / Pasted Source Text</label>
                <textarea
                  id="scan-raw"
                  className="textarea"
                  rows={6}
                  value={rawText}
                  maxLength={25000}
                  placeholder="Upload a photo above to OCR automatically, or paste your professor's syllabus / handout text here…"
                  onChange={(e) => {
                    setRawText(e.target.value);
                    setParsedText(formatParsedNote(e.target.value, mode, title));
                  }}
                />
              </div>
            </div>

            <div className="folio-section">
              <div className="section-label">
                <span>2. Parsing Style</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {PARSE_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`saved-item ${mode === m.id ? 'active' : ''}`}
                    style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
                    onClick={() => handleApplyParse(m.id)}
                  >
                    <span className="saved-item-title">{m.label}</span>
                    <span className="saved-item-meta">{m.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Saved Scan History */}
          <div className="folio-card">
            <div className="folio-section">
              <div className="section-label">
                <span>Saved Scans ({savedScans.length})</span>
              </div>
              {savedScans.length === 0 ? (
                <p className="helper-note" style={{ margin: 0 }}>
                  Saved scans appear here so you can reformat or reprint lecture notes anytime.
                </p>
              ) : (
                <div className="saved-list">
                  {savedScans.map((s) => (
                    <div
                      key={s.id}
                      className="saved-item"
                      onClick={() => {
                        setTitle(s.title);
                        setMode(s.mode);
                        setRawText(s.rawText);
                        setParsedText(s.parsedText);
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="saved-item-title">{s.title}</div>
                        <div className="saved-item-meta">
                          {s.mode} • {s.wordCount} words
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
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Parsed Pad-Ready Output */}
        <div className="folio-card">
          <div className="folio-section">
            <div className="section-label">
              <span>
                <ScanLine size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                Parsed Pad-Ready Output
              </span>
              <span className="mono-val">
                {parsedWordCount} words • ~{estYellowPadPages}{' '}
                {estYellowPadPages === 1 ? 'yellow pad page' : 'yellow pad pages'}
              </span>
            </div>

            <textarea
              id="scan-parsed-output"
              className="textarea"
              rows={20}
              style={{
                fontFamily: "'Kalam', cursive",
                fontSize: '1.05rem',
                background: '#FAFAFA',
                lineHeight: 1.7,
                padding: '16px 18px'
              }}
              value={parsedText}
              maxLength={25000}
              placeholder="Your structured, handwriting-ready lecture notes will appear here…"
              onChange={(e) => setParsedText(e.target.value)}
            />

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginTop: 12,
                flexWrap: 'wrap'
              }}
            >
              <span className="helper-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ClipboardCheck size={14} color="#111111" />
                Edit any wording directly before transferring to Notes Studio.
              </span>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!parsedText.trim()}
                onClick={() => onSendToNotes({ title, content: parsedText })}
              >
                <FileText size={15} /> Open in Notes Studio
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
