import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import type { OcrLanguage, ParsedReceipt } from '../types';
import { parseReceiptText } from './receiptParser';

export interface OcrProgress {
  stage: string;
  progress: number; // 0..100
}

let activeWorker: Worker | null = null;
let activeLang: OcrLanguage | null = null;
let progressListener: ((p: OcrProgress) => void) | null = null;

function mapStatus(status: string): string {
  switch (status) {
    case 'loading tesseract core':
      return 'Loading OCR engine…';
    case 'initializing tesseract':
      return 'Initializing scanner…';
    case 'loading language traineddata':
      return 'Downloading language pack…';
    case 'initializing api':
      return 'Preparing text recognizer…';
    case 'recognizing text':
      return 'Reading receipt text…';
    default:
      return 'Scanning receipt…';
  }
}

async function getWorker(lang: OcrLanguage): Promise<Worker> {
  if (activeWorker && activeLang === lang) {
    return activeWorker;
  }

  if (activeWorker) {
    await activeWorker.terminate();
    activeWorker = null;
    activeLang = null;
  }

  const worker = await createWorker(lang, OEM.LSTM_ONLY, {
    logger: (msg) => {
      if (!progressListener) return;
      const pct = Math.max(0, Math.min(100, Math.round((msg.progress ?? 0) * 100)));
      progressListener({
        stage: mapStatus(msg.status),
        progress: pct,
      });
    },
  });

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_COLUMN,
    preserve_interword_spaces: '1',
  });

  activeWorker = worker;
  activeLang = lang;
  return worker;
}

export async function scanReceiptImage(
  ocrDataUrl: string,
  lang: OcrLanguage,
  onProgress?: (p: OcrProgress) => void,
): Promise<ParsedReceipt> {
  progressListener = onProgress ?? null;
  try {
    onProgress?.({ stage: 'Starting on-device OCR…', progress: 8 });
    const worker = await getWorker(lang);
    onProgress?.({ stage: 'Reading receipt text…', progress: 25 });

    const { data } = await worker.recognize(ocrDataUrl);
    onProgress?.({ stage: 'Extracting amounts…', progress: 96 });

    const parsed = parseReceiptText(data.text ?? '', data.confidence ?? 0);
    onProgress?.({ stage: 'Done', progress: 100 });
    return parsed;
  } finally {
    progressListener = null;
  }
}
