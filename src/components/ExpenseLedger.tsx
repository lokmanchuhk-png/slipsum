import { Receipt, Trash2 } from 'lucide-react';
import type { ReceiptExpense } from '../types';
import { CATEGORIES, formatMoney } from '../utils/currency';

interface ExpenseLedgerProps {
  receipts: ReceiptExpense[];
  totalCount: number;
  onSelect: (receipt: ReceiptExpense) => void;
  onDelete: (id: string) => void;
  onTrySample: () => void;
}

export function ExpenseLedger({
  receipts,
  totalCount,
  onSelect,
  onDelete,
  onTrySample,
}: ExpenseLedgerProps) {
  if (totalCount === 0) {
    return (
      <div className="empty-ledger">
        <div className="empty-icon-wrap">
          <Receipt size={28} strokeWidth={1.6} />
        </div>
        <h3>No receipts scanned yet</h3>
        <p>
          Snap a photo of any receipt or upload images above. SlipSum reads the total right on your
          device and keeps a running sum of all your expenses.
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
        <p>No receipts match the current filter.</p>
      </div>
    );
  }

  return (
    <ul className="ledger-list" aria-label="Scanned receipt expenses">
      {receipts.map((receipt) => {
        const cat = CATEGORIES[receipt.category] ?? CATEGORIES.other;
        return (
          <li key={receipt.id} className="ledger-item">
            <button
              type="button"
              className="ledger-row-btn"
              onClick={() => onSelect(receipt)}
            >
              <div className="ledger-thumb">
                {receipt.thumbnailUrl ? (
                  <img src={receipt.thumbnailUrl} alt={`${receipt.merchant} receipt`} />
                ) : (
                  <Receipt size={18} strokeWidth={1.6} />
                )}
              </div>

              <div className="ledger-meta">
                <div className="ledger-merchant-line">
                  <span className="ledger-merchant">{receipt.merchant}</span>
                </div>
                <div className="ledger-sub-line">
                  <span className="mono ledger-date">{receipt.date}</span>
                  <span
                    className="ledger-cat-tag"
                    style={{ backgroundColor: cat.softBg, color: cat.ink }}
                  >
                    {cat.label}
                  </span>
                  {receipt.items.length > 0 && (
                    <span className="ledger-item-count">
                      {receipt.items.length} item{receipt.items.length === 1 ? '' : 's'}
                    </span>
                  )}
                  {receipt.note && <span className="ledger-note">· {receipt.note}</span>}
                </div>
              </div>

              <div className="ledger-amount mono">
                {formatMoney(receipt.amount, receipt.currency)}
              </div>
            </button>

            <button
              type="button"
              className="ledger-delete-btn"
              onClick={() => onDelete(receipt.id)}
              aria-label={`Delete ${receipt.merchant}`}
              title="Delete receipt"
            >
              <Trash2 size={15} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
