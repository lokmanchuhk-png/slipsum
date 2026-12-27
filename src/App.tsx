import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CalendarDays,
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Languages,
  LayoutGrid,
  LogIn,
  LogOut,
  Luggage,
  Pencil,
  Plus,
  ReceiptText,
  ScanLine,
  Search,
  Sparkles,
  Store,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { CameraModal } from './components/CameraModal';
import { CategoryGroupView } from './components/CategoryGroupView';
import { DayGroupView } from './components/DayGroupView';
import { ExpenseLedger } from './components/ExpenseLedger';
import { ReceiptReviewModal } from './components/ReceiptReviewModal';
import { TripModal } from './components/TripModal';
import {
  auth,
  getStandaloneBrowserUrl,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import type {
  CurrencyCode,
  DateFilter,
  ExpenseCategory,
  LedgerViewMode,
  OcrLanguage,
  ParsedReceipt,
  PendingReviewReceipt,
  ReceiptExpense,
  Trip,
} from './types';
import { CATEGORIES, CURRENCY_LIST, formatMoney } from './utils/currency';
import {
  createTripInDb,
  deleteReceiptInDb,
  deleteReceiptsBatchInDb,
  deleteTripInDb,
  saveReceiptInDb,
  subscribeReceipts,
  subscribeTrips,
  updateTripInDb,
  type TripInput,
} from './utils/firestoreService';
import { flattenReceiptEntries } from './utils/grouping';
import {
  blobToDataUrl,
  createSampleReceiptDataUrl,
  preprocessReceiptImage,
  type SampleVariant,
} from './utils/imagePreprocess';
import { scanReceiptImage, type OcrProgress } from './utils/ocrService';
import { guessItemCategory } from './utils/receiptParser';
import {
  buildTextSummary,
  exportReceiptsToCsv,
  loadOcrLanguage,
  loadPreferredCurrency,
  saveOcrLanguage,
  savePreferredCurrency,
} from './utils/storage';
import { translateBatchToChinese } from './utils/translator';

const SAMPLE_ORDER: SampleVariant[] = ['bangkok', 'cafe', 'grocery'];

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

async function enrichParsedItemsWithChinese(parsed: ParsedReceipt): Promise<ParsedReceipt> {
  if (parsed.items.length === 0) return parsed;
  try {
    const names = parsed.items.map((item) => item.name);
    const translations = await translateBatchToChinese(names);
    const enrichedItems = parsed.items.map((item, idx) => {
      const zh = translations[idx] ?? '';
      return {
        ...item,
        chineseName: zh,
        category: guessItemCategory(item.name, zh, parsed.category),
      };
    });

    const spendByCat = new Map<ExpenseCategory, number>();
    for (const item of enrichedItems) {
      spendByCat.set(item.category, (spendByCat.get(item.category) ?? 0) + item.amount);
    }
    const topCat = Array.from(spendByCat.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];

    return {
      ...parsed,
      category: topCat ?? parsed.category,
      items: enrichedItems,
    };
  } catch {
    return parsed;
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authNotice, setAuthNotice] = useState<{
    message: string;
    showExternalLink: boolean;
  } | null>(null);

  const [trips, setTrips] = useState<Trip[]>([]);
  const [receipts, setReceipts] = useState<ReceiptExpense[]>([]);
  const [activeTripId, setActiveTripId] = useState<string>('all');

  const [currency, setCurrency] = useState<CurrencyCode>(() => loadPreferredCurrency());
  const [ocrLang, setOcrLang] = useState<OcrLanguage>(() => loadOcrLanguage());

  const [viewMode, setViewMode] = useState<LedgerViewMode>('days');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [cameraOpen, setCameraOpen] = useState(false);
  const [tripModalState, setTripModalState] = useState<{
    open: boolean;
    editing: Trip | null;
  }>({ open: false, editing: null });
  const [isSavingTrip, setIsSavingTrip] = useState(false);
  const [isSavingReceipt, setIsSavingReceipt] = useState(false);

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
    }, 3200);
  }, []);

  // Auth listener + gated real-time subscriptions
  useEffect(() => {
    let unsubTrips: (() => void) | null = null;
    let unsubReceipts: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      unsubTrips?.();
      unsubReceipts?.();
      unsubTrips = null;
      unsubReceipts = null;

      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setTrips([]);
        setReceipts([]);
        setActiveTripId('all');
        return;
      }

      setAuthNotice(null);
      unsubTrips = subscribeTrips(
        nextUser.uid,
        (nextTrips) => {
          setTrips(nextTrips);
          setActiveTripId((prev) => {
            if (prev === 'all') return prev;
            return nextTrips.some((t) => t.id === prev) ? prev : 'all';
          });
        },
        () => showToast('Could not sync trips. Check your connection and reload.'),
      );

      unsubReceipts = subscribeReceipts(
        nextUser.uid,
        (nextReceipts) => {
          setReceipts(nextReceipts);
        },
        () => showToast('Could not sync receipts. Check your connection and reload.'),
      );
    });

    return () => {
      unsubAuth();
      unsubTrips?.();
      unsubReceipts?.();
    };
  }, [showToast]);

  useEffect(() => {
    savePreferredCurrency(currency);
  }, [currency]);

  useEffect(() => {
    saveOcrLanguage(ocrLang);
  }, [ocrLang]);

  const activeTrip = useMemo(
    () => (activeTripId === 'all' ? null : trips.find((t) => t.id === activeTripId) ?? null),
    [trips, activeTripId],
  );

  const activeDraft = reviewQueue[0] ?? null;

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    const result = await signInWithGoogle();
    if (result.user) {
      setAuthNotice(null);
      return result.user;
    }
    if (result.errorMessage) {
      setAuthNotice({
        message: result.errorMessage,
        showExternalLink: Boolean(result.needsExternalBrowser),
      });
    }
    return null;
  }, []);

  const handleHeaderSignIn = useCallback(async () => {
    const signedIn = await ensureSignedIn();
    if (signedIn) {
      showToast(`Signed in as ${signedIn.displayName || signedIn.email}`);
    }
  }, [ensureSignedIn, showToast]);

  const handleHeaderSignOut = useCallback(async () => {
    await signOutUser();
    showToast('Signed out');
  }, [showToast]);

  const handleSelectTrip = useCallback((tripId: string) => {
    setActiveTripId(tripId);
    if (tripId !== 'all') {
      const found = trips.find((t) => t.id === tripId);
      if (found) {
        setCurrency(found.defaultCurrency);
      }
    }
  }, [trips]);

  const handleSaveTrip = useCallback(
    async (input: TripInput, existingId?: string) => {
      setIsSavingTrip(true);
      try {
        const authedUser = await ensureSignedIn();
        if (!authedUser) return;

        if (existingId) {
          await updateTripInDb(existingId, input);
          setCurrency(input.defaultCurrency);
          showToast(`Updated trip "${input.name}"`);
        } else {
          const newId = await createTripInDb(authedUser.uid, input);
          setActiveTripId(newId);
          setCurrency(input.defaultCurrency);
          showToast(`Created trip "${input.name}"`);
        }
        setTripModalState({ open: false, editing: null });
      } catch {
        showToast('Could not save trip. Please try again.');
      } finally {
        setIsSavingTrip(false);
      }
    },
    [ensureSignedIn, showToast],
  );

  const handleDeleteTrip = useCallback(
    async (trip: Trip) => {
      const linked = receipts.filter((r) => r.tripId === trip.id);
      const msg =
        linked.length > 0
          ? `Delete trip "${trip.name}"? Its ${linked.length} receipt(s) will stay saved under All Trips.`
          : `Delete trip "${trip.name}"?`;
      if (!window.confirm(msg)) return;

      setIsSavingTrip(true);
      try {
        await deleteTripInDb(trip.id, linked);
        if (activeTripId === trip.id) {
          setActiveTripId('all');
        }
        setTripModalState({ open: false, editing: null });
        showToast(`Deleted trip "${trip.name}"`);
      } catch {
        showToast('Could not delete trip.');
      } finally {
        setIsSavingTrip(false);
      }
    },
    [activeTripId, receipts, showToast],
  );

  const processDataUrls = useCallback(
    async (dataUrls: string[]) => {
      if (dataUrls.length === 0) return;
      const drafts: PendingReviewReceipt[] = [];
      const defaultTripId = activeTripId === 'all' ? '' : activeTripId;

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

          const rawParsed = await scanReceiptImage(processed.ocrDataUrl, ocrLang, (p) => {
            setScanningState({
              previewUrl: processed.previewDataUrl,
              progress: {
                stage: p.stage,
                progress: Math.min(88, Math.round(p.progress * 0.88)),
              },
              batchIndex: i + 1,
              batchTotal: dataUrls.length,
            });
          });

          setScanningState({
            previewUrl: processed.previewDataUrl,
            progress: { stage: 'Translating items to 中文 & categorizing…', progress: 93 },
            batchIndex: i + 1,
            batchTotal: dataUrls.length,
          });

          const parsed = await enrichParsedItemsWithChinese(rawParsed);

          drafts.push({
            tripId: defaultTripId,
            sourceDataUrl,
            previewDataUrl: processed.previewDataUrl,
            thumbnailUrl: processed.thumbnailUrl,
            rotation: 0,
            enhanced: true,
            parsed,
            currency: parsed.detectedCurrency ?? activeTrip?.defaultCurrency ?? currency,
            note: '',
          });
        } catch (err) {
          console.error('Receipt scan failed:', err);
          showToast('Could not scan one image — you can enter the total manually.');
          drafts.push({
            tripId: defaultTripId,
            sourceDataUrl,
            previewDataUrl: sourceDataUrl,
            rotation: 0,
            enhanced: false,
            parsed: {
              merchant: 'Scanned Shop',
              date: new Date().toISOString().slice(0, 10),
              total: null,
              detectedCurrency: null,
              category: 'other',
              items: [],
              candidates: [],
              rawText: '',
              confidence: 0,
            },
            currency: activeTrip?.defaultCurrency ?? currency,
            note: '',
          });
        }
      }

      setScanningState(null);
      if (drafts.length > 0) {
        setReviewQueue((prev) => [...prev, ...drafts]);
      }
    },
    [activeTrip, activeTripId, currency, ocrLang, showToast],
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
        const rawParsed = await scanReceiptImage(processed.ocrDataUrl, ocrLang);
        const parsed = await enrichParsedItemsWithChinese(rawParsed);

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
        showToast('Receipt re-scanned & translated.');
      } catch {
        showToast('Re-scan failed. Try adjusting the image or editing directly.');
      } finally {
        setIsRescanning(false);
      }
    },
    [ocrLang, reviewQueue, showToast],
  );

  const handleSaveExpense = useCallback(
    async (
      expenseData: Omit<ReceiptExpense, 'id' | 'createdAt' | 'ownerId' | 'updatedAt'>,
      existingId?: string,
    ) => {
      setIsSavingReceipt(true);
      try {
        const authedUser = await ensureSignedIn();
        if (!authedUser) return;

        const existing = existingId
          ? receipts.find((r) => r.id === existingId)
          : undefined;

        await saveReceiptInDb(
          authedUser.uid,
          expenseData,
          existing ? { id: existing.id, createdAt: existing.createdAt } : undefined,
        );

        showToast(
          existingId
            ? `Saved changes to ${expenseData.merchant}`
            : `Saved ${formatMoney(expenseData.amount, expenseData.currency)} from ${expenseData.merchant}`,
        );
        setReviewQueue((prev) => prev.slice(1));
      } catch {
        showToast('Could not save receipt. Please try again.');
      } finally {
        setIsSavingReceipt(false);
      }
    },
    [ensureSignedIn, receipts, showToast],
  );

  const handleDeleteReceipt = useCallback(
    async (id: string) => {
      try {
        await deleteReceiptInDb(id);
        setReviewQueue((prev) => (prev[0]?.id === id ? prev.slice(1) : prev));
        showToast('Receipt removed');
      } catch {
        showToast('Could not remove receipt.');
      }
    },
    [showToast],
  );

  const handleOpenManual = useCallback(() => {
    const today = new Date().toISOString().slice(0, 10);
    setReviewQueue([
      {
        tripId: activeTripId === 'all' ? '' : activeTripId,
        rotation: 0,
        enhanced: false,
        currency: activeTrip?.defaultCurrency ?? currency,
        note: '',
        parsed: {
          merchant: '',
          date: today,
          total: null,
          detectedCurrency: activeTrip?.defaultCurrency ?? currency,
          category: 'food',
          items: [],
          candidates: [],
          rawText: '',
          confidence: 0,
        },
      },
    ]);
  }, [activeTrip?.defaultCurrency, activeTripId, currency]);

  const handleSelectExisting = useCallback((receipt: ReceiptExpense) => {
    setReviewQueue([
      {
        id: receipt.id,
        tripId: receipt.tripId ?? '',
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

  // Receipts scoped to selected trip
  const tripReceipts = useMemo(
    () =>
      activeTripId === 'all'
        ? receipts
        : receipts.filter((r) => r.tripId === activeTripId),
    [receipts, activeTripId],
  );

  // Receipts matching date filter within active trip
  const dateFilteredReceipts = useMemo(
    () => tripReceipts.filter((r) => isWithinDateFilter(r.date, dateFilter)),
    [tripReceipts, dateFilter],
  );

  // Item-level entries matching trip + date + category + search
  const filteredEntries = useMemo(
    () => flattenReceiptEntries(dateFilteredReceipts, categoryFilter, searchQuery),
    [dateFilteredReceipts, categoryFilter, searchQuery],
  );

  // Receipt-level list matching trip + date + category + search
  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateFilteredReceipts.filter((r) => {
      if (categoryFilter !== 'all') {
        const hasCat =
          r.items.length > 0
            ? r.items.some((i) => i.category === categoryFilter)
            : r.category === categoryFilter;
        if (!hasCat) return false;
      }
      if (q) {
        const matchMerchant = r.merchant.toLowerCase().includes(q);
        const matchNote = r.note.toLowerCase().includes(q);
        const matchItem = r.items.some(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            i.chineseName.toLowerCase().includes(q),
        );
        if (!matchMerchant && !matchNote && !matchItem) return false;
      }
      return true;
    });
  }, [dateFilteredReceipts, categoryFilter, searchQuery]);

  const isFiltered =
    dateFilter !== 'all' || categoryFilter !== 'all' || searchQuery.trim().length > 0;

  // Compute totals from filteredEntries
  const totalsByCurrency = useMemo(() => {
    const map = new Map<CurrencyCode, number>();
    for (const entry of filteredEntries) {
      map.set(
        entry.currency,
        Math.round(((map.get(entry.currency) ?? 0) + entry.amount) * 100) / 100,
      );
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredEntries]);

  const displayCurrency = activeTrip?.defaultCurrency ?? currency;

  const primaryTotal = useMemo(() => {
    if (totalsByCurrency.length === 0) return { amount: 0, code: displayCurrency };
    const preferred = totalsByCurrency.find(([c]) => c === displayCurrency);
    if (totalsByCurrency.length === 1) {
      return { amount: totalsByCurrency[0][1], code: totalsByCurrency[0][0] };
    }
    if (preferred) {
      return { amount: preferred[1], code: preferred[0] };
    }
    return { amount: totalsByCurrency[0][1], code: totalsByCurrency[0][0] };
  }, [totalsByCurrency, displayCurrency]);

  const tripTotalText = useMemo(() => {
    const map = new Map<CurrencyCode, number>();
    for (const r of tripReceipts) {
      map.set(r.currency, Math.round(((map.get(r.currency) ?? 0) + r.amount) * 100) / 100);
    }
    if (map.size === 0) return formatMoney(0, displayCurrency);
    return Array.from(map.entries())
      .map(([c, amt]) => formatMoney(amt, c))
      .join(' + ');
  }, [tripReceipts, displayCurrency]);

  // Number of distinct days covered in the current filtered trip
  const distinctDayCount = useMemo(() => {
    return new Set(filteredReceipts.map((r) => r.date)).size;
  }, [filteredReceipts]);

  const breakdownEntries = useMemo(
    () => flattenReceiptEntries(dateFilteredReceipts, 'all', searchQuery),
    [dateFilteredReceipts, searchQuery],
  );

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<ExpenseCategory, Map<CurrencyCode, number>>();
    const weights = new Map<ExpenseCategory, number>();
    let grandWeight = 0;

    for (const entry of breakdownEntries) {
      const curMap = totals.get(entry.category) ?? new Map<CurrencyCode, number>();
      curMap.set(
        entry.currency,
        Math.round(((curMap.get(entry.currency) ?? 0) + entry.amount) * 100) / 100,
      );
      totals.set(entry.category, curMap);

      const w = Math.max(0, entry.amount);
      weights.set(entry.category, (weights.get(entry.category) ?? 0) + w);
      grandWeight += w;
    }

    if (grandWeight <= 0) return [];

    return Array.from(totals.entries())
      .map(([cat, curMap]) => {
        const w = weights.get(cat) ?? 0;
        const amtText = Array.from(curMap.entries())
          .map(([c, a]) => formatMoney(a, c))
          .join(' + ');
        return {
          category: cat,
          meta: CATEGORIES[cat],
          amountText: amtText,
          weight: w,
          pct: Math.round((w / grandWeight) * 100),
        };
      })
      .sort((a, b) => b.weight - a.weight);
  }, [breakdownEntries]);

  const totalItemCount = useMemo(
    () => filteredEntries.filter((e) => !e.isAdjustment).length,
    [filteredEntries],
  );

  const handleCopySummary = useCallback(async () => {
    const text = buildTextSummary(filteredReceipts, displayCurrency, activeTrip?.name);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast('Expense summary copied to clipboard');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('Clipboard access unavailable in this browser');
    }
  }, [activeTrip?.name, displayCurrency, filteredReceipts, showToast]);

  const handleClearCurrentScope = useCallback(async () => {
    if (tripReceipts.length === 0) return;
    const scopeLabel = activeTrip
      ? `all ${tripReceipts.length} receipt(s) in "${activeTrip.name}"`
      : `all ${tripReceipts.length} saved receipt(s)`;
    if (!window.confirm(`Delete ${scopeLabel}? This cannot be undone.`)) return;

    try {
      await deleteReceiptsBatchInDb(tripReceipts.map((r) => r.id));
      showToast('Receipts cleared');
    } catch {
      showToast('Could not clear receipts.');
    }
  }, [activeTrip, showToast, tripReceipts]);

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
            <p className="brand-sub">Multi-day trip receipts · 中文翻譯 · Category Sum</p>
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

          {tripReceipts.length > 0 && (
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
                  exportReceiptsToCsv(filteredReceipts, trips, activeTrip?.name);
                  showToast('CSV exported');
                }}
                title="Download itemized CSV spreadsheet"
              >
                <Download size={15} />
                <span className="hide-xs">CSV</span>
              </button>
            </>
          )}

          {authReady &&
            (user ? (
              <div className="user-chip">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Account avatar'}
                    className="user-avatar"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="user-avatar-fallback">
                    {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <button
                  id="sign-out-btn"
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() => void handleHeaderSignOut()}
                  title={`Signed in as ${user.email || user.displayName}`}
                >
                  <LogOut size={14} />
                  <span className="hide-xs">Sign out</span>
                </button>
              </div>
            ) : (
              <button
                id="sign-in-btn"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleHeaderSignIn()}
              >
                <LogIn size={14} />
                <span>Sign in with Google</span>
              </button>
            ))}
        </div>
      </header>

      <main className="main-container">
        {/* Sign-in / Embedded browser notice banner */}
        {authNotice && (
          <div className="auth-alert" role="alert">
            <p>{authNotice.message}</p>
            <div className="auth-alert-actions">
              {authNotice.showExternalLink && (
                <a
                  href={getStandaloneBrowserUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-sm"
                >
                  <ExternalLink size={14} />
                  Open in Browser to Sign In
                </a>
              )}
              <button
                type="button"
                className="icon-btn icon-btn-xs"
                onClick={() => setAuthNotice(null)}
                aria-label="Dismiss notice"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Multi-Day Trip Selector Bar */}
        <section className="trip-bar" aria-label="Trip workspaces">
          <div className="trip-bar-scroll">
            <button
              id="trip-all-btn"
              type="button"
              className={`trip-pill ${activeTripId === 'all' ? 'active' : ''}`}
              onClick={() => handleSelectTrip('all')}
            >
              <Luggage size={14} />
              <span>All Trips</span>
              <span className="trip-pill-count mono">{receipts.length}</span>
            </button>

            {trips.map((trip) => {
              const count = receipts.filter((r) => r.tripId === trip.id).length;
              const isSelected = activeTripId === trip.id;
              return (
                <button
                  key={trip.id}
                  type="button"
                  className={`trip-pill ${isSelected ? 'active' : ''}`}
                  onClick={() => handleSelectTrip(trip.id)}
                >
                  <span>{trip.name}</span>
                  <span className="trip-pill-count mono">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="trip-bar-actions">
            {activeTrip && (
              <button
                id="edit-trip-btn"
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => setTripModalState({ open: true, editing: activeTrip })}
                title="Edit trip details"
              >
                <Pencil size={13} />
                <span className="hide-xs">Edit Trip</span>
              </button>
            )}
            <button
              id="new-trip-btn"
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => setTripModalState({ open: true, editing: null })}
            >
              <Plus size={14} />
              <span>New Trip</span>
            </button>
          </div>
        </section>

        {/* Hero Receipt Total Card */}
        <section className="summary-card" aria-label="Total expenses summary">
          <div className="summary-top">
            <div>
              <span className="summary-eyebrow">
                {activeTrip ? `${activeTrip.name}` : 'All Trips'}
                {activeTrip?.startDate
                  ? ` · ${activeTrip.startDate}${activeTrip.endDate ? ` → ${activeTrip.endDate}` : ''}`
                  : ''}
                {categoryFilter !== 'all'
                  ? ` · ${CATEGORIES[categoryFilter].label} (${CATEGORIES[categoryFilter].zhLabel})`
                  : ''}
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
              {authReady && !user && (
                <p className="sync-prompt-hint">
                  Scan receipts anytime — sign in with Google to save &amp; sync your multi-day
                  trips across devices.
                </p>
              )}
            </div>

            <div className="summary-stats">
              <div className="stat-block">
                <span className="stat-label">Days</span>
                <span id="day-count-display" className="stat-value mono">
                  {distinctDayCount}
                </span>
              </div>
              <div className="stat-block">
                <span className="stat-label">Receipts</span>
                <span id="receipt-count-display" className="stat-value mono">
                  {filteredReceipts.length}
                </span>
              </div>
              <div className="stat-block">
                <span className="stat-label">Items</span>
                <span id="item-count-display" className="stat-value mono">
                  {totalItemCount}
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
                    title={`${seg.meta.label} (${seg.meta.zhLabel}): ${seg.amountText} (${seg.pct}%)`}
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
                    <span>
                      {seg.meta.label} {seg.meta.zhLabel}
                    </span>
                    <span className="mono legend-amt">{seg.amountText}</span>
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

        {/* Ledger / Day / Category Groups Section */}
        <section className="ledger-section" aria-label="Recorded expenses">
          <div className="ledger-toolbar">
            <div className="ledger-heading-row">
              <div className="view-switcher" role="tablist" aria-label="Expense view mode">
                <button
                  id="view-days-tab"
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'days'}
                  className={`view-tab ${viewMode === 'days' ? 'active' : ''}`}
                  onClick={() => setViewMode('days')}
                >
                  <CalendarDays size={14} />
                  By Day (按日期)
                </button>
                <button
                  id="view-categories-tab"
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'categories'}
                  className={`view-tab ${viewMode === 'categories' ? 'active' : ''}`}
                  onClick={() => setViewMode('categories')}
                >
                  <LayoutGrid size={14} />
                  By Category (按分類)
                </button>
                <button
                  id="view-receipts-tab"
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'receipts'}
                  className={`view-tab ${viewMode === 'receipts' ? 'active' : ''}`}
                  onClick={() => setViewMode('receipts')}
                >
                  <Store size={14} />
                  By Shop (按商店)
                </button>
              </div>

              {isFiltered && tripReceipts.length > 0 && (
                <span className="filter-summary-note mono">
                  Trip total: {tripTotalText}
                </span>
              )}
            </div>

            {tripReceipts.length > 0 && (
              <div className="filter-controls">
                <div className="search-wrap">
                  <Search size={15} className="search-icon" aria-hidden="true" />
                  <input
                    id="ledger-search-input"
                    type="search"
                    className="search-input"
                    placeholder="Search shop, item, or 中文…"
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
                    {CATEGORIES[categoryFilter].label} · {CATEGORIES[categoryFilter].zhLabel}{' '}
                    <X size={12} />
                  </button>
                )}
              </div>
            )}
          </div>

          {viewMode === 'days' ? (
            <DayGroupView
              receipts={filteredReceipts}
              totalReceiptCount={tripReceipts.length}
              activeTrip={activeTrip}
              categoryFilter={categoryFilter}
              onSelectReceipt={handleSelectExisting}
              onTrySample={() => void handleTrySample()}
            />
          ) : viewMode === 'categories' ? (
            <CategoryGroupView
              receipts={dateFilteredReceipts}
              totalReceiptCount={tripReceipts.length}
              categoryFilter={categoryFilter}
              searchQuery={searchQuery}
              onSelectReceipt={handleSelectExisting}
              onTrySample={() => void handleTrySample()}
            />
          ) : (
            <ExpenseLedger
              receipts={filteredReceipts}
              totalCount={tripReceipts.length}
              onSelect={handleSelectExisting}
              onDelete={(id) => void handleDeleteReceipt(id)}
              onTrySample={() => void handleTrySample()}
            />
          )}

          {tripReceipts.length > 0 && (
            <div className="ledger-footer">
              <span className="privacy-note">
                Synced to your account. Tap any item or receipt to edit.
              </span>
              <button
                id="clear-all-btn"
                type="button"
                className="link-btn danger"
                onClick={() => void handleClearCurrentScope()}
              >
                <Trash2 size={13} />
                {activeTrip ? 'Clear trip receipts' : 'Clear all'}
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

      {/* Create / Edit Trip Modal */}
      {tripModalState.open && (
        <TripModal
          key={tripModalState.editing?.id ?? 'new-trip'}
          existingTrip={tripModalState.editing}
          defaultCurrency={currency}
          isSaving={isSavingTrip}
          onClose={() => setTripModalState({ open: false, editing: null })}
          onSave={handleSaveTrip}
          onDelete={handleDeleteTrip}
        />
      )}

      {/* Receipt Review & Edit Modal */}
      {activeDraft && (
        <ReceiptReviewModal
          key={`${activeDraft.id ?? 'new'}-${activeDraft.rotation}-${String(activeDraft.enhanced)}-${activeDraft.parsed.rawText.length}-${reviewQueue.length}`}
          draft={activeDraft}
          trips={trips}
          isSignedIn={Boolean(user)}
          isSaving={isSavingReceipt}
          queueRemaining={Math.max(0, reviewQueue.length - 1)}
          isRescanning={isRescanning}
          onClose={() => setReviewQueue((prev) => prev.slice(1))}
          onRescan={handleRescanActive}
          onSave={handleSaveExpense}
          onDeleteExisting={(id) => void handleDeleteReceipt(id)}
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
