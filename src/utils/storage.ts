import type { CurrencyCode, OcrLanguage, ReceiptExpense, Trip } from '../types';
import { CATEGORIES, formatMoney } from './currency';

const CURRENCY_KEY = 'slipsum_currency_v1';
const LANG_KEY = 'slipsum_lang_v1';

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
 * Exports itemized records with Trip, Date, Shop, Original Description, Chinese Translation, Category, and Amount.
 */
export function exportReceiptsToCsv(
  receipts: ReceiptExpense[],
  trips: Trip[],
  activeTripName?: string,
): void {
  const tripMap = new Map(trips.map((t) => [t.id, t.name]));
  const headers = [
    'Trip',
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
    const tripLabel = r.tripId ? tripMap.get(r.tripId) ?? '' : '';
    if (r.items.length > 0) {
      let itemsSum = 0;
      for (const item of r.items) {
        itemsSum += item.amount;
        const cat = CATEGORIES[item.category] ?? CATEGORIES.other;
        rows.push([
          tripLabel,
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
          tripLabel,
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
        tripLabel,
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
  rows.push([
    activeTripName ?? '',
    '',
    'GRAND TOTAL',
    '',
    '',
    '',
    '',
    receipts[0]?.currency ?? 'HKD',
    total.toFixed(2),
    '',
  ]);

  const csv = [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(String(cell ?? ''))).join(','))
    .join('\n');

  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  const slug = activeTripName
    ? `-${activeTripName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
    : '';
  link.href = url;
  link.download = `slipsum${slug}-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildTextSummary(
  receipts: ReceiptExpense[],
  fallbackCurrency: CurrencyCode,
  tripTitle?: string,
): string {
  if (receipts.length === 0) return 'No expenses recorded yet.';

  const byCategory = new Map<string, Array<{ line: string }>>();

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
        });
        byCategory.set(key, list);
      }
    } else {
      const cat = CATEGORIES[r.category] ?? CATEGORIES.other;
      const key = `${cat.label} (${cat.zhLabel})`;
      const list = byCategory.get(key) ?? [];
      list.push({
        line: `  • ${r.merchant} [${r.date}] — ${formatMoney(r.amount, r.currency)}`,
      });
      byCategory.set(key, list);
    }
  }

  const totalByCurrency = new Map<CurrencyCode, number>();
  for (const r of receipts) {
    totalByCurrency.set(r.currency, (totalByCurrency.get(r.currency) ?? 0) + r.amount);
  }

  const heading = tripTitle
    ? `${tripTitle} — Expense Summary (${receipts.length} receipt${receipts.length === 1 ? '' : 's'})`
    : `Expense Summary (${receipts.length} receipt${receipts.length === 1 ? '' : 's'})`;

  const lines: string[] = [heading, '================================'];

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
