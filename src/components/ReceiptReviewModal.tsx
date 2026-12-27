import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Languages,
  Luggage,
  Plus,
  RotateCw,
  ScanLine,
  Sparkles,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CurrencyCode,
  ExpenseCategory,
  LineItem,
  PendingReviewReceipt,
  ReceiptExpense,
  Trip,
} from '../types';
import { CATEGORY_LIST, CURRENCY_LIST, formatMoney } from '../utils/currency';
import { guessItemCategory } from '../utils/receiptParser';
import { translateBatchToChinese } from '../utils/translator';

interface ReceiptReviewModalProps {
  draft: PendingReviewReceipt;
  trips: Trip[];
  isSignedIn: boolean;
  isSaving: boolean;
  queueRemaining: number;
  isRescanning: boolean;
  onClose: () => void;
  onRescan: (rotation: number, enhanced: boolean) => Promise<void>;
  onSave: (
    expense: Omit<ReceiptExpense, 'id' | 'createdAt' | 'ownerId' | 'updatedAt'>,
    existingId?: string,
  ) => Promise<void>;
  onDeleteExisting?: (id: string) => void;
}

function makeItemId(): string {
  return `li-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function ReceiptReviewModal({
  draft,
  trips,
  isSignedIn,
  isSaving,
  queueRemaining,
  isRescanning,
  onClose,
  onRescan,
  onSave,
  onDeleteExisting,
}: ReceiptReviewModalProps) {
  const [merchant, setMerchant] = useState(() => draft.parsed.merchant);
  const [date, setDate] = useState(() => draft.parsed.date);
  const [tripId, setTripId] = useState(() => draft.tripId);
  const [amountStr, setAmountStr] = useState(() =>
    draft.parsed.total !== null ? draft.parsed.total.toFixed(2) : '',
  );
  const [currency, setCurrency] = useState<CurrencyCode>(
    () => draft.parsed.detectedCurrency ?? draft.currency,
  );
  const [category, setCategory] = useState<ExpenseCategory>(() => draft.parsed.category);
  const [items, setItems] = useState<LineItem[]>(() => draft.parsed.items);
  const [note, setNote] = useState(() => draft.note);
  const [showRawText, setShowRawText] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const itemsSum = useMemo(() => {
    return Math.round(items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  }, [items]);

  const numericAmount = useMemo(() => {
    const n = Number.parseFloat(amountStr);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  }, [amountStr]);

  const isEditing = Boolean(draft.id);
  const hasPhoto = Boolean(draft.previewDataUrl || draft.thumbnailUrl);
  const previewSrc = draft.previewDataUrl ?? draft.thumbnailUrl;

  function handleAddItem() {
    setItems((prev) => [
      ...prev,
      { id: makeItemId(), name: '', chineseName: '', category, amount: 0 },
    ]);
  }

  function handleUpdateItem(
    id: string,
    field: 'name' | 'chineseName' | 'category' | 'amount',
    value: string,
  ) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (field === 'name') {
          const autoCat = guessItemCategory(value, item.chineseName, item.category);
          return { ...item, name: value, category: autoCat };
        }
        if (field === 'chineseName') {
          const autoCat = guessItemCategory(item.name, value, item.category);
          return { ...item, chineseName: value, category: autoCat };
        }
        if (field === 'category') {
          return { ...item, category: value as ExpenseCategory };
        }
        const parsed = Number.parseFloat(value);
        return { ...item, amount: Number.isFinite(parsed) ? parsed : 0 };
      }),
    );
  }

  function handleRemoveItem(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleTranslateAllItems() {
    if (items.length === 0 || isTranslating) return;
    setIsTranslating(true);
    try {
      const names = items.map((i) => i.name.trim());
      const translated = await translateBatchToChinese(names);
      setItems((prev) =>
        prev.map((item, idx) => {
          const zh = translated[idx] || item.chineseName;
          return {
            ...item,
            chineseName: zh,
            category: guessItemCategory(item.name, zh, item.category),
          };
        }),
      );
    } finally {
      setIsTranslating(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanAmount = Number.parseFloat(amountStr);
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      setValidationError('Enter a valid expense total greater than 0.');
      return;
    }

    const cleanItems = items
      .filter((i) => i.name.trim().length > 0 || i.chineseName.trim().length > 0 || i.amount > 0)
      .map((i) => ({
        id: i.id,
        name: i.name.trim() || i.chineseName.trim() || 'Item',
        chineseName: i.chineseName.trim(),
        category: i.category,
        amount: Math.round((Number(i.amount) || 0) * 100) / 100,
      }));

    let primaryCategory = category;
    if (cleanItems.length > 0) {
      const spendByCat = new Map<ExpenseCategory, number>();
      for (const ci of cleanItems) {
        spendByCat.set(ci.category, (spendByCat.get(ci.category) ?? 0) + ci.amount);
      }
      const top = Array.from(spendByCat.entries()).sort((a, b) => b[1] - a[1])[0];
      if (top) primaryCategory = top[0];
    }

    await onSave(
      {
        tripId,
        merchant: merchant.trim() || 'Untitled Shop',
        date: date || new Date().toISOString().slice(0, 10),
        amount: Math.round(cleanAmount * 100) / 100,
        currency,
        category: primaryCategory,
        items: cleanItems,
        note: note.trim(),
        thumbnailUrl: draft.thumbnailUrl,
        rawText: draft.parsed.rawText || undefined,
        confidence: draft.parsed.confidence || undefined,
      },
      draft.id,
    );
  }

  const saveLabel = isSaving
    ? 'Saving…'
    : !isSignedIn
      ? 'Sign in with Google & Save'
      : isEditing
        ? 'Save Changes'
        : queueRemaining > 0
          ? 'Save & Review Next'
          : 'Save Receipt';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit receipt expense' : 'Review scanned receipt'}
    >
      <div className="review-modal">
        <div className="review-header">
          <div className="review-title-wrap">
            <h2>{isEditing ? 'Edit Receipt' : 'Review Scanned Receipt'}</h2>
            {queueRemaining > 0 && (
              <span className="queue-badge">+{queueRemaining} more in queue</span>
            )}
          </div>
          <button
            id="review-close-btn"
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close review modal"
          >
            <X size={20} />
          </button>
        </div>

        <form className="review-body" onSubmit={(e) => void handleSubmit(e)}>
          <div className={`review-grid ${hasPhoto ? 'has-photo' : ''}`}>
            {hasPhoto && previewSrc && (
              <div className="review-photo-col">
                <div className={`receipt-photo-frame ${zoomed ? 'zoomed' : ''}`}>
                  <img
                    src={previewSrc}
                    alt="Receipt preview"
                    onClick={() => setZoomed((z) => !z)}
                    title={zoomed ? 'Click to fit' : 'Click to zoom'}
                  />
                </div>

                {(draft.sourceDataUrl || draft.parsed.confidence > 0) && (
                  <div className="photo-tools">
                    {draft.sourceDataUrl && (
                      <>
                        <button
                          id="review-rotate-btn"
                          type="button"
                          className="btn btn-subtle btn-sm"
                          disabled={isRescanning}
                          onClick={() => onRescan((draft.rotation + 90) % 360, draft.enhanced)}
                        >
                          <RotateCw size={14} />
                          Rotate &amp; Re-scan
                        </button>
                        <button
                          id="review-enhance-btn"
                          type="button"
                          className={`btn btn-subtle btn-sm ${draft.enhanced ? 'active-toggle' : ''}`}
                          disabled={isRescanning}
                          onClick={() => onRescan(draft.rotation, !draft.enhanced)}
                          title="Toggle contrast enhancement and re-run OCR"
                        >
                          <Sparkles size={14} />
                          {draft.enhanced ? 'Contrast: On' : 'Contrast: Off'}
                        </button>
                      </>
                    )}
                    {draft.parsed.confidence > 0 && (
                      <span
                        className={`confidence-pill ${
                          draft.parsed.confidence >= 70 ? 'high' : 'low'
                        }`}
                      >
                        OCR {draft.parsed.confidence}%
                      </span>
                    )}
                  </div>
                )}

                {isRescanning && (
                  <div className="rescan-banner">
                    <ScanLine size={15} className="spin-slow" />
                    Re-scanning &amp; translating receipt…
                  </div>
                )}
              </div>
            )}

            <div className="review-form-col">
              {/* Total Amount Hero Input */}
              <div className="total-input-card">
                <label htmlFor="review-amount-input" className="field-label">
                  Expense Total
                </label>
                <div className="amount-row">
                  <select
                    id="review-currency-select"
                    aria-label="Currency"
                    className="currency-mini-select"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  >
                    {CURRENCY_LIST.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.symbol}
                      </option>
                    ))}
                  </select>
                  <input
                    id="review-amount-input"
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    className="amount-hero-input"
                    placeholder="0.00"
                    value={amountStr}
                    onChange={(e) => {
                      setAmountStr(e.target.value);
                      setValidationError(null);
                    }}
                    required
                  />
                </div>

                {validationError && <p className="field-error">{validationError}</p>}

                {/* One-tap OCR detected amount candidates */}
                {draft.parsed.candidates.length > 0 && (
                  <div className="candidates-wrap">
                    <span className="candidates-label">Tap detected amount:</span>
                    <div className="candidates-list">
                      {draft.parsed.candidates.map((cand) => {
                        const selected = Math.abs(numericAmount - cand.value) < 0.005;
                        return (
                          <button
                            key={`${cand.value}-${cand.label}`}
                            type="button"
                            className={`candidate-chip ${selected ? 'selected' : ''}`}
                            onClick={() => {
                              setAmountStr(cand.value.toFixed(2));
                              setValidationError(null);
                            }}
                            title={cand.rawLine}
                          >
                            <span className="candidate-tag">{cand.label}</span>
                            <span className="mono">{formatMoney(cand.value, currency)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Shop Name & Date */}
              <div className="form-row-2">
                <div className="field">
                  <label htmlFor="review-merchant-input" className="field-label field-label-icon">
                    <Store size={13} aria-hidden="true" />
                    Shop Name (商店名稱)
                  </label>
                  <input
                    id="review-merchant-input"
                    type="text"
                    maxLength={120}
                    className="text-input"
                    placeholder="e.g. Siam Square Boutique"
                    value={merchant}
                    onChange={(e) => setMerchant(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="review-date-input" className="field-label">
                    Date
                  </label>
                  <input
                    id="review-date-input"
                    type="date"
                    className="text-input mono"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </div>
              </div>

              {/* Trip selector */}
              {trips.length > 0 && (
                <div className="field">
                  <label htmlFor="review-trip-select" className="field-label field-label-icon">
                    <Luggage size={13} aria-hidden="true" />
                    Trip (旅程)
                  </label>
                  <select
                    id="review-trip-select"
                    className="text-input"
                    value={tripId}
                    onChange={(e) => setTripId(e.target.value)}
                  >
                    <option value="">General / Unassigned</option>
                    {trips.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {t.startDate ? ` (${t.startDate})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Default Receipt Category (used when no line items or for tax/service) */}
              {items.length === 0 && (
                <div className="field">
                  <span className="field-label">Category (分類)</span>
                  <div className="category-pills">
                    {CATEGORY_LIST.map((cat) => {
                      const active = category === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          className={`cat-pill ${active ? 'active' : ''}`}
                          style={
                            active
                              ? {
                                  backgroundColor: cat.softBg,
                                  color: cat.ink,
                                  borderColor: cat.color,
                                }
                              : undefined
                          }
                          onClick={() => setCategory(cat.id)}
                        >
                          <span className="cat-dot" style={{ backgroundColor: cat.color }} />
                          {cat.label} · {cat.zhLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Itemized Descriptions, Chinese Translations & Per-Item Categories */}
              <div className="field">
                <div className="items-header">
                  <span className="field-label">
                    Items · 中文翻譯 &amp; Category ({items.length})
                  </span>
                  <div className="items-actions">
                    {items.length > 0 && (
                      <button
                        id="review-translate-btn"
                        type="button"
                        className="link-btn"
                        disabled={isTranslating}
                        onClick={() => void handleTranslateAllItems()}
                      >
                        <Languages size={13} />
                        {isTranslating ? 'Translating…' : 'Translate 中文'}
                      </button>
                    )}
                    {items.length > 0 && Math.abs(itemsSum - numericAmount) > 0.005 && (
                      <button
                        id="review-use-items-sum-btn"
                        type="button"
                        className="link-btn"
                        onClick={() => setAmountStr(itemsSum.toFixed(2))}
                      >
                        Use sum ({formatMoney(itemsSum, currency)})
                      </button>
                    )}
                    <button
                      id="review-add-item-btn"
                      type="button"
                      className="link-btn"
                      onClick={handleAddItem}
                    >
                      <Plus size={14} /> Add item
                    </button>
                  </div>
                </div>

                {items.length > 0 ? (
                  <div className="line-items-list">
                    {items.map((item) => (
                      <div key={item.id} className="line-item-card">
                        <div className="line-item-top">
                          <input
                            type="text"
                            maxLength={140}
                            className="line-item-name"
                            placeholder="Original item description"
                            aria-label="Original item description"
                            value={item.name}
                            onChange={(e) => handleUpdateItem(item.id, 'name', e.target.value)}
                          />
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            inputMode="decimal"
                            className="line-item-price mono"
                            aria-label="Item amount"
                            value={item.amount || ''}
                            placeholder="0.00"
                            onChange={(e) => handleUpdateItem(item.id, 'amount', e.target.value)}
                          />
                          <button
                            type="button"
                            className="icon-btn icon-btn-xs"
                            onClick={() => handleRemoveItem(item.id)}
                            aria-label="Remove item"
                          >
                            <X size={14} />
                          </button>
                        </div>

                        <div className="line-item-bottom">
                          <input
                            type="text"
                            maxLength={140}
                            className="line-item-zh"
                            placeholder="中文名稱 (Chinese translation)"
                            aria-label="Chinese translation"
                            value={item.chineseName}
                            onChange={(e) =>
                              handleUpdateItem(item.id, 'chineseName', e.target.value)
                            }
                          />
                          <select
                            className="line-item-cat-select"
                            aria-label="Item category"
                            value={item.category}
                            onChange={(e) => handleUpdateItem(item.id, 'category', e.target.value)}
                          >
                            {CATEGORY_LIST.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.label} · {cat.zhLabel}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted-hint">
                    No itemized rows detected. Click &ldquo;Add item&rdquo; to record individual
                    descriptions, Chinese translations, and categories.
                  </p>
                )}
              </div>

              {/* Note */}
              <div className="field">
                <label htmlFor="review-note-input" className="field-label">
                  Note (optional)
                </label>
                <input
                  id="review-note-input"
                  type="text"
                  maxLength={300}
                  className="text-input"
                  placeholder="e.g. Day 2 evening market"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>

              {/* Raw OCR text toggle */}
              {draft.parsed.rawText && (
                <div className="raw-ocr-box">
                  <button
                    type="button"
                    className="raw-ocr-toggle"
                    onClick={() => setShowRawText((s) => !s)}
                  >
                    <span>Raw OCR Text</span>
                    {showRawText ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                  {showRawText && <pre className="raw-ocr-pre">{draft.parsed.rawText}</pre>}
                </div>
              )}
            </div>
          </div>

          <div className="review-footer">
            {isEditing && onDeleteExisting && draft.id ? (
              <button
                id="review-delete-btn"
                type="button"
                className="btn btn-danger-ghost"
                disabled={isSaving}
                onClick={() => onDeleteExisting(draft.id!)}
              >
                <Trash2 size={16} />
                Delete
              </button>
            ) : (
              <button
                id="review-cancel-btn"
                type="button"
                className="btn btn-subtle"
                onClick={onClose}
              >
                Discard
              </button>
            )}

            <button
              id="review-save-btn"
              type="submit"
              className="btn btn-primary"
              disabled={isRescanning || isTranslating || isSaving}
            >
              <Check size={17} />
              {saveLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
