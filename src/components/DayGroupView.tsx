import { CalendarDays, Receipt, Store } from 'lucide-react';
import type { CurrencyCode, ExpenseCategory, ReceiptExpense, Trip } from '../types';
import { CATEGORIES, formatMoney } from '../utils/currency';

interface DayGroupViewProps {
  receipts: ReceiptExpense[];
  totalReceiptCount: number;
  activeTrip: Trip | null;
  categoryFilter: ExpenseCategory | 'all';
  onSelectReceipt: (receipt: ReceiptExpense) => void;
  onTrySample: () => void;
}

function formatDayBadge(isoDate: string, anchorDate: string | null): {
  dayLabel: string | null;
  weekday: string;
} {
  const target = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) {
    return { dayLabel: null, weekday: '' };
  }
  const weekday = target.toLocaleDateString('en-US', { weekday: 'short' });
  if (!anchorDate) return { dayLabel: null, weekday };

  const start = new Date(`${anchorDate}T00:00:00`);
  if (Number.isNaN(start.getTime())) return { dayLabel: null, weekday };
  const diffDays = Math.round((target.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays >= 0 && diffDays <= 90) {
    return { dayLabel: `Day ${diffDays + 1}`, weekday };
  }
  return { dayLabel: null, weekday };
}

export function DayGroupView({
  receipts,
  totalReceiptCount,
  activeTrip,
  categoryFilter,
  onSelectReceipt,
  onTrySample,
}: DayGroupViewProps) {
  if (totalReceiptCount === 0) {
    return (
      <div className="empty-ledger">
        <div className="empty-icon-wrap">
          <Receipt size={28} strokeWidth={1.6} />
        </div>
        <h3>No trip receipts saved yet</h3>
        <p>
          Snap a receipt photo on Day 1, Day 2, and beyond. SlipSum translates items into Chinese
          (中文), records each shop, and builds your running multi-day trip total automatically.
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

  if (receipts.length === 0) {
    return (
      <div className="empty-ledger compact">
        <p>No receipts match this trip or filter.</p>
      </div>
    );
  }

  // Anchor Day 1 to trip.startDate if configured, else earliest receipt date in the current view
  const earliestDate = receipts.reduce(
    (min, r) => (r.date < min ? r.date : min),
    receipts[0].date,
  );
  const anchorDate = activeTrip?.startDate || earliestDate;

  // Group receipts by date descending (newest day on top)
  const byDate = new Map<string, ReceiptExpense[]>();
  for (const r of receipts) {
    const list = byDate.get(r.date) ?? [];
    list.push(r);
    byDate.set(r.date, list);
  }

  const dayGroups = Array.from(byDate.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([isoDate, dayReceipts]) => {
      const totals = new Map<CurrencyCode, number>();
      for (const r of dayReceipts) {
        let contribution = r.amount;
        if (categoryFilter !== 'all' && r.items.length > 0) {
          contribution = r.items
            .filter((item) => item.category === categoryFilter)
            .reduce((sum, item) => sum + item.amount, 0);
        }
        totals.set(
          r.currency,
          Math.round(((totals.get(r.currency) ?? 0) + contribution) * 100) / 100,
        );
      }

      const { dayLabel, weekday } = formatDayBadge(isoDate, anchorDate);
      return {
        isoDate,
        dayLabel,
        weekday,
        receipts: dayReceipts,
        totals: Array.from(totals.entries()),
      };
    });

  return (
    <div className="category-groups" aria-label="Receipts grouped by trip day">
      {dayGroups.map((day) => (
        <div key={day.isoDate} className="cat-group-card">
          <div className="cat-group-header">
            <div className="cat-group-title">
              <CalendarDays size={15} className="day-header-icon" aria-hidden="true" />
              {day.dayLabel && <span className="day-badge">{day.dayLabel}</span>}
              <span className="cat-group-en mono">{day.isoDate}</span>
              {day.weekday && <span className="cat-group-zh">{day.weekday}</span>}
              <span className="cat-group-count">
                {day.receipts.length} receipt{day.receipts.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="cat-group-subtotal mono">
              {day.totals.map(([code, amt]) => formatMoney(amt, code)).join(' + ')}
            </div>
          </div>

          <ul className="cat-group-list">
            {day.receipts.map((receipt) => {
              const visibleItems =
                categoryFilter === 'all'
                  ? receipt.items
                  : receipt.items.filter((i) => i.category === categoryFilter);

              const cats = Array.from(
                new Set<ExpenseCategory>(
                  visibleItems.length > 0
                    ? visibleItems.map((i) => i.category)
                    : [receipt.category],
                ),
              );

              const displayAmount =
                categoryFilter !== 'all' && receipt.items.length > 0
                  ? Math.round(
                      visibleItems.reduce((s, i) => s + i.amount, 0) * 100,
                    ) / 100
                  : receipt.amount;

              return (
                <li key={receipt.id} className="cat-item-row">
                  <button
                    type="button"
                    className="cat-item-btn"
                    onClick={() => onSelectReceipt(receipt)}
                  >
                    <div className="day-receipt-thumb">
                      {receipt.thumbnailUrl ? (
                        <img src={receipt.thumbnailUrl} alt={`${receipt.merchant} receipt`} />
                      ) : (
                        <Receipt size={16} strokeWidth={1.6} />
                      )}
                    </div>

                    <div className="cat-item-info">
                      <div className="cat-item-primary">
                        <span className="day-shop-name">
                          <Store size={12} aria-hidden="true" />
                          {receipt.merchant}
                        </span>
                        {cats.map((catId) => {
                          const cat = CATEGORIES[catId] ?? CATEGORIES.other;
                          return (
                            <span
                              key={catId}
                              className="ledger-cat-tag"
                              style={{ backgroundColor: cat.softBg, color: cat.ink }}
                            >
                              {cat.label} · {cat.zhLabel}
                            </span>
                          );
                        })}
                      </div>

                      {visibleItems.length > 0 && (
                        <div className="day-items-preview">
                          {visibleItems
                            .slice(0, 5)
                            .map((i) => i.chineseName || i.name)
                            .join(' · ')}
                          {visibleItems.length > 5 ? ` +${visibleItems.length - 5}` : ''}
                        </div>
                      )}
                    </div>

                    <div className="cat-item-amount mono">
                      {formatMoney(displayAmount, receipt.currency)}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
