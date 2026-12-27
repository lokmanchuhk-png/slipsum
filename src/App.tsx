import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  ImagePlus,
  Languages,
  Plus,
  ReceiptText,
  ScanLine,
  Search,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { CameraModal } from './components/CameraModal';
import { ExpenseLedger } from './components/ExpenseLedger';
import { ReceiptReviewModal } from './components/ReceiptReviewModal';
import type {
  CurrencyCode,
  DateFilter,
  ExpenseCategory,
  OcrLanguage,
  PendingReviewReceipt,
  ReceiptExpense,
} from './types';
import { CATEGORIES, CURRENCY_LIST, formatMoney } from './utils/currency';
import {
  blobToDataUrl,
  createSampleReceiptDataUrl,
  preprocessReceiptImage,
  type SampleVariant,
} from './utils/imagePreprocess';
import { scanReceiptImage, type OcrProgress } from './utils/ocrService';
import {
  buildTextSummary,
  exportReceiptsToCsv,
  loadOcrLanguage,
  loadPreferredCurrency,
  loadReceipts,
  saveOcrLanguage,
  savePreferredCurrency,
  saveReceipts,
} from './utils/storage';

const SAMPLE_ORDER: SampleVariant[] = ['cafe', 'grocery', 'dinner'];

function makeExpenseId(): string {
  return `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function isWithinDateFilter(isoDate: string, filter: DateFilter): boolean {
  if (filter === 'all') return true;
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (filter === 'today') return isoDate === todayStr;

  const target = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) return true;

  if (filter === 'week') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return target >= start;
  }
  if (filter === 'month') {
    return (
      target.getFullYear() === now.getFullYear() && target.getMonth() === now.getMonth()
    );
  }
  return true;
}

export default function App() {
  const [receipts, setReceipts] = useState<ReceiptExpense[]>(() => loadReceipts());
  const [currency, setCurrency] = useState<CurrencyCode>(() => loadPreferredCurrency());
  const [ocrLang, setOcrLang] = useState<OcrLanguage>(() => loadOcrLanguage());

  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [cameraOpen, setCameraOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [scanningState, setScanningState] = useState<{
    previewUrl: string;
    progress: OcrProgress;
    batchIndex: number;
    batchTotal: number;
  } | null>(null);
  const [isRescanning, setIsRescanning] = useState(false);

  const [reviewQueue, setReviewQueue] = useState<PendingReviewReceipt[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sampleCursor, setSampleCursor] = useState(0);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3000);
  }, []);

  useEffect(() => {
    saveReceipts(receipts);
  }, [receipts]);

  useEffect(() => {
    savePreferredCurrency(currency);
  }, [currency]);

  useEffect(() => {
    saveOcrLanguage(ocrLang);
  }, [ocrLang]);

  const activeDraft = reviewQueue[0] ?? null;

  const processDataUrls = useCallback(
    async (dataUrls: string[]) => {
      if (dataUrls.length === 0) return;
      const drafts: PendingReviewReceipt[] = [];

      for (let i = 0; i < dataUrls.length; i += 1) {
        const sourceDataUrl = dataUrls[i];
        try {
          setScanningState({
            previewUrl: sourceDataUrl,
            progress: { stage: 'Enhancing receipt image…', progress: 5 },
            batchIndex: i + 1,
            batchTotal: dataUrls.length,
          });

          const processed = await preprocessReceiptImage(sourceDataUrl, {
            rotation: 0,
            enhance: true,
          });

          const parsed = await scanReceiptImage(processed.ocrDataUrl, ocrLang, (p) => {
            setScanningState({
              previewUrl: processed.previewDataUrl,
              progress: p,
              batchIndex: i + 1,
              batchTotal: dataUrls.length,
            });
          });

          drafts.push({
            sourceDataUrl,
            previewDataUrl: processed.previewDataUrl,
            thumbnailUrl: processed.thumbnailUrl,
            rotation: 0,
            enhanced: true,
            parsed,
            currency: parsed.detectedCurrency ?? currency,
            note: '',
          });
        } catch (err) {
          console.error('Receipt scan failed:', err);
          showToast('Could not scan one image — you can enter the total manually.');
          drafts.push({
            sourceDataUrl,
            previewDataUrl: sourceDataUrl,
            rotation: 0,
            enhanced: false,
            parsed: {
              merchant: 'Scanned Receipt',
              date: new Date().toISOString().slice(0, 10),
              total: null,
              detectedCurrency: null,
              category: 'other',
              items: [],
              candidates: [],
              rawText: '',
              confidence: 0,
            },
            currency,
            note: '',
          });
        }
      }

      setScanningState(null);
      if (drafts.length > 0) {
        setReviewQueue((prev) => [...prev, ...drafts]);
      }
    },
    [currency, ocrLang, showToast],
  );

  const handleFilesSelected = useCallback(
    async (files: FileList | File[]) => {
      const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) {
        showToast('Please select an image file (JPG, PNG, HEIC/WebP).');
        return;
      }
      const urls = await Promise.all(imageFiles.map((file) => blobToDataUrl(file)));
      await processDataUrls(urls);
    },
    [processDataUrls, showToast],
  );

  const handleRescanActive = useCallback(
    async (nextRotation: number, nextEnhanced: boolean) => {
      const current = reviewQueue[0];
      if (!current?.sourceDataUrl) return;

      setIsRescanning(true);
      try {
        const processed = await preprocessReceiptImage(current.sourceDataUrl, {
          rotation: nextRotation,
          enhance: nextEnhanced,
        });
        const parsed = await scanReceiptImage(processed.ocrDataUrl, ocrLang);

        setReviewQueue((prev) => {
          if (prev.length === 0) return prev;
          const updated: PendingReviewReceipt = {
            ...prev[0],
            rotation: nextRotation,
            enhanced: nextEnhanced,
            previewDataUrl: processed.previewDataUrl,
            thumbnailUrl: processed.thumbnailUrl,
            parsed,
            currency: parsed.detectedCurrency ?? prev[0].currency,
          };
          return [updated, ...prev.slice(1)];
        });
        showToast('Receipt re-scanned.');
      } catch {
        showToast('Re-scan failed. Try adjusting the image or editing directly.');
      } finally {
        setIsRescanning(false);
      }
    },
    [ocrLang, reviewQueue, showToast],
  );

  const handleSaveExpense = useCallback(
    (expenseData: Omit<ReceiptExpense, 'id' | 'createdAt'>, existingId?: string) => {
      if (existingId) {
        setReceipts((prev) =>
          prev.map((r) => (r.id === existingId ? { ...r, ...expenseData } : r)),
        );
        showToast(`Updated ${expenseData.merchant}`);
      } else {
        const newEntry: ReceiptExpense = {
          ...expenseData,
          id: makeExpenseId(),
          createdAt: Date.now(),
        };
        setReceipts((prev) => [newEntry, ...prev]);
        showToast(`Added ${formatMoney(newEntry.amount, newEntry.currency)} from ${newEntry.merchant}`);
      }
      setReviewQueue((prev) => prev.slice(1));
    },
    [showToast],
  );

  const handleDeleteReceipt = useCallback(
    (id: string) => {
      setReceipts((prev) => prev.filter((r) => r.id !== id));
      setReviewQueue((prev) => (prev[0]?.id === id ? prev.slice(1) : prev));
      showToast('Receipt removed');
    },
    [showToast],
  );

  const handleOpenManual = useCallback(() => {
    const today = new Date().toISOString().slice(0, 10);
    setReviewQueue([
      {
        rotation: 0,
        enhanced: false,
        currency,
        note: '',
        parsed: {
          merchant: '',
          date: today,
          total: null,
          detectedCurrency: currency,
          category: 'other',
          items: [],
          candidates: [],
          rawText: '',
          confidence: 0,
        },
      },
    ]);
  }, [currency]);

  const handleSelectExisting = useCallback((receipt: ReceiptExpense) => {
    setReviewQueue([
      {
        id: receipt.id,
        thumbnailUrl: receipt.thumbnailUrl,
        previewDataUrl: receipt.thumbnailUrl,
        rotation: 0,
        enhanced: false,
        currency: receipt.currency,
        note: receipt.note,
        parsed: {
          merchant: receipt.merchant,
          date: receipt.date,
          total: receipt.amount,
          detectedCurrency: receipt.currency,
          category: receipt.category,
          items: receipt.items,
          candidates: [],
          rawText: receipt.rawText ?? '',
          confidence: receipt.confidence ?? 0,
        },
      },
    ]);
  }, []);

  const handleTrySample = useCallback(async () => {
    const variant = SAMPLE_ORDER[sampleCursor % SAMPLE_ORDER.length];
    setSampleCursor((c) => c + 1);
    const dataUrl = createSampleReceiptDataUrl(variant);
    if (dataUrl) {
      await processDataUrls([dataUrl]);
    }
  }, [processDataUrls, sampleCursor]);

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return receipts.filter((r) => {
      if (!isWithinDateFilter(r.date, dateFilter)) return false;
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (q) {
        const matchMerchant = r.merchant.toLowerCase().includes(q);
        const matchNote = r.note.toLowerCase().includes(q);
        const matchItem = r.items.some((i) => i.name.toLowerCase().includes(q));
        if (!matchMerchant && !matchNote && !matchItem) return false;
      }
      return true;
    });
  }, [receipts, dateFilter, categoryFilter, searchQuery]);

  const isFiltered =
    dateFilter !== 'all' || categoryFilter !== 'all' || searchQuery.trim().length > 0;

  // Compute totals (grouped by currency if mixed)
  const totalsByCurrency = useMemo(() => {
    const map = new Map<CurrencyCode, number>();
    for (const r of filteredReceipts) {
      map.set(r.currency, Math.round(((map.get(r.currency) ?? 0) + r.amount) * 100) / 100);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredReceipts]);

  const primaryTotal = useMemo(() => {
    if (totalsByCurrency.length === 0) return { amount: 0, code: currency };
    const preferred = totalsByCurrency.find(([c]) => c === currency);
    if (totalsByCurrency.length === 1) {
      return { amount: totalsByCurrency[0][1], code: totalsByCurrency[0][0] };
    }
    if (preferred) {
      return { amount: preferred[1], code: preferred[0] };
    }
    return { amount: totalsByCurrency[0][1], code: totalsByCurrency[0][0] };
  }, [totalsByCurrency, currency]);

  const allTimeSum = useMemo(() => {
    return Math.round(receipts.reduce((sum, r) => sum + r.amount, 0) * 100) / 100;
  }, [receipts]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<ExpenseCategory, number>();
    let grand = 0;
    for (const r of filteredReceipts) {
      totals.set(r.category, (totals.get(r.category) ?? 0) + r.amount);
      grand += r.amount;
    }
    if (grand <= 0) return [];
    return Array.from(totals.entries())
      .map(([cat, amount]) => ({
        category: cat,
        meta: CATEGORIES[cat],
        amount: Math.round(amount * 100) / 100,
        pct: Math.round((amount / grand) * 100),
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [filteredReceipts]);

  const handleCopySummary = useCallback(async () => {
    const text = buildTextSummary(filteredReceipts, currency);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast('Expense summary copied to clipboard');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('Clipboard access unavailable in this browser');
    }
  }, [currency, filteredReceipts, showToast]);

  const handleClearAll = useCallback(() => {
    if (receipts.length === 0) return;
    if (window.confirm(`Clear all ${receipts.length} saved receipts? This cannot be undone.`)) {
      setReceipts([]);
      showToast('All receipts cleared');
    }
  }, [receipts.length, showToast]);

  return (
    <div className="app-shell">
      {/* Hidden native inputs for direct phone camera and gallery upload */}
      <input
        ref={cameraInputRef}
        id="native-camera-input"
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleFilesSelected(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={uploadInputRef}
        id="file-upload-input"
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleFilesSelected(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Top Navigation */}
      <header className="top-bar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <ReceiptText size={20} strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="brand-title">SlipSum</h1>
            <p className="brand-sub">On-device receipt scanner &amp; expense tally</p>
          </div>
        </div>

        <div className="top-actions">
          <label className="sr-only" htmlFor="global-currency-select">
            Default currency
          </label>
          <select
            id="global-currency-select"
            className="header-select"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            title="Default currency"
          >
            {CURRENCY_LIST.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} ({c.symbol})
              </option>
            ))}
          </select>

          {receipts.length > 0 && (
            <>
              <button
                id="copy-summary-btn"
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => void handleCopySummary()}
                title="Copy plain-text summary"
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span className="hide-xs">{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                id="export-csv-btn"
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => {
                  exportReceiptsToCsv(filteredReceipts);
                  showToast('CSV exported');
                }}
                title="Download CSV spreadsheet"
              >
                <Download size={15} />
                <span className="hide-xs">CSV</span>
              </button>
            </>
          )}
        </div>
      </header>

      <main className="main-container">
        {/* Hero Receipt Total Card */}
        <section className="summary-card" aria-label="Total expenses summary">
          <div className="summary-top">
            <div>
              <span className="summary-eyebrow">
                {isFiltered ? 'Filtered Expenses Sum' : 'Total Expenses Sum'}
              </span>
              <div id="grand-total-display" className="grand-total mono">
                {formatMoney(primaryTotal.amount, primaryTotal.code)}
              </div>
              {totalsByCurrency.length > 1 && (
                <div className="mixed-currency-note">
                  Other currencies:{' '}
                  {totalsByCurrency
                    .filter(([code]) => code !== primaryTotal.code)
                    .map(([code, amt]) => formatMoney(amt, code))
                    .join(' · ')}
                </div>
              )}
            </div>

            <div className="summary-stats">
              <div className="stat-block">
                <span className="stat-label">Receipts</span>
                <span id="receipt-count-display" className="stat-value mono">
                  {filteredReceipts.length}
                </span>
              </div>
              <div className="stat-block">
                <span className="stat-label">Average</span>
                <span className="stat-value mono">
                  {formatMoney(
                    filteredReceipts.length > 0
                      ? primaryTotal.amount / filteredReceipts.length
                      : 0,
                    primaryTotal.code,
                  )}
                </span>
              </div>
            </div>
          </div>

          {categoryBreakdown.length > 0 && (
            <div className="breakdown-section">
              <div className="breakdown-bar" role="img" aria-label="Spending by category">
                {categoryBreakdown.map((seg) => (
                  <div
                    key={seg.category}
                    className="breakdown-segment"
                    style={{
                      width: `${Math.max(seg.pct, 3)}%`,
                      backgroundColor: seg.meta.color,
                    }}
                    title={`${seg.meta.label}: ${formatMoney(seg.amount, primaryTotal.code)} (${seg.pct}%)`}
                  />
                ))}
              </div>
              <div className="breakdown-legend">
                {categoryBreakdown.map((seg) => (
                  <button
                    key={seg.category}
                    type="button"
                    className={`legend-item ${categoryFilter === seg.category ? 'active' : ''}`}
                    onClick={() =>
                      setCategoryFilter((prev) =>
                        prev === seg.category ? 'all' : seg.category,
                      )
                    }
                  >
                    <span
                      className="cat-dot"
                      style={{ backgroundColor: seg.meta.color }}
                    />
                    <span>{seg.meta.label}</span>
                    <span className="mono legend-amt">
                      {formatMoney(seg.amount, primaryTotal.code)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="receipt-perforation" aria-hidden="true" />
        </section>

        {/* Capture & OCR Dropzone Card */}
        <section
          className={`capture-card ${isDragging ? 'dragging' : ''}`}
          aria-label="Capture or upload receipt"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              void handleFilesSelected(e.dataTransfer.files);
            }
          }}
        >
          <div className="capture-primary-row">
            <button
              id="take-photo-btn"
              type="button"
              className="btn btn-primary btn-lg capture-cta"
              disabled={Boolean(scanningState)}
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera size={20} />
              <span>Take Receipt Photo</span>
            </button>

            <button
              id="upload-photo-btn"
              type="button"
              className="btn btn-secondary btn-lg"
              disabled={Boolean(scanningState)}
              onClick={() => uploadInputRef.current?.click()}
            >
              <ImagePlus size={19} />
              <span>Upload Photo(s)</span>
            </button>
          </div>

          <div className="capture-secondary-row">
            <div className="capture-tools-left">
              <button
                id="live-camera-btn"
                type="button"
                className="btn btn-subtle btn-sm"
                disabled={Boolean(scanningState)}
                onClick={() => setCameraOpen(true)}
              >
                <Video size={14} />
                Live Viewfinder
              </button>

              <button
                id="manual-add-btn"
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={handleOpenManual}
              >
                <Plus size={14} />
                Manual Entry
              </button>

              <button
                id="try-sample-btn"
                type="button"
                className="btn btn-subtle btn-sm"
                disabled={Boolean(scanningState)}
                onClick={() => void handleTrySample()}
              >
                <Sparkles size={14} />
                Try Sample Receipt
              </button>
            </div>

            <div className="lang-picker">
              <Languages size={14} className="muted-icon" aria-hidden="true" />
              <label htmlFor="ocr-lang-select" className="sr-only">
                OCR language
              </label>
              <select
                id="ocr-lang-select"
                className="lang-select"
                value={ocrLang}
                onChange={(e) => setOcrLang(e.target.value as OcrLanguage)}
                title="Receipt text recognition language"
              >
                <option value="eng">OCR: English (Fast)</option>
                <option value="eng+chi_tra">OCR: EN + 繁體中文</option>
                <option value="eng+chi_sim">OCR: EN + 简体中文</option>
                <option value="eng+tha">OCR: EN + ไทย (Thai)</option>
              </select>
            </div>
          </div>

          {/* Active OCR Scan Progress */}
          {scanningState && (
            <div className="scan-progress-card" role="status" aria-live="polite">
              <img
                src={scanningState.previewUrl}
                alt="Scanning receipt"
                className="scan-thumb"
              />
              <div className="scan-progress-body">
                <div className="scan-progress-top">
                  <span className="scan-stage">
                    <ScanLine size={15} className="spin-slow" />
                    {scanningState.progress.stage}
                    {scanningState.batchTotal > 1 &&
                      ` (${scanningState.batchIndex}/${scanningState.batchTotal})`}
                  </span>
                  <span className="mono scan-pct">{scanningState.progress.progress}%</span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${Math.max(8, scanningState.progress.progress)}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {isDragging && (
            <div className="drop-overlay">Drop receipt image(s) to scan with OCR</div>
          )}
        </section>

        {/* Ledger Section */}
        <section className="ledger-section" aria-label="Receipt ledger">
          <div className="ledger-toolbar">
            <div className="ledger-heading-row">
              <h2>Receipts</h2>
              {isFiltered && receipts.length > 0 && (
                <span className="filter-summary-note mono">
                  All-time: {formatMoney(allTimeSum, currency)}
                </span>
              )}
            </div>

            {receipts.length > 0 && (
              <div className="filter-controls">
                <div className="search-wrap">
                  <Search size={15} className="search-icon" aria-hidden="true" />
                  <input
                    id="ledger-search-input"
                    type="search"
                    className="search-input"
                    placeholder="Search store or item…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="search-clear"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div className="period-tabs" role="tablist" aria-label="Filter by date">
                  {(
                    [
                      ['all', 'All'],
                      ['today', 'Today'],
                      ['week', '7 Days'],
                      ['month', 'Month'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      role="tab"
                      aria-selected={dateFilter === val}
                      className={`period-tab ${dateFilter === val ? 'active' : ''}`}
                      onClick={() => setDateFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {categoryFilter !== 'all' && (
                  <button
                    type="button"
                    className="clear-cat-chip"
                    onClick={() => setCategoryFilter('all')}
                  >
                    {CATEGORIES[categoryFilter].label} <X size={12} />
                  </button>
                )}
              </div>
            )}
          </div>

          <ExpenseLedger
            receipts={filteredReceipts}
            totalCount={receipts.length}
            onSelect={handleSelectExisting}
            onDelete={handleDeleteReceipt}
            onTrySample={() => void handleTrySample()}
          />

          {receipts.length > 0 && (
            <div className="ledger-footer">
              <span className="privacy-note">
                100% on-device OCR — photos &amp; expenses stay in your browser.
              </span>
              <button
                id="clear-all-btn"
                type="button"
                className="link-btn danger"
                onClick={handleClearAll}
              >
                <Trash2 size={13} />
                Clear all
              </button>
            </div>
          )}
        </section>
      </main>

      {/* Live Camera Viewfinder Modal */}
      <CameraModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(dataUrl) => {
          setCameraOpen(false);
          void processDataUrls([dataUrl]);
        }}
        onFallbackFilePick={() => cameraInputRef.current?.click()}
      />

      {/* Receipt Review & Edit Modal */}
      {activeDraft && (
        <ReceiptReviewModal
          key={`${activeDraft.id ?? 'new'}-${activeDraft.rotation}-${String(activeDraft.enhanced)}-${activeDraft.parsed.rawText.length}-${reviewQueue.length}`}
          draft={activeDraft}
          queueRemaining={Math.max(0, reviewQueue.length - 1)}
          isRescanning={isRescanning}
          onClose={() => setReviewQueue((prev) => prev.slice(1))}
          onRescan={handleRescanActive}
          onSave={handleSaveExpense}
          onDeleteExisting={handleDeleteReceipt}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
