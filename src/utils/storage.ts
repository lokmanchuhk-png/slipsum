import type { CurrencyCode, LineItem, OcrLanguage, ReceiptExpense } from '../types';
import { CATEGORIES, formatMoney, normalizeCategory } from './currency';

const RECEIPTS_KEY = 'slipsum_receipts_v1';
const CURRENCY_KEY = 'slipsum_currency_v1';
const LANG_KEY = 'slipsum_lang_v1';

export function loadReceipts(): ReceiptExpense[] {
  try {
    const raw = localStorage.getItem(RECEIPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((entry: ReceiptExpense) => {
      const receiptCategory = normalizeCategory(entry.category);
      const normalizedItems: LineItem[] = Array.isArray(entry.items)
        ? entry.items.map((item) => ({
            id: item.id ?? `li-${Math.random().toString(36).slice(2, 8)}`,
            name: String(item.name ?? ''),
            chineseName: String(item.chineseName ?? ''),
            category: normalizeCategory(item.category ?? receiptCategory),
            amount: Number(item.amount) || 0,
          }))
        : [];
      return {
        ...entry,
        category: receiptCategory,
        items: normalizedItems,
      };
    });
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

/**
 * Exports itemized records with Shop, Original Description, Chinese Translation, Category, and Amount.
 */
export function exportReceiptsToCsv(receipts: ReceiptExpense[]): void {
  const headers = [
    'Date',
    'Shop',
    'Category',
    'Category (中文)',
    'Item Description',
    'Item (中文)',
    'Currency',
    'Amount',
    'Note',
  ];

  const rows: string[][] = [];
  for (const r of receipts) {
    if (r.items.length > 0) {
      let itemsSum = 0;
      for (const item of r.items) {
        itemsSum += item.amount;
        const cat = CATEGORIES[item.category] ?? CATEGORIES.other;
        rows.push([
          r.date,
          r.merchant,
          cat.label,
          cat.zhLabel,
          item.name,
          item.chineseName || '',
          r.currency,
          item.amount.toFixed(2),
          r.note,
        ]);
      }
      const diff = Math.round((r.amount - itemsSum) * 100) / 100;
      if (Math.abs(diff) >= 0.01) {
        const cat = CATEGORIES[r.category] ?? CATEGORIES.other;
        rows.push([
          r.date,
          r.merchant,
          cat.label,
          cat.zhLabel,
          'Tax / Service / Adjustment',
          '稅項/服務費/調整',
          r.currency,
          diff.toFixed(2),
          r.note,
        ]);
      }
    } else {
      const cat = CATEGORIES[r.category] ?? CATEGORIES.other;
      rows.push([
        r.date,
        r.merchant,
        cat.label,
        cat.zhLabel,
        r.merchant,
        '',
        r.currency,
        r.amount.toFixed(2),
        r.note,
      ]);
    }
  }

  const total = receipts.reduce((sum, r) => sum + r.amount, 0);
  rows.push(['', 'GRAND TOTAL', '', '', '', '', receipts[0]?.currency ?? 'HKD', total.toFixed(2), '']);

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

  // Group itemized rows by category
  const byCategory = new Map<string, Array<{ line: string; amount: number; currency: CurrencyCode }>>();

  for (const r of receipts) {
    if (r.items.length > 0) {
      let itemsSum = 0;
      for (const item of r.items) {
        itemsSum += item.amount;
        const cat = CATEGORIES[item.category] ?? CATEGORIES.other;
        const key = `${cat.label} (${cat.zhLabel})`;
        const list = byCategory.get(key) ?? [];
        const label = item.chineseName
          ? `${item.chineseName} (${item.name})`
          : item.name;
        list.push({
          line: `  • ${label} @ ${r.merchant} [${r.date}] — ${formatMoney(item.amount, r.currency)}`,
          amount: item.amount,
          currency: r.currency,
        });
        byCategory.set(key, list);
      }
      const diff = Math.round((r.amount - itemsSum) * 100) / 100;
      if (Math.abs(diff) >= 0.01) {
        const cat = CATEGORIES[r.category] ?? CATEGORIES.other;
        const key = `${cat.label} (${cat.zhLabel})`;
        const list = byCategory.get(key) ?? [];
        list.push({
          line: `  • 稅項/服務費 (Tax/Service) @ ${r.merchant} [${r.date}] — ${formatMoney(diff, r.currency)}`,
          amount: diff,
          currency: r.currency,
        });
        byCategory.set(key, list);
      }
    } else {
      const cat = CATEGORIES[r.category] ?? CATEGORIES.other;
      const key = `${cat.label} (${cat.zhLabel})`;
      const list = byCategory.get(key) ?? [];
      list.push({
        line: `  • ${r.merchant} [${r.date}] — ${formatMoney(r.amount, r.currency)}`,
        amount: r.amount,
        currency: r.currency,
      });
      byCategory.set(key, list);
    }
  }

  const totalByCurrency = new Map<CurrencyCode, number>();
  for (const r of receipts) {
    totalByCurrency.set(r.currency, (totalByCurrency.get(r.currency) ?? 0) + r.amount);
  }

  const lines: string[] = [
    `Expense Summary (${receipts.length} receipt${receipts.length === 1 ? '' : 's'})`,
    '================================',
  ];

  for (const [catHeading, entries] of byCategory.entries()) {
    lines.push(`${catHeading}:`);
    for (const entry of entries) {
      lines.push(entry.line);
    }
    lines.push('');
  }

  lines.push('================================');
  const totalsText =
    totalByCurrency.size > 0
      ? Array.from(totalByCurrency.entries())
          .map(([code, amt]) => formatMoney(amt, code))
          .join(' + ')
      : formatMoney(0, fallbackCurrency);
  lines.push(`GRAND TOTAL: ${totalsText}`);

  return lines.join('\n');
}
