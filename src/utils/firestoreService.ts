import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { CurrencyCode, LineItem, ReceiptExpense, Trip } from '../types';
import { normalizeCategory } from './currency';

const TRIPS_COL = 'trips';
const RECEIPTS_COL = 'receipts';

const VALID_CURRENCIES = new Set<CurrencyCode>([
  'HKD',
  'THB',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CNY',
]);

function safeCurrency(raw: unknown): CurrencyCode {
  return typeof raw === 'string' && VALID_CURRENCIES.has(raw as CurrencyCode)
    ? (raw as CurrencyCode)
    : 'HKD';
}

function safeIsoDate(raw: unknown, allowEmpty: boolean): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (allowEmpty) return '';
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function sanitizeItems(items: LineItem[]): LineItem[] {
  return items.slice(0, 60).map((item, idx) => ({
    id: String(item.id || `li-${idx}`).slice(0, 64),
    name: String(item.name || 'Item').trim().slice(0, 140),
    chineseName: String(item.chineseName || '').trim().slice(0, 140),
    category: normalizeCategory(item.category),
    amount: Math.max(0, Math.min(1000000, Math.round((Number(item.amount) || 0) * 100) / 100)),
  }));
}

export function subscribeTrips(
  uid: string,
  onData: (trips: Trip[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, TRIPS_COL), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Trip[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        return {
          id: snap.id,
          ownerId: String(d.ownerId ?? uid),
          name: String(d.name ?? 'Untitled Trip'),
          defaultCurrency: safeCurrency(d.defaultCurrency),
          startDate: safeIsoDate(d.startDate, true),
          endDate: safeIsoDate(d.endDate, true),
          createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
          updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : Date.now(),
        };
      });
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, TRIPS_COL);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeReceipts(
  uid: string,
  onData: (receipts: ReceiptExpense[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, RECEIPTS_COL), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: ReceiptExpense[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        const cat = normalizeCategory(typeof d.category === 'string' ? d.category : undefined);
        const rawItems = Array.isArray(d.items) ? (d.items as LineItem[]) : [];
        return {
          id: snap.id,
          ownerId: String(d.ownerId ?? uid),
          tripId: typeof d.tripId === 'string' ? d.tripId : '',
          merchant: String(d.merchant ?? 'Untitled Shop'),
          date: safeIsoDate(d.date, false),
          amount: typeof d.amount === 'number' && Number.isFinite(d.amount) ? d.amount : 0,
          currency: safeCurrency(d.currency),
          category: cat,
          items: rawItems.map((item, idx) => ({
            id: String(item.id ?? `li-${idx}`),
            name: String(item.name ?? ''),
            chineseName: String(item.chineseName ?? ''),
            category: normalizeCategory(item.category ?? cat),
            amount: Number(item.amount) || 0,
          })),
          note: typeof d.note === 'string' ? d.note : '',
          thumbnailUrl:
            typeof d.thumbnailUrl === 'string' && d.thumbnailUrl.length > 0
              ? d.thumbnailUrl
              : undefined,
          rawText:
            typeof d.rawText === 'string' && d.rawText.length > 0 ? d.rawText : undefined,
          confidence: typeof d.confidence === 'number' ? d.confidence : undefined,
          createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
          updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : undefined,
        };
      });
      list.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, RECEIPTS_COL);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export interface TripInput {
  name: string;
  defaultCurrency: CurrencyCode;
  startDate: string;
  endDate: string;
}

export async function createTripInDb(uid: string, input: TripInput): Promise<string> {
  const ref = doc(collection(db, TRIPS_COL));
  const now = Date.now();
  const payload = {
    ownerId: uid,
    name: input.name.trim().slice(0, 100) || 'My Trip',
    defaultCurrency: safeCurrency(input.defaultCurrency),
    startDate: safeIsoDate(input.startDate, true),
    endDate: safeIsoDate(input.endDate, true),
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(ref, payload);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${TRIPS_COL}/${ref.id}`);
  }
}

export async function updateTripInDb(
  tripId: string,
  input: TripInput,
): Promise<void> {
  const ref = doc(db, TRIPS_COL, tripId);
  try {
    await updateDoc(ref, {
      name: input.name.trim().slice(0, 100) || 'My Trip',
      defaultCurrency: safeCurrency(input.defaultCurrency),
      startDate: safeIsoDate(input.startDate, true),
      endDate: safeIsoDate(input.endDate, true),
      updatedAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${TRIPS_COL}/${tripId}`);
  }
}

export async function deleteTripInDb(
  tripId: string,
  receiptsInTrip: ReceiptExpense[],
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const now = Date.now();
    // Unassign receipts from the deleted trip so expense records are never lost unexpectedly
    for (const r of receiptsInTrip.slice(0, 450)) {
      batch.update(doc(db, RECEIPTS_COL, r.id), { tripId: '', updatedAt: now });
    }
    batch.delete(doc(db, TRIPS_COL, tripId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${TRIPS_COL}/${tripId}`);
  }
}

export async function saveReceiptInDb(
  uid: string,
  data: Omit<ReceiptExpense, 'id' | 'createdAt' | 'ownerId' | 'updatedAt'>,
  existingReceipt?: { id: string; createdAt: number },
): Promise<string> {
  const now = Date.now();
  const safeThumb =
    data.thumbnailUrl && data.thumbnailUrl.length <= 155000 ? data.thumbnailUrl : '';
  const safeRawText = data.rawText ? data.rawText.slice(0, 12000) : '';
  const safeConfidence =
    typeof data.confidence === 'number' && Number.isFinite(data.confidence)
      ? Math.max(0, Math.min(100, Math.round(data.confidence)))
      : 0;

  const baseFields = {
    tripId: String(data.tripId || '').slice(0, 64),
    merchant: data.merchant.trim().slice(0, 120) || 'Untitled Shop',
    date: safeIsoDate(data.date, false),
    amount: Math.max(0.01, Math.min(1000000, Math.round(data.amount * 100) / 100)),
    currency: safeCurrency(data.currency),
    category: normalizeCategory(data.category),
    items: sanitizeItems(data.items),
    note: data.note.trim().slice(0, 300),
    thumbnailUrl: safeThumb,
    rawText: safeRawText,
    confidence: safeConfidence,
    updatedAt: now,
  };

  if (existingReceipt) {
    const ref = doc(db, RECEIPTS_COL, existingReceipt.id);
    try {
      await updateDoc(ref, baseFields);
      return existingReceipt.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${RECEIPTS_COL}/${existingReceipt.id}`);
    }
  }

  const ref = doc(collection(db, RECEIPTS_COL));
  try {
    await setDoc(ref, {
      ownerId: uid,
      ...baseFields,
      createdAt: now,
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${RECEIPTS_COL}/${ref.id}`);
  }
}

export async function deleteReceiptInDb(receiptId: string): Promise<void> {
  const ref = doc(db, RECEIPTS_COL, receiptId);
  try {
    await deleteDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${RECEIPTS_COL}/${receiptId}`);
  }
}

export async function deleteReceiptsBatchInDb(receiptIds: string[]): Promise<void> {
  if (receiptIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of receiptIds.slice(0, 450)) {
      batch.delete(doc(db, RECEIPTS_COL, id));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, RECEIPTS_COL);
  }
}
