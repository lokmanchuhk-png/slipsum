import type {
  AmountCandidate,
  CurrencyCode,
  ExpenseCategory,
  LineItem,
  ParsedReceipt,
} from '../types';

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Normalizes common OCR confusions inside numeric price tokens.
 */
function parsePriceToken(raw: string): number | null {
  let cleaned = raw
    .trim()
    .replace(/^(HK\$|US\$|CN¥|RMB|HKD|THB|BAHT|USD|EUR|GBP|JPY|CNY|\$|฿|€|£|¥|S(?=\d))/i, '')
    .replace(/(THB|BAHT|฿|บาท)$/i, '')
    .replace(/\s+/g, '')
    .replace(/[Oo](?=\d|\.)/g, '0')
    .replace(/(?<=\d|\.)[Oo]/g, '0')
    .replace(/[lI](?=\d|\.)/g, '1')
    .replace(/(?<=\d|\.)[lI]/g, '1');

  // Handle European comma decimal like "12,50" (comma followed by exactly 2 digits at end)
  if (/^\d{1,5},\d{2}$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  } else {
    // Strip thousands separators
    cleaned = cleaned.replace(/,/g, '');
  }

  // Must look like a reasonable currency amount (not an 8-digit phone/invoice number)
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }

  const val = Number.parseFloat(cleaned);
  if (!Number.isFinite(val) || val <= 0 || val > 500000) {
    return null;
  }
  return Math.round(val * 100) / 100;
}

function detectCurrency(text: string): CurrencyCode | null {
  if (/฿|\bTHB\b|\bBAHT\b|บาท/i.test(text)) return 'THB';
  if (/\bHK\$|\bHKD\b|港幣|港元/i.test(text)) return 'HKD';
  if (/\bUS\$|\bUSD\b/i.test(text)) return 'USD';
  if (/€|\bEUR\b/i.test(text)) return 'EUR';
  if (/£|\bGBP\b/i.test(text)) return 'GBP';
  if (/\bCNY\b|\bRMB\b|CN¥|人民幣|人民币/i.test(text)) return 'CNY';
  if (/¥|\bJPY\b|円/i.test(text)) return 'JPY';
  return null;
}

function detectDate(text: string): string {
  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = text.match(/\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or MM/DD/YYYY
  const slashMatch = text.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|[12]\d|3[01])[-/.](20\d{2})\b/);
  if (slashMatch) {
    const first = Number.parseInt(slashMatch[1], 10);
    const second = Number.parseInt(slashMatch[2], 10);
    const year = slashMatch[3];
    if (second > 12 && first <= 12) {
      // Unambiguously MM/DD/YYYY
      return `${year}-${String(first).padStart(2, '0')}-${String(second).padStart(2, '0')}`;
    }
    if (second <= 12) {
      // DD/MM/YYYY (standard in HK/UK/EU)
      return `${year}-${String(second).padStart(2, '0')}-${String(first).padStart(2, '0')}`;
    }
  }

  // Named month: e.g. 26 Dec 2026 or Dec 26, 2026
  const months: Record<string, string> = {
    jan: '01',
    feb: '02',
    mar: '03',
    apr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    aug: '08',
    sep: '09',
    oct: '10',
    nov: '11',
    dec: '12',
  };
  const named1 = text.match(
    /\b(0?[1-9]|[12]\d|3[01])\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[,\s]+(20\d{2})\b/i,
  );
  if (named1) {
    const d = named1[1].padStart(2, '0');
    const m = months[named1[2].toLowerCase().slice(0, 3)];
    return `${named1[3]}-${m}-${d}`;
  }
  const named2 = text.match(
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(0?[1-9]|[12]\d|3[01])[,\s]+(20\d{2})\b/i,
  );
  if (named2) {
    const m = months[named2[1].toLowerCase().slice(0, 3)];
    const d = named2[2].padStart(2, '0');
    return `${named2[3]}-${m}-${d}`;
  }

  return todayIso();
}

const SKIP_MERCHANT_REGEX =
  /^(receipt|tax\s*invoice|invoice|official\s*receipt|sales\s*receipt|welcome|thank\s*you|tel|phone|fax|date|time|table|order|cashier|server|shop|store|branch|www\.|http|gst|vat|abn|no\.|#|\d+[-/:]\d+)/i;

function detectMerchant(lines: string[]): string {
  for (const rawLine of lines.slice(0, 8)) {
    const line = rawLine.replace(/[=*_~-]{3,}/g, '').trim();
    if (line.length < 2 || line.length > 52) continue;
    if (SKIP_MERCHANT_REGEX.test(line)) continue;
    // Skip lines that are mostly digits/punctuation
    const letterCount = (line.match(/[a-zA-Z\u4e00-\u9fff\u0e00-\u0e7f]/g) ?? []).length;
    if (letterCount < 2) continue;
    if (letterCount / line.length < 0.35) continue;
    // Clean up trailing address or price fragments
    return line.replace(/\s{2,}/g, ' ');
  }
  return 'Scanned Receipt';
}

function guessCategory(merchant: string, rawText: string): ExpenseCategory {
  const haystack = `${merchant}\n${rawText}`.toLowerCase();

  if (
    /coffee|cafe|café|roast|starbucks|pacific coffee|espresso|latte|matcha|bakery|croissant|tea house|bubble tea|cake|pastry/.test(
      haystack,
    )
  ) {
    return 'coffee';
  }
  if (
    /supermarket|market|grocery|wellcome|parknshop|aeon|7-eleven|circle k|trader joe|whole foods|costco|walmart|marks & spencer|fresh|eggs|milk|avocado|sourdough|yogurt|produce/.test(
      haystack,
    )
  ) {
    return 'groceries';
  }
  if (
    /restaurant|noodle|kitchen|bistro|sushi|ramen|dim sum|bar|grill|pizza|burger|dining|diner|eatery|wonton|curry|steaks?|hotpot|bbq|service charge|table\s*\d|茶餐廳|餐廳|麵|酒家/.test(
      haystack,
    )
  ) {
    return 'dining';
  }
  if (
    /uber|taxi|cab|mtr|bus|rail|metro|transit|airport|parking|fuel|petrol|shell|esso|caltex|toll|flight|airline|ferry|octopus top|車費|的士/.test(
      haystack,
    )
  ) {
    return 'transport';
  }
  if (
    /uniqlo|ikea|apple store|zara|h&m|nike|adidas|pharmacy|watsons|mannings|muji|log-on|department|mall|clothing|shoes|apparel|electronics|amazon/.test(
      haystack,
    )
  ) {
    return 'shopping';
  }
  if (
    /electric|water|gas|internet|broadband|mobile|telecom|hkbn|pccw|clp|towngas|cloud|hosting|subscription|utility|bill/.test(
      haystack,
    )
  ) {
    return 'utilities';
  }

  return 'other';
}

const STRONG_TOTAL_RE =
  /(grand\s*total|net\s*total|total\s*due|amount\s*due|balance\s*due|total\s*payable|final\s*total|總計|總額|合計|應付金額|實付|总计|总额|应付|รวมทั้งสิ้น|ยอดสุทธิ|รวมเงิน|ยอดรวม)/i;
const GENERIC_TOTAL_RE = /\b(total|amount|net\s*amt|sum|pay|paid)\b/i;
const SUBTOTAL_RE = /(sub\s*-?\s*total|小計|小计)/i;
const NON_ITEM_RE =
  /(total|sub\s*-?\s*total|tax|vat|gst|service\s*charge|svc\s*chg|tip|gratuity|change|cash|tendered|visa|mastercard|amex|octopus|alipay|wechat|promptpay|card|paid|balance|rounding|discount|saved|saving|points|member|invoice|receipt|date|time|tel|phone|qty|items?\s*sold|合計|總計|總額|小計|找續|現金|服務費|折扣|税|รวมทั้งสิ้น|ยอดสุทธิ|ยอดรวม|เงินทอน|เงินสด|ภาษี)/i;
const CHANGE_OR_NOISE_RE =
  /(change|找續|找零|เงินทอน|saved|saving|discount|points|member|tel|phone|fax|order\s*#|inv|receipt\s*#|table|guest|qty|%|rate|card\s*\*|\*{3,})/i;
const PAYMENT_LINE_RE =
  /(visa|mastercard|amex|octopus|alipay|wechat|promptpay|apple\s*pay|google\s*pay|credit\s*card|debit\s*card|paid\s*by)/i;

// Matches price-like tokens (prefers decimals like 128.00 or currency-prefixed values)
const PRICE_TOKEN_RE =
  /(?:HK\$|US\$|CN¥|RMB|HKD|THB|USD|EUR|GBP|JPY|CNY|\$|฿|€|£|¥)?\s*\d{1,5}(?:,\d{3})*(?:[.,]\d{2})(?:\s*(?:THB|฿|บาท))?\b|(?:HK\$|US\$|CN¥|THB|\$|฿|€|£|¥)\s*\d{1,5}(?:,\d{3})*\b/gi;

function extractPricesFromLine(line: string): number[] {
  // Strip dates, times, and card masks so we don't misread them as prices
  const sanitized = line
    .replace(/\b20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]20\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
    .replace(/\*+\s*\d{4}\b/g, ' ')
    .replace(/\b\d+\s*%/g, ' ');

  const matches = sanitized.match(PRICE_TOKEN_RE) ?? [];
  const results: number[] = [];
  for (const m of matches) {
    const parsed = parsePriceToken(m);
    if (parsed !== null) {
      results.push(parsed);
    }
  }
  return results;
}

function cleanLineItemName(line: string): string {
  // Remove trailing price and currency symbol
  return line
    .replace(
      /(?:HK\$|US\$|CN¥|RMB|HKD|THB|USD|EUR|GBP|JPY|CNY|\$|฿|€|£|¥)?\s*\d{1,5}(?:,\d{3})*(?:[.,]\d{2})\s*(?:THB|฿|บาท|[A-Z])?\s*$/i,
      '',
    )
    .replace(/^[\d]+\s*[xX*]\s*/, (match) => `${match.trim()} `)
    .replace(/[.·_-]{2,}/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseReceiptText(rawText: string, confidence: number): ParsedReceipt {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const merchant = detectMerchant(lines);
  const date = detectDate(rawText);
  const detectedCurrency = detectCurrency(rawText);
  const category = guessCategory(merchant, rawText);

  const items: LineItem[] = [];
  const rawCandidates: AmountCandidate[] = [];

  lines.forEach((line, index) => {
    const prices = extractPricesFromLine(line);
    if (prices.length === 0) return;

    const lastPrice = prices[prices.length - 1];
    const relativePos = lines.length > 1 ? index / (lines.length - 1) : 1;

    // Extract line item if this looks like a purchased product/dish
    if (!NON_ITEM_RE.test(line)) {
      const name = cleanLineItemName(line);
      const letterCount = (name.match(/[a-zA-Z\u4e00-\u9fff\u0e00-\u0e7f]/g) ?? []).length;
      if (name.length >= 2 && letterCount >= 2 && lastPrice > 0) {
        items.push({
          id: makeId(),
          name,
          amount: lastPrice,
        });
      }
    }

    // Score every detected price as a potential receipt total
    let score = relativePos * 18;
    let label = 'Detected amount';

    if (STRONG_TOTAL_RE.test(line) && !SUBTOTAL_RE.test(line)) {
      score += 100;
      label = 'Grand Total';
    } else if (SUBTOTAL_RE.test(line)) {
      score += 42;
      label = 'Subtotal';
    } else if (GENERIC_TOTAL_RE.test(line)) {
      score += 78;
      label = 'Total';
    } else if (PAYMENT_LINE_RE.test(line)) {
      score += 52;
      label = 'Payment amount';
    } else if (/tax|vat|gst|service\s*charge|svc|服務費|ภาษี/i.test(line)) {
      score -= 15;
      label = 'Tax / Service';
    }

    if (CHANGE_OR_NOISE_RE.test(line)) {
      score -= 60;
      label = 'Other figure';
    }

    // Slight preference for explicit currency markers
    if (/HK\$|US\$|THB|\$|฿|€|£|¥|บาท/i.test(line)) {
      score += 10;
    }

    rawCandidates.push({
      value: lastPrice,
      label,
      rawLine: line,
      score,
    });
  });

  // Cross-check against sum of extracted line items
  const itemsSum =
    items.length >= 2
      ? Math.round(items.reduce((acc, item) => acc + item.amount, 0) * 100) / 100
      : 0;

  if (itemsSum > 0) {
    for (const c of rawCandidates) {
      // Exact match to items sum or items sum + up to 25% tax/service
      if (Math.abs(c.value - itemsSum) <= 0.05) {
        c.score += 22;
      } else if (c.value > itemsSum && c.value <= itemsSum * 1.25) {
        c.score += 18;
      }
    }
  }

  // Deduplicate candidates by value, keeping highest-scoring label
  const bestByValue = new Map<number, AmountCandidate>();
  for (const candidate of rawCandidates) {
    const existing = bestByValue.get(candidate.value);
    if (!existing || candidate.score > existing.score) {
      bestByValue.set(candidate.value, candidate);
    }
  }

  // Add calculated sum of line items as a helpful candidate chip if distinct
  if (itemsSum > 0 && !bestByValue.has(itemsSum)) {
    bestByValue.set(itemsSum, {
      value: itemsSum,
      label: `Sum of ${items.length} items`,
      rawLine: `Calculated from ${items.length} line items`,
      score: 45,
    });
  }

  const candidates = Array.from(bestByValue.values())
    .sort((a, b) => b.score - a.score || b.value - a.value)
    .slice(0, 6);

  // Pick top total candidate (fallback to itemsSum or largest amount if all scores negative)
  let total: number | null = null;
  if (candidates.length > 0 && candidates[0].score > 0) {
    total = candidates[0].value;
  } else if (itemsSum > 0) {
    total = itemsSum;
  } else if (candidates.length > 0) {
    total = Math.max(...candidates.map((c) => c.value));
  }

  return {
    merchant,
    date,
    total,
    detectedCurrency,
    category,
    items,
    candidates,
    rawText: rawText.trim(),
    confidence: Math.round(confidence),
  };
}
