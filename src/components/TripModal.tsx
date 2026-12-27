import { useState } from 'react';
import { Calendar, Check, Luggage, Trash2, X } from 'lucide-react';
import type { CurrencyCode, Trip } from '../types';
import { CURRENCY_LIST } from '../utils/currency';
import type { TripInput } from '../utils/firestoreService';

interface TripModalProps {
  existingTrip: Trip | null;
  defaultCurrency: CurrencyCode;
  isSaving: boolean;
  onClose: () => void;
  onSave: (input: TripInput, existingId?: string) => Promise<void>;
  onDelete?: (trip: Trip) => Promise<void>;
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function TripModal({
  existingTrip,
  defaultCurrency,
  isSaving,
  onClose,
  onSave,
  onDelete,
}: TripModalProps) {
  const [name, setName] = useState(() => existingTrip?.name ?? '');
  const [currency, setCurrency] = useState<CurrencyCode>(
    () => existingTrip?.defaultCurrency ?? defaultCurrency,
  );
  const [startDate, setStartDate] = useState(() => existingTrip?.startDate ?? todayIso());
  const [endDate, setEndDate] = useState(() => existingTrip?.endDate ?? '');
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a trip name (e.g. Bangkok Trip).');
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      setError('End date cannot be earlier than start date.');
      return;
    }
    setError(null);
    await onSave(
      {
        name: name.trim(),
        defaultCurrency: currency,
        startDate,
        endDate,
      },
      existingTrip?.id,
    );
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={existingTrip ? 'Edit trip' : 'Create new trip'}
    >
      <div className="trip-modal">
        <div className="review-header">
          <div className="review-title-wrap">
            <Luggage size={18} className="trip-modal-icon" aria-hidden="true" />
            <h2>{existingTrip ? 'Edit Trip' : 'New Multi-Day Trip'}</h2>
          </div>
          <button
            id="trip-modal-close-btn"
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close trip dialog"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="trip-modal-body">
            <div className="field">
              <label htmlFor="trip-name-input" className="field-label">
                Trip Name (旅程名稱)
              </label>
              <input
                id="trip-name-input"
                type="text"
                maxLength={100}
                className="text-input"
                placeholder="e.g. Bangkok 4-Day Trip"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                autoFocus
                required
              />
            </div>

            <div className="field">
              <label htmlFor="trip-currency-select" className="field-label">
                Default Currency (預設貨幣)
              </label>
              <select
                id="trip-currency-select"
                className="text-input"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-row-2">
              <div className="field">
                <label htmlFor="trip-start-input" className="field-label field-label-icon">
                  <Calendar size={13} aria-hidden="true" />
                  Start Date (Day 1)
                </label>
                <input
                  id="trip-start-input"
                  type="date"
                  className="text-input mono"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setError(null);
                  }}
                />
              </div>

              <div className="field">
                <label htmlFor="trip-end-input" className="field-label">
                  End Date (optional)
                </label>
                <input
                  id="trip-end-input"
                  type="date"
                  className="text-input mono"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setError(null);
                  }}
                />
              </div>
            </div>

            {error && <p className="field-error">{error}</p>}
          </div>

          <div className="review-footer">
            {existingTrip && onDelete ? (
              <button
                id="trip-delete-btn"
                type="button"
                className="btn btn-danger-ghost"
                disabled={isSaving}
                onClick={() => void onDelete(existingTrip)}
              >
                <Trash2 size={16} />
                Delete Trip
              </button>
            ) : (
              <button
                id="trip-cancel-btn"
                type="button"
                className="btn btn-subtle"
                onClick={onClose}
              >
                Cancel
              </button>
            )}

            <button
              id="trip-save-btn"
              type="submit"
              className="btn btn-primary"
              disabled={isSaving}
            >
              <Check size={16} />
              {isSaving ? 'Saving…' : existingTrip ? 'Save Trip' : 'Create Trip'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
