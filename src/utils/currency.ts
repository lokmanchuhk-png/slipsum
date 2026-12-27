import type { CurrencyCode, ExpenseCategory } from '../types';

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  label: string;
  decimals: number;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  HKD: { code: 'HKD', symbol: 'HK$', label: 'HKD (HK$)', decimals: 2 },
  THB: { code: 'THB', symbol: '฿', label: 'THB (฿)', decimals: 2 },
  USD: { code: 'USD', symbol: 'US$', label: 'USD (US$)', decimals: 2 },
  EUR: { code: 'EUR', symbol: '€', label: 'EUR (€)', decimals: 2 },
  GBP: { code: 'GBP', symbol: '£', label: 'GBP (£)', decimals: 2 },
  JPY: { code: 'JPY', symbol: '¥', label: 'JPY (¥)', decimals: 0 },
  CNY: { code: 'CNY', symbol: 'CN¥', label: 'CNY (CN¥)', decimals: 2 },
};

export const CURRENCY_LIST: CurrencyMeta[] = Object.values(CURRENCIES);

export function formatMoney(amount: number, currency: CurrencyCode): string {
  const meta = CURRENCIES[currency] ?? CURRENCIES.HKD;
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  });
  return `${meta.symbol}${formatted}`;
}

export interface CategoryMeta {
  id: ExpenseCategory;
  label: string;
  color: string;
  softBg: string;
  ink: string;
}

export const CATEGORIES: Record<ExpenseCategory, CategoryMeta> = {
  dining: {
    id: 'dining',
    label: 'Dining',
    color: '#c25938',
    softBg: '#fbece7',
    ink: '#8c3920',
  },
  groceries: {
    id: 'groceries',
    label: 'Groceries',
    color: '#2e7d5b',
    softBg: '#e7f4ee',
    ink: '#1d573e',
  },
  coffee: {
    id: 'coffee',
    label: 'Coffee & Bakery',
    color: '#8c5a32',
    softBg: '#f5ece4',
    ink: '#633c1e',
  },
  transport: {
    id: 'transport',
    label: 'Transport',
    color: '#2b6cb0',
    softBg: '#e8f1fa',
    ink: '#1e4d80',
  },
  shopping: {
    id: 'shopping',
    label: 'Shopping',
    color: '#b4690e',
    softBg: '#fbf1e2',
    ink: '#7d4706',
  },
  utilities: {
    id: 'utilities',
    label: 'Bills & Tech',
    color: '#4a607a',
    softBg: '#ecf0f5',
    ink: '#314257',
  },
  other: {
    id: 'other',
    label: 'Other',
    color: '#6b675e',
    softBg: '#efede8',
    ink: '#48453e',
  },
};

export const CATEGORY_LIST: CategoryMeta[] = Object.values(CATEGORIES);
