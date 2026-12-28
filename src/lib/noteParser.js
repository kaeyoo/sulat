import { createWorker, PSM } from 'tesseract.js';
import { preprocessPageForOcr } from './handwritingPreprocess.js';

const TESSERACT_BEST_LANG_PATH =
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int';
const OCR_CHAR_BLACKLIST = '£€¥¢§©®™¦~^\\`{}[]«»<>¬°±µ¶|';

let trocrPipelinePromise = null;

/**
 * Lazy-load and cache Microsoft TrOCR (handwriting-trained Vision Transformer)
 * entirely in the browser via ONNX WebAssembly — zero API key required.
 */
async function getHandwritingPipeline(onProgress) {
  if (!trocrPipelinePromise) {
    trocrPipelinePromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowLocalModels = false;
      env.useBrowserCache = true;
      if (env.backends?.onnx?.wasm) {
        env.backends.onnx.wasm.numThreads = 1;
      }

      return pipeline('image-to-text', 'Xenova/trocr-small-handwritten', {
        dtype: 'q8',
        progress_callback: (info) => {
          if (!info) return;
          if (info.status === 'progress' && typeof info.progress === 'number') {
            const pct = Math.min(28, Math.max(8, Math.round(8 + (info.progress / 100) * 20)));
            onProgress?.({
              status: `Loading Handwriting AI (${Math.round(info.progress)}%)…`,
              progress: pct
            });
          } else if (info.status === 'initiate') {
            onProgress?.({ status: 'Loading Handwriting AI model…', progress: 10 });
          }
        }
      });
    })().catch((err) => {
      trocrPipelinePromise = null;
      throw err;
    });
  }
  return trocrPipelinePromise;
}

/**
 * Clean a single decoded TrOCR chunk: remove repetitive hallucination loops
 * and stray IAM-style punctuation artifacts while preserving genuine punctuation.
 */
function sanitizeTrocrChunk(raw, isLastChunkInLine) {
  let s = (raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s'"`.,;:|\\/_-]+(?=[A-Za-z0-9(])/, (m) => (m.includes('(') ? '(' : ''))
    .trim();

  // Strip degenerate repetition loops (e.g. "the the the the" or "1 1 1 1")
  s = s.replace(/\b(\w+)(?:\s+\1){3,}\b/gi, '$1');

  // TrOCR often appends a stray period on mid-line chunks; trim if mid-line
  if (!isLastChunkInLine && s.endsWith('.') && !/\b(?:Mr|Mrs|Ms|Dr|No|St|Jr|Sr|vs|etc|Fig|Eq)\.$/i.test(s)) {
    s = s.slice(0, -1).trim();
  }

  // Drop lone noise characters from tiny paper smudges
  if (s.length === 1 && !/^[A-Za-z0-9]$/.test(s)) return '';
  if (/^[.\-_,;:'"`~*#]+$/.test(s)) return '';
  return s;
}

/**
 * Re-order segmented lines so contiguous 2-column blocks read down Column 1
 * and then down Column 2 (natural reading order for study notes).
 */
function assembleDecodedLines(decodedEntries) {
  const out = [];
  let i = 0;

  while (i < decodedEntries.length) {
    const entry = decodedEntries[i];
    if (!entry.isTwoColumn) {
      if (entry.text) out.push(entry.text);
      i++;
      continue;
    }

    // Collect contiguous 2-column rows
    const leftCol = [];
    const rightCol = [];
    while (i < decodedEntries.length && decodedEntries[i].isTwoColumn) {
      const cur = decodedEntries[i];
      if (cur.text) {
        if (cur.column === 0) leftCol.push(cur.text);
        else rightCol.push(cur.text);
      }
      i++;
    }
    if (leftCol.length) out.push(...leftCol);
    if (leftCol.length && rightCol.length) out.push('');
    if (rightCol.length) out.push(...rightCol);
  }

  return cleanOcrArtifacts(out.join('\n'));
}

/**
 * Compute an honest capture-quality percentage for neural handwriting recognition
 * based on ink-line capture rate and word-level lexical cleanliness.
 */
function estimateHandwritingCaptureScore(text, decodedLineCount, totalDetectedLines) {
  const words = (text || '')
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
    .filter(Boolean);

  if (words.length === 0 || totalDetectedLines === 0) return 0;

  let cleanWords = 0;
  for (const w of words) {
    // Valid readable word: letters/hyphens/apostrophes, pure number, or common alphanumeric code
    const isCleanAlpha = /^[A-Za-z][A-Za-z'-]*$/.test(w);
    const isNumber = /^\d+(?:[.,:/-]\d+)*%?$/.test(w);
    const hasWeirdMidCaps = /[a-z][A-Z][a-z]/.test(w);
    if ((isCleanAlpha && !hasWeirdMidCaps) || isNumber) {
      cleanWords++;
    }
  }

  const wordCoherence = cleanWords / words.length;
  const lineCoverage = Math.min(1, decodedLineCount / Math.max(1, totalDetectedLines));
  const blended = wordCoherence * 0.65 + lineCoverage * 0.35;
  return Math.max(15, Math.min(98, Math.round(blended * 100)));
}

/**
 * Upgraded Tesseract 4.0.0_best_int recognition on cleaned, deskewed, line-removed canvas.
 */
async function runUpgradedTesseract(prep, onProgress, baseProgress = 20) {
  onProgress?.({ status: 'Loading high-accuracy OCR engine…', progress: baseProgress });
  const worker = await createWorker('eng', 1, {
    langPath: TESSERACT_BEST_LANG_PATH,
    logger: (m) => {
      if (m.status === 'recognizing text') {
        const span = 95 - baseProgress;
        onProgress?.({
          status: 'Reading text from page…',
          progress: Math.round(baseProgress + (m.progress || 0) * span)
        });
      }
    }
  });

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      user_defined_dpi: '300',
      preserve_interword_spaces: '1',
      tessedit_char_blacklist: OCR_CHAR_BLACKLIST
    });

    const fullResult = await worker.recognize(prep.cleanedDataUrl);
    const fullText = cleanOcrArtifacts(fullResult?.data?.text || '');
    const fullConf = Math.round(fullResult?.data?.confidence || 0);

    // If full-page confidence is low and we have clean segmented lines, retry line-by-line
    if (fullConf < 68 && prep.lines.length >= 2 && prep.lines.length <= 45) {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_LINE,
        user_defined_dpi: '300',
        tessedit_char_blacklist: OCR_CHAR_BLACKLIST
      });

      const decodedEntries = [];
      let confSum = 0;
      let confCount = 0;

      for (let i = 0; i < prep.lines.length; i++) {
        const line = prep.lines[i];
        const parts = [];
        for (const ch of line.chunks) {
          const r = await worker.recognize(ch.dataUrl);
          const t = (r?.data?.text || '').replace(/\s+/g, ' ').trim();
          const c = r?.data?.confidence || 0;
          if (t && c >= 22) {
            parts.push(t);
            confSum += c;
            confCount++;
          }
        }
        decodedEntries.push({
          isTwoColumn: line.isTwoColumn,
          column: line.column,
          text: parts.join(' ').trim()
        });
        onProgress?.({
          status: `Refining line ${i + 1} of ${prep.lines.length}…`,
          progress: Math.round(55 + ((i + 1) / prep.lines.length) * 40),
          partialText: assembleDecodedLines(decodedEntries)
        });
      }

      const lineText = assembleDecodedLines(decodedEntries);
      const lineConf = confCount > 0 ? Math.round(confSum / confCount) : 0;
      if (lineText && (lineConf >= fullConf || lineText.length > fullText.length * 1.15)) {
        return {
          rawText: lineText,
          confidence: lineConf,
          engine: 'tesseract-line'
        };
      }
    }

    return {
      rawText: fullText,
      confidence: fullConf,
      engine: 'tesseract-best'
    };
  } finally {
    await worker.terminate();
  }
}

/**
 * Run in-browser OCR with dedicated Handwriting AI (Microsoft TrOCR) + line segmentation,
 * or Fast Printed OCR (Upgraded Tesseract 4.0.0_best_int).
 *
 * @param {File|string} fileOrUrl
 * @param {(p: {status: string, progress: number, partialText?: string}) => void} onProgress
 * @param {{ mode?: 'handwriting' | 'printed' | 'auto' }} options
 */
export async function runNoteOcr(fileOrUrl, onProgress, options = {}) {
  const mode = options.mode || 'handwriting';

  onProgress?.({
    status: 'Cleaning ruled lines, deskewing & detecting handwriting lines…',
    progress: 5
  });
  const prep = await preprocessPageForOcr(fileOrUrl);

  // Fast printed path (typed handouts, textbook scans, crisp slides)
  if (mode === 'printed') {
    const res = await runUpgradedTesseract(prep, onProgress, 18);
    onProgress?.({ status: 'Done', progress: 100 });
    return res;
  }

  // Dedicated Neural Handwriting AI path (Microsoft TrOCR-small-handwritten)
  if (prep.lines.length > 0) {
    try {
      const ocrPipe = await getHandwritingPipeline(onProgress);

      const totalChunks = prep.lines.reduce((acc, l) => acc + l.chunks.length, 0);
      let doneChunks = 0;
      let decodedLinesCount = 0;
      const decodedEntries = [];

      for (let li = 0; li < prep.lines.length; li++) {
        const line = prep.lines[li];
        const parts = [];

        for (let ci = 0; ci < line.chunks.length; ci++) {
          const ch = line.chunks[ci];
          const isLast = ci === line.chunks.length - 1;
          const out = await ocrPipe(ch.dataUrl, { max_new_tokens: 64 });
          const rawChunk = Array.isArray(out)
            ? out[0]?.generated_text || ''
            : out?.generated_text || '';
          const cleanedChunk = sanitizeTrocrChunk(rawChunk, isLast);
          if (cleanedChunk) parts.push(cleanedChunk);

          doneChunks++;
          const pct = Math.min(97, Math.round(30 + (doneChunks / Math.max(1, totalChunks)) * 67));
          onProgress?.({
            status: `Reading handwritten line ${li + 1} of ${prep.lines.length}…`,
            progress: pct,
            partialText: assembleDecodedLines([
              ...decodedEntries,
              {
                isTwoColumn: line.isTwoColumn,
                column: line.column,
                text: parts.join(' ').trim()
              }
            ])
          });
        }

        const lineText = parts.join(' ').trim();
        if (lineText) decodedLinesCount++;
        decodedEntries.push({
          isTwoColumn: line.isTwoColumn,
          column: line.column,
          text: lineText
        });
      }

      const finalText = assembleDecodedLines(decodedEntries);
      if (finalText.length >= 4) {
        const confidence = estimateHandwritingCaptureScore(
          finalText,
          decodedLinesCount,
          prep.lines.length
        );
        onProgress?.({ status: 'Done', progress: 100 });
        return {
          rawText: finalText,
          confidence,
          engine: 'handwriting-ai',
          linesDetected: prep.lines.length
        };
      }
    } catch (aiErr) {
      console.warn('Handwriting AI unavailable, falling back to high-accuracy OCR:', aiErr);
      onProgress?.({
        status: 'Switching to offline OCR engine…',
        progress: 22
      });
    }
  }

  // Seamless fallback if TrOCR cannot load (e.g. offline without cache) or 0 lines segmented
  const fallback = await runUpgradedTesseract(prep, onProgress, 25);
  onProgress?.({ status: 'Done', progress: 100 });
  return fallback;
}

export function cleanOcrArtifacts(text) {
  return (text || '')
    .replace(/\r\n/g, '\n')
    .replace(/(\w)-\n(\w)/g, '$1$2')
    .replace(/[£€¥¢§©®™¦~^\\`{}[\]«»<>¬°±µ¶|]+/g, '')
    .replace(/\b([A-Za-z])([A-Z]{1,2})([a-z]{2,})\b/g, (_, a, b, c) => `${a}${b.toLowerCase()}${c}`)
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Format raw scanned or pasted lecture material into structured notes tailored for ruled pad paper.
 */
export function formatParsedNote(rawText, mode = 'lecture', title = '') {
  const cleaned = cleanOcrArtifacts(rawText);
  if (!cleaned) return '';

  if (mode === 'verbatim') {
    return title ? `${title.toUpperCase()}\n\n${cleaned}` : cleaned;
  }

  const rawLines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (mode === 'lecture') {
    const out = [];
    if (title) {
      out.push(title.toUpperCase());
      out.push('');
    }
    let sectionIdx = 1;
    for (const line of rawLines) {
      const isHeading =
        (line.length < 62 && /^[A-Z0-9][A-Z0-9\s:&/\-()]+$/.test(line)) ||
        /^(chapter|lesson|unit|module|topic|part)\s+\d+/i.test(line) ||
        (line.endsWith(':') && line.length < 58);

      if (isHeading) {
        if (out.length > 0 && out[out.length - 1] !== '') out.push('');
        const cleanHead = line.replace(/:$/, '');
        out.push(`${sectionIdx}. ${cleanHead}`);
        sectionIdx++;
      } else if (/^[-•*▪▫]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
        out.push(`- ${line.replace(/^[-•*▪▫\d.)]+\s*/, '')}`);
      } else if (line.length > 125) {
        // Split long dense paragraphs into digestible bullet points for handwritten notes
        const sentences = splitSentences(line);
        for (const s of sentences) {
          out.push(`- ${s}`);
        }
      } else {
        out.push(`- ${line}`);
      }
    }
    return out.join('\n').trim();
  }

  if (mode === 'summary') {
    const sentences = splitSentences(cleaned);
    if (sentences.length <= 4) {
      return (title ? `${title.toUpperCase()} — SUMMARY\n\n` : '') + sentences.map((s) => `- ${s}`).join('\n');
    }

    // Score sentences by keyword frequency + definition signals
    const wordFreq = new Map();
    const stopWords = new Set([
      'the', 'and', 'that', 'with', 'from', 'this', 'have', 'which', 'their', 'about',
      'into', 'more', 'some', 'when', 'also', 'been', 'were', 'they', 'there', 'would'
    ]);
    for (const s of sentences) {
      for (const w of s.toLowerCase().match(/[a-z]{4,}/g) || []) {
        if (!stopWords.has(w)) wordFreq.set(w, (wordFreq.get(w) || 0) + 1);
      }
    }

    const scored = sentences.map((s, idx) => {
      const words = s.toLowerCase().match(/[a-z]{4,}/g) || [];
      let score = words.reduce((acc, w) => acc + (wordFreq.get(w) || 0), 0) / Math.max(4, words.length);
      if (idx === 0) score *= 1.35;
      if (/\b(is|are|refers to|means|defined as|important|key|therefore|because)\b/i.test(s)) {
        score *= 1.25;
      }
      return { s, idx, score };
    });

    const keepCount = Math.max(4, Math.min(10, Math.ceil(sentences.length * 0.45)));
    const top = scored
      .sort((a, b) => b.score - a.score)
      .slice(0, keepCount)
      .sort((a, b) => a.idx - b.idx);

    const out = [];
    if (title) {
      out.push(`${title.toUpperCase()} — KEY REVIEWER`);
      out.push('');
    }
    for (const item of top) {
      out.push(`- ${item.s}`);
    }
    return out.join('\n');
  }

  if (mode === 'qa') {
    const sentences = splitSentences(cleaned);
    const pairs = [];
    for (const s of sentences) {
      const defMatch = s.match(/^([A-Z][A-Za-z0-9\s\-/]{2,42})\s+(?:is|are|refers to|means|represents)\s+(.+)$/);
      if (defMatch) {
        pairs.push({
          q: `What is ${defMatch[1].trim()}?`,
          a: s
        });
      } else {
        const colonMatch = s.match(/^([A-Za-z0-9\s\-/]{2,42}):\s+(.+)$/);
        if (colonMatch) {
          pairs.push({
            q: `Explain ${colonMatch[1].trim()}:`,
            a: colonMatch[2].trim()
          });
        }
      }
    }

    if (pairs.length === 0) {
      // Fallback: group into conceptual Q&A prompts
      const chunked = sentences.slice(0, 8);
      chunked.forEach((s, idx) => {
        pairs.push({
          q: `Key Point ${idx + 1} — What should you remember?`,
          a: s
        });
      });
    }

    const out = [];
    if (title) {
      out.push(`${title.toUpperCase()} — Q&A REVIEWER`);
      out.push('');
    }
    pairs.slice(0, 12).forEach((p, idx) => {
      out.push(`Q${idx + 1}: ${p.q}`);
      out.push(`A: ${p.a}`);
      out.push('');
    });
    return out.join('\n').trim();
  }

  return cleaned;
}

function splitSentences(text) {
  return text
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);
}

export function countWords(text) {
  return (text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export const SAMPLE_SCAN_TEXT = `CELLULAR RESPIRATION AND ATP PRODUCTION

Overview:
Cellular respiration is the metabolic process by which living cells convert biochemical energy from nutrients such as glucose into adenosine triphosphate (ATP), releasing carbon dioxide and water as waste products.

1. Glycolysis (Cytoplasm)
Glycolysis is the anaerobic breakdown of one six-carbon glucose molecule into two three-carbon pyruvate molecules. It produces a net yield of 2 ATP and 2 NADH without requiring oxygen.

2. Citric Acid Cycle / Krebs Cycle (Mitochondrial Matrix)
Pyruvate is oxidized into Acetyl-CoA before entering the Krebs cycle. Each complete cycle per glucose molecule generates 2 ATP, 6 NADH, 2 FADH2, and releases carbon dioxide.

3. Oxidative Phosphorylation & Electron Transport Chain (Inner Mitochondrial Membrane)
High-energy electrons carried by NADH and FADH2 drive proton pumps across the inner membrane, creating an electrochemical gradient that powers ATP synthase. This stage produces approximately 28 to 32 ATP molecules and requires oxygen as the final electron acceptor.`;
