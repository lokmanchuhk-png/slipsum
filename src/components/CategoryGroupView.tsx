import { Receipt, Store } from 'lucide-react';
import type { CurrencyCode, ExpenseCategory, ReceiptExpense } from '../types';
import { CATEGORIES, CATEGORY_LIST, formatMoney } from '../utils/currency';
import { flattenReceiptEntries } from '../utils/grouping';

interface CategoryGroupViewProps {
  receipts: ReceiptExpense[];
  totalReceiptCount: number;
  categoryFilter: ExpenseCategory | 'all';
  searchQuery: string;
  onSelectReceipt: (receipt: ReceiptExpense) => void;
  onTrySample: () => void;
}

export function CategoryGroupView({
  receipts,
  totalReceiptCount,
  categoryFilter,
  searchQuery,
  onSelectReceipt,
  onTrySample,
}: CategoryGroupViewProps) {
  if (totalReceiptCount === 0) {
    return (
      <div className="empty-ledger">
        <div className="empty-icon-wrap">
          <Receipt size={28} strokeWidth={1.6} />
        </div>
        <h3>No receipts scanned yet</h3>
        <p>
          Snap a receipt photo to extract each item, translate descriptions into Chinese (中文),
          record the shop, and group spending into Food, Clothes, Accessories, and more.
        </p>
        <button
          id="empty-try-sample-btn"
          type="button"
          className="btn btn-subtle"
          onClick={onTrySample}
        >
          Scan a Sample Receipt
        </button>
      </div>
    );
  }

  const entries = flattenReceiptEntries(receipts, categoryFilter, searchQuery);

  if (entries.length === 0) {
    return (
      <div className="empty-ledger compact">
        <p>No items match the current filter.</p>
      </div>
    );
  }

  // Group by category following CATEGORY_LIST order, sorting populated categories by spend
  const grouped = CATEGORY_LIST.map((meta) => {
    const groupEntries = entries.filter((e) => e.category === meta.id);
    if (groupEntries.length === 0) return null;

    const totalsByCurrency = new Map<CurrencyCode, number>();
    let sortWeight = 0;
    for (const e of groupEntries) {
      totalsByCurrency.set(
        e.currency,
        Math.round(((totalsByCurrency.get(e.currency) ?? 0) + e.amount) * 100) / 100,
      );
      sortWeight += Math.abs(e.amount);
    }

    return {
      meta,
      entries: groupEntries,
      totals: Array.from(totalsByCurrency.entries()),
      sortWeight,
    };
  })
    .filter((g): g is NonNullable<typeof g> => g !== null)
    .sort((a, b) => b.sortWeight - a.sortWeight);

  return (
    <div className="category-groups" aria-label="Items grouped by category">
      {grouped.map((group) => {
        const cat = CATEGORIES[group.meta.id];
        return (
          <div key={group.meta.id} className="cat-group-card">
            <div className="cat-group-header">
              <div className="cat-group-title">
                <span className="cat-dot-lg" style={{ backgroundColor: cat.color }} />
                <span className="cat-group-en">{cat.label}</span>
                <span className="cat-group-zh">{cat.zhLabel}</span>
                <span className="cat-group-count">
                  {group.entries.length}
                </span>
              </div>
              <div className="cat-group-subtotal mono">
                {group.totals
                  .map(([code, amt]) => formatMoney(amt, code))
                  .join(' + ')}
              </div>
            </div>

            <ul className="cat-group-list">
              {group.entries.map((entry) => (
                <li key={entry.key} className="cat-item-row">
                  <button
                    type="button"
                    className="cat-item-btn"
                    onClick={() => onSelectReceipt(entry.receipt)}
                  >
                    <div className="cat-item-info">
                      <div className="cat-item-primary">
                        <span className={entry.isAdjustment ? 'cat-item-adj' : 'cat-item-zh'}>
                          {entry.title}
                        </span>
                        {entry.originalTitle && (
                          <span className="cat-item-orig">{entry.originalTitle}</span>
                        )}
                      </div>
                      <div className="cat-item-meta">
                        <span className="shop-pill">
                          <Store size={11} aria-hidden="true" />
                          {entry.shop}
                        </span>
                        <span className="mono cat-item-date">{entry.date}</span>
                      </div>
                    </div>
                    <div className="cat-item-amount mono">
                      {formatMoney(entry.amount, entry.currency)}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
