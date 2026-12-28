# Sulat — Handwriting Font & Ruled Paper Note Studio

**Sulat** is a note productivity web application that turns your real handwriting into a usable TrueType (`.ttf`) font, parses photos of lecture slides or handouts into structured notes, and precision-prints your notes onto real physical yellow pad or pad paper.

## Features

- **Notes Studio**: Write or import lecture notes, choose built-in or custom handwriting fonts, tune organic handwriting variations (baseline jitter, letter tilt, ink pressure, word spacing), and print either **Ink Only** onto physical ruled pad paper or **Full Simulated Paper** for PDF/bond printing.
- **Handwriting Font Studio**:
  - Print the official 68-character A4 glyph template with 4 corner fiducial markers, fill it in by hand, and upload a scan/photo to auto-trace every letter.
  - Upload photos of existing handwritten notes — Sulat strips yellow paper tint and blue/red ruling lines, segments strokes, and lets you drag-crop any character directly into your font.
  - Sketch or refine any glyph on the built-in Draw Pad and export an installable `.ttf` font file.
- **Parsing Scanner**: Run in-browser OCR on photos of slides, handouts, or whiteboards, format into Lecture Notes, Concise Reviewer, Q&A Outline, or Verbatim text, and send directly to Notes Studio.
- **Printer Alignment Calibration**: Test-print a minimal-ink diagnostic calibration sheet onto real yellow pad or intermediate pad, dial in X/Y feed offsets, line ruling pitch, margins, roller X/Y scale, and tray skew in millimeters, and save per-printer profiles.

## Running Locally

```bash
npm install
npm run dev
```

To build and serve the production bundle:

```bash
npm run build
npm start
```
