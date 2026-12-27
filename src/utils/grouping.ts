import type { CurrencyCode, ExpenseCategory, ReceiptExpense } from '../types';

export interface GroupedExpenseEntry {
  key: string;
  receipt: ReceiptExpense;
  title: string; // Chinese translation when present, else original
  originalTitle?: string; // original item description when different from title
  category: ExpenseCategory;
  shop: string;
  date: string;
  amount: number;
  currency: CurrencyCode;
  isAdjustment?: boolean;
}

export function flattenReceiptEntries(
  receipts: ReceiptExpense[],
  categoryFilter: ExpenseCategory | 'all',
  searchQuery: string,
): GroupedExpenseEntry[] {
  const q = searchQuery.trim().toLowerCase();
  const entries: GroupedExpenseEntry[] = [];

  for (const r of receipts) {
    if (r.items.length > 0) {
      let itemsSum = 0;
      for (const item of r.items) {
        itemsSum += item.amount;
        if (categoryFilter !== 'all' && item.category !== categoryFilter) continue;
        if (q) {
          const hit =
            item.name.toLowerCase().includes(q) ||
            item.chineseName.toLowerCase().includes(q) ||
            r.merchant.toLowerCase().includes(q) ||
            r.note.toLowerCase().includes(q);
          if (!hit) continue;
        }
        const hasZh = item.chineseName.trim().length > 0;
        entries.push({
          key: `${r.id}-${item.id}`,
          receipt: r,
          title: hasZh ? item.chineseName.trim() : item.name,
          originalTitle: hasZh && item.chineseName.trim() !== item.name ? item.name : undefined,
          category: item.category,
          shop: r.merchant,
          date: r.date,
          amount: item.amount,
          currency: r.currency,
        });
      }

      // Preserve tax / service charge / rounding difference so grouped totals equal grand total
      const diff = Math.round((r.amount - itemsSum) * 100) / 100;
      if (Math.abs(diff) >= 0.01) {
        if (
          (categoryFilter === 'all' || r.category === categoryFilter) &&
          (!q || r.merchant.toLowerCase().includes(q) || r.note.toLowerCase().includes(q))
        ) {
          entries.push({
            key: `${r.id}-adj`,
            receipt: r,
            title: '稅項 / 服務費 / 調整',
            originalTitle: 'Tax / Service / Adjustment',
            category: r.category,
            shop: r.merchant,
            date: r.date,
            amount: diff,
            currency: r.currency,
            isAdjustment: true,
          });
        }
      }
    } else {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) continue;
      if (q) {
        const hit =
          r.merchant.toLowerCase().includes(q) || r.note.toLowerCase().includes(q);
        if (!hit) continue;
      }
      entries.push({
        key: `${r.id}-whole`,
        receipt: r,
        title: r.merchant,
        category: r.category,
        shop: r.merchant,
        date: r.date,
        amount: r.amount,
        currency: r.currency,
      });
    }
  }

  return entries;
}
