import type { CurrencyCode, OcrLanguage, ReceiptExpense } from '../types';
import { CATEGORIES, formatMoney } from './currency';

const RECEIPTS_KEY = 'slipsum_receipts_v1';
const CURRENCY_KEY = 'slipsum_currency_v1';
const LANG_KEY = 'slipsum_lang_v1';

export function loadReceipts(): ReceiptExpense[] {
  try {
    const raw = localStorage.getItem(RECEIPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

export function saveReceipts(receipts: ReceiptExpense[]): void {
  try {
    localStorage.setItem(RECEIPTS_KEY, JSON.stringify(receipts));
  } catch {
    // If localStorage quota is hit by many photos, keep latest 15 thumbnails and strip older ones
    const trimmed = receipts.map((r, idx) =>
      idx >= 15 ? { ...r, thumbnailUrl: undefined, rawText: undefined } : r,
    );
    try {
      localStorage.setItem(RECEIPTS_KEY, JSON.stringify(trimmed));
    } catch {
      const textOnly = receipts.map((r) => ({ ...r, thumbnailUrl: undefined }));
      localStorage.setItem(RECEIPTS_KEY, JSON.stringify(textOnly));
    }
  }
}

export function loadPreferredCurrency(): CurrencyCode {
  try {
    const val = localStorage.getItem(CURRENCY_KEY) as CurrencyCode | null;
    if (val && ['HKD', 'THB', 'USD', 'EUR', 'GBP', 'JPY', 'CNY'].includes(val)) {
      return val;
    }
  } catch {
    // ignore
  }
  return 'HKD';
}

export function savePreferredCurrency(currency: CurrencyCode): void {
  try {
    localStorage.setItem(CURRENCY_KEY, currency);
  } catch {
    // ignore
  }
}

export function loadOcrLanguage(): OcrLanguage {
  try {
    const val = localStorage.getItem(LANG_KEY) as OcrLanguage | null;
    if (val && ['eng', 'eng+chi_tra', 'eng+chi_sim', 'eng+tha'].includes(val)) {
      return val;
    }
  } catch {
    // ignore
  }
  return 'eng';
}

export function saveOcrLanguage(lang: OcrLanguage): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportReceiptsToCsv(receipts: ReceiptExpense[]): void {
  const headers = ['Date', 'Merchant', 'Category', 'Currency', 'Amount', 'Items', 'Note'];
  const rows = receipts.map((r) => [
    r.date,
    r.merchant,
    CATEGORIES[r.category]?.label ?? r.category,
    r.currency,
    r.amount.toFixed(2),
    r.items.map((item) => `${item.name} (${item.amount.toFixed(2)})`).join('; '),
    r.note,
  ]);

  const total = receipts.reduce((sum, r) => sum + r.amount, 0);
  rows.push(['', 'TOTAL', '', receipts[0]?.currency ?? 'HKD', total.toFixed(2), '', '']);

  const csv = [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(String(cell ?? ''))).join(','))
    .join('\n');

  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `slipsum-expenses-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildTextSummary(
  receipts: ReceiptExpense[],
  fallbackCurrency: CurrencyCode,
): string {
  if (receipts.length === 0) return 'No expenses recorded yet.';
  const total = receipts.reduce((sum, r) => sum + r.amount, 0);
  const currency = receipts[0]?.currency ?? fallbackCurrency;

  const lines = [
    `Expense Summary (${receipts.length} receipt${receipts.length === 1 ? '' : 's'})`,
    '--------------------------------',
    ...receipts.map(
      (r) =>
        `${r.date}  ${r.merchant} [${CATEGORIES[r.category]?.label ?? r.category}] — ${formatMoney(r.amount, r.currency)}`,
    ),
    '--------------------------------',
    `GRAND TOTAL: ${formatMoney(total, currency)}`,
  ];

  return lines.join('\n');
}
