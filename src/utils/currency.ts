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
  zhLabel: string;
  color: string;
  softBg: string;
  ink: string;
}

export const CATEGORIES: Record<ExpenseCategory, CategoryMeta> = {
  food: {
    id: 'food',
    label: 'Food',
    zhLabel: '食品餐飲',
    color: '#c25938',
    softBg: '#fbece7',
    ink: '#8c3920',
  },
  clothes: {
    id: 'clothes',
    label: 'Clothes',
    zhLabel: '服飾衣著',
    color: '#2b5f8f',
    softBg: '#e8f1fa',
    ink: '#1d4366',
  },
  accessories: {
    id: 'accessories',
    label: 'Accessories',
    zhLabel: '配飾配件',
    color: '#b4690e',
    softBg: '#fbf1e2',
    ink: '#7d4706',
  },
  groceries: {
    id: 'groceries',
    label: 'Groceries',
    zhLabel: '日用雜貨',
    color: '#2e7d5b',
    softBg: '#e7f4ee',
    ink: '#1d573e',
  },
  beauty: {
    id: 'beauty',
    label: 'Beauty & Care',
    zhLabel: '美妝護理',
    color: '#b54865',
    softBg: '#fae8ee',
    ink: '#802d44',
  },
  transport: {
    id: 'transport',
    label: 'Transport',
    zhLabel: '交通出行',
    color: '#1d7474',
    softBg: '#e4f4f4',
    ink: '#135252',
  },
  other: {
    id: 'other',
    label: 'Other',
    zhLabel: '其他',
    color: '#6b675e',
    softBg: '#efede8',
    ink: '#48453e',
  },
};

export const CATEGORY_LIST: CategoryMeta[] = Object.values(CATEGORIES);

/**
 * Maps legacy category keys from earlier versions to the current taxonomy.
 */
export function normalizeCategory(raw: string | undefined): ExpenseCategory {
  switch (raw) {
    case 'food':
    case 'dining':
    case 'coffee':
      return 'food';
    case 'clothes':
    case 'shopping':
      return 'clothes';
    case 'accessories':
      return 'accessories';
    case 'groceries':
      return 'groceries';
    case 'beauty':
      return 'beauty';
    case 'transport':
      return 'transport';
    default:
      return 'other';
  }
}
