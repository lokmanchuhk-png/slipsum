export type ExpenseCategory =
  | 'food'
  | 'clothes'
  | 'accessories'
  | 'groceries'
  | 'beauty'
  | 'transport'
  | 'other';

export type CurrencyCode = 'HKD' | 'THB' | 'USD' | 'EUR' | 'GBP' | 'JPY' | 'CNY';

export type OcrLanguage = 'eng' | 'eng+chi_tra' | 'eng+chi_sim' | 'eng+tha';

export type LedgerViewMode = 'days' | 'categories' | 'receipts';

export interface Trip {
  id: string;
  ownerId: string;
  name: string;
  defaultCurrency: CurrencyCode;
  startDate: string; // YYYY-MM-DD or ''
  endDate: string; // YYYY-MM-DD or ''
  createdAt: number;
  updatedAt: number;
}

export interface LineItem {
  id: string;
  name: string;
  chineseName: string;
  category: ExpenseCategory;
  amount: number;
}

export interface AmountCandidate {
  value: number;
  label: string;
  rawLine: string;
  score: number;
}

export interface ReceiptExpense {
  id: string;
  ownerId?: string;
  tripId: string; // Trip document ID, or '' for unassigned
  merchant: string; // Shop / Store name
  date: string; // YYYY-MM-DD
  amount: number;
  currency: CurrencyCode;
  category: ExpenseCategory;
  items: LineItem[];
  note: string;
  thumbnailUrl?: string;
  rawText?: string;
  confidence?: number;
  createdAt: number;
  updatedAt?: number;
}

export interface ParsedReceipt {
  merchant: string;
  date: string;
  total: number | null;
  detectedCurrency: CurrencyCode | null;
  category: ExpenseCategory;
  items: LineItem[];
  candidates: AmountCandidate[];
  rawText: string;
  confidence: number;
}

export interface PendingReviewReceipt {
  id?: string; // present when editing existing receipt
  tripId: string;
  sourceDataUrl?: string; // full/working image data URL for re-scanning/rotation
  previewDataUrl?: string;
  thumbnailUrl?: string;
  rotation: number;
  enhanced: boolean;
  parsed: ParsedReceipt;
  currency: CurrencyCode;
  note: string;
}

export type DateFilter = 'all' | 'today' | 'week' | 'month';
