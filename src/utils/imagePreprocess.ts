export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(blob);
  });
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = src;
  });
}

export interface PreprocessedReceipt {
  ocrDataUrl: string;
  previewDataUrl: string;
  thumbnailUrl: string;
}

function drawRotatedScaled(
  img: HTMLImageElement,
  rotation: number,
  maxDimension: number,
): HTMLCanvasElement {
  const normalizedRot = ((rotation % 360) + 360) % 360;
  const swap = normalizedRot === 90 || normalizedRot === 270;
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const targetSrcW = swap ? srcH : srcW;
  const targetSrcH = swap ? srcW : srcH;
  const scale = Math.min(1, maxDimension / Math.max(targetSrcW, targetSrcH));

  const outW = Math.max(1, Math.round(targetSrcW * scale));
  const outH = Math.max(1, Math.round(targetSrcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((normalizedRot * Math.PI) / 180);

  const drawW = Math.round(srcW * scale);
  const drawH = Math.round(srcH * scale);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

  return canvas;
}

/**
 * Enhances receipt contrast in grayscale using percentile histogram stretching
 * plus a gentle tone curve so faint thermal ink pops while keeping decimal dots crisp.
 */
function enhanceForOcr(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const pixelCount = width * height;
  const histogram = new Uint32Array(256);
  const grays = new Uint8Array(pixelCount);

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    grays[p] = lum;
    histogram[lum] += 1;
  }

  // Find 2nd and 96th percentiles for adaptive contrast stretch
  const lowTarget = Math.floor(pixelCount * 0.02);
  const highTarget = Math.floor(pixelCount * 0.96);

  let acc = 0;
  let low = 0;
  for (let i = 0; i < 256; i += 1) {
    acc += histogram[i];
    if (acc >= lowTarget) {
      low = i;
      break;
    }
  }

  acc = 0;
  let high = 255;
  for (let i = 0; i < 256; i += 1) {
    acc += histogram[i];
    if (acc >= highTarget) {
      high = i;
      break;
    }
  }

  const range = Math.max(24, high - low);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    let norm = (grays[p] - low) / range;
    if (norm < 0) norm = 0;
    if (norm > 1) norm = 1;

    // Subtle S-curve contrast boost (keeps anti-aliased edges intact for LSTM OCR)
    const boosted =
      norm < 0.5
        ? 0.5 * Math.pow(norm * 2, 1.35)
        : 1 - 0.5 * Math.pow((1 - norm) * 2, 1.35);

    const val = Math.round(boosted * 255);
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
}

export async function preprocessReceiptImage(
  sourceDataUrl: string,
  options: { rotation?: number; enhance?: boolean } = {},
): Promise<PreprocessedReceipt> {
  const rotation = options.rotation ?? 0;
  const enhance = options.enhance ?? true;
  const img = await loadImage(sourceDataUrl);

  const ocrCanvas = drawRotatedScaled(img, rotation, 1600);
  const previewCanvas = drawRotatedScaled(img, rotation, 960);
  const thumbCanvas = drawRotatedScaled(img, rotation, 360);

  if (enhance) {
    enhanceForOcr(ocrCanvas);
  }

  return {
    ocrDataUrl: ocrCanvas.toDataURL('image/png'),
    previewDataUrl: previewCanvas.toDataURL('image/jpeg', 0.82),
    thumbnailUrl: thumbCanvas.toDataURL('image/jpeg', 0.62),
  };
}

export type SampleVariant = 'cafe' | 'grocery' | 'dinner';

const SAMPLES: Record<
  SampleVariant,
  {
    merchant: string;
    subtitle: string;
    date: string;
    items: Array<{ name: string; price: string }>;
    subtotal: string;
    extraLabel?: string;
    extraValue?: string;
    total: string;
    payment: string;
  }
> = {
  cafe: {
    merchant: 'HARBOUR ROASTERS CAFE',
    subtitle: 'Central, Hong Kong',
    date: '2026-12-27  09:42',
    items: [
      { name: 'Flat White Oat Milk', price: '44.00' },
      { name: 'Iced Matcha Latte', price: '48.00' },
      { name: 'Almond Croissant', price: '36.00' },
    ],
    subtotal: '128.00',
    total: 'HK$128.00',
    payment: 'OCTOPUS CARD',
  },
  grocery: {
    merchant: 'FRESH MARKET EXPRESS',
    subtitle: 'Wan Chai Store #14',
    date: '2026-12-26  18:15',
    items: [
      { name: 'Organic Eggs 12pk', price: '42.50' },
      { name: 'Japanese Milk 1L', price: '28.90' },
      { name: 'Avocado Pack x3', price: '35.00' },
      { name: 'Sourdough Loaf', price: '38.00' },
      { name: 'Greek Yogurt', price: '49.60' },
    ],
    subtotal: '194.00',
    total: 'HK$194.00',
    payment: 'VISA **** 4821',
  },
  dinner: {
    merchant: 'KOWLOON NOODLE HOUSE',
    subtitle: 'Tsim Sha Tsui',
    date: '2026-12-25  20:30',
    items: [
      { name: 'Wonton Noodle Soup', price: '68.00' },
      { name: 'Beef Brisket Curry', price: '92.00' },
      { name: 'Crispy Spring Rolls', price: '48.00' },
      { name: 'Iced Lemon Tea x2', price: '42.00' },
    ],
    subtotal: '250.00',
    extraLabel: '10% Service Charge',
    extraValue: '25.00',
    total: 'HK$275.00',
    payment: 'MASTERCARD',
  },
};

/**
 * Generates a realistic thermal receipt PNG so users can test live on-device OCR immediately.
 */
export function createSampleReceiptDataUrl(variant: SampleVariant): string {
  const sample = SAMPLES[variant];
  const width = 620;
  const lineH = 38;
  const height = 430 + sample.items.length * lineH + (sample.extraLabel ? lineH : 0);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Warm off-white thermal paper background
  ctx.fillStyle = '#f8f7f3';
  ctx.fillRect(0, 0, width, height);

  // Subtle top/bottom margin and ink color
  ctx.fillStyle = '#1b1b1b';
  ctx.textBaseline = 'top';

  let y = 44;

  // Store header
  ctx.font = 'bold 28px "IBM Plex Mono", "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(sample.merchant, width / 2, y);
  y += 40;

  ctx.font = '20px "IBM Plex Mono", "Courier New", monospace';
  ctx.fillStyle = '#333333';
  ctx.fillText(sample.subtitle, width / 2, y);
  y += 34;

  ctx.fillText(`DATE: ${sample.date}`, width / 2, y);
  y += 38;

  // Dashed divider
  ctx.fillStyle = '#1b1b1b';
  ctx.fillText('----------------------------------------', width / 2, y);
  y += 38;

  // Line items
  ctx.font = '22px "IBM Plex Mono", "Courier New", monospace';
  for (const item of sample.items) {
    ctx.textAlign = 'left';
    ctx.fillText(item.name, 44, y);
    ctx.textAlign = 'right';
    ctx.fillText(item.price, width - 44, y);
    y += lineH;
  }

  y += 6;
  ctx.textAlign = 'center';
  ctx.font = '20px "IBM Plex Mono", "Courier New", monospace';
  ctx.fillText('----------------------------------------', width / 2, y);
  y += 34;

  // Subtotal
  ctx.font = '22px "IBM Plex Mono", "Courier New", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('SUBTOTAL', 44, y);
  ctx.textAlign = 'right';
  ctx.fillText(sample.subtotal, width - 44, y);
  y += lineH;

  if (sample.extraLabel && sample.extraValue) {
    ctx.textAlign = 'left';
    ctx.fillText(sample.extraLabel, 44, y);
    ctx.textAlign = 'right';
    ctx.fillText(sample.extraValue, width - 44, y);
    y += lineH;
  }

  y += 6;
  ctx.font = 'bold 28px "IBM Plex Mono", "Courier New", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('GRAND TOTAL', 44, y);
  ctx.textAlign = 'right';
  ctx.fillText(sample.total, width - 44, y);
  y += 50;

  ctx.font = '19px "IBM Plex Mono", "Courier New", monospace';
  ctx.fillStyle = '#444444';
  ctx.textAlign = 'left';
  ctx.fillText(`PAID BY ${sample.payment}`, 44, y);
  y += 42;

  ctx.textAlign = 'center';
  ctx.fillText('THANK YOU FOR VISITING', width / 2, y);

  return canvas.toDataURL('image/png');
}
