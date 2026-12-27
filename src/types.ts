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

export type LedgerViewMode = 'categories' | 'receipts';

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
