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

const ACCESSORIES_RE =
  /earring|necklace|bracelet|bangle|ring\b|rings\b|sunglass|glasses|handbag|tote\s*bag|crossbody|shoulder\s*bag|backpack|pouch|wallet|purse|belt\b|hat\b|cap\b|scarf|watch\b|keychain|umbrella|jewelry|jewellery|brooch|hair\s*clip|hair\s*tie|phone\s*case|ribbon|ear\s*cuff|anklet|bag\b|耳環|項鍊|手鍊|手鐲|戒指|眼鏡|太陽眼鏡|手袋|托特包|斜孭袋|單肩包|背囊|收納袋|銀包|錢包|皮帶|帽子|鴨舌帽|漁夫帽|圍巾|絲巾|手錶|鎖匙扣|雨傘|首飾|胸針|髮夾|髮圈|手機殼|配件|配飾|ต่างหู|สร้อย|กำไล|แหวน|กระเป๋า|แว่น|หมวก|เข็มขัด|นาฬิกา|กิ๊บ/i;

const CLOTHES_RE =
  /shirt|t-?shirt|tee\b|blouse|dress\b|skirt|jeans|pants|trouser|shorts|jacket|coat\b|hoodie|sweater|cardigan|vest\b|sneaker|shoe|sandal|boot\b|socks|underwear|pajama|swimwear|bra\b|tank\s*top|crop\s*top|linen|denim|cotton\s*top|apparel|clothing|polo|uniqlo|zara|h&m|襯衫|T恤|連身裙|半身裙|裙子|牛仔褲|長褲|短褲|外套|大衣|衛衣|毛衣|開衫|背心|運動鞋|跑步鞋|鞋|涼鞋|靴|襪|內衣|睡衣|泳衣|上衣|服飾|衣著|เสื้อ|กางเกง|กระโปรง|ชุดเดรส|รองเท้า|ถุงเท้า/i;

const BEAUTY_RE =
  /mask|lip\s*balm|lipstick|hand\s*cream|lotion|cleanser|sunscreen|shampoo|conditioner|body\s*wash|toothpaste|perfume|serum|toner|moisturiz|cosmetic|makeup|skincare|pharmacy|watsons|mannings|boots\s*store|面膜|潤唇膏|唇膏|護手霜|乳液|洗面|防曬|洗頭水|護髮素|沐浴|牙膏|香水|精華|護膚|美妝|藥妝|ครีม|มาส์ก|ลิป|แชมพู|สบู่/i;

const TRANSPORT_RE =
  /uber|grab|taxi|cab\b|mtr|bts\b|mrt\b|bus\b|rail|metro|transit|airport|parking|fuel|petrol|shell|esso|caltex|toll|flight|airline|ferry|ticket|octopus\s*top|車費|的士|網約車|車票|泊車|路費|地鐵|港鐵|空鐵/i;

const GROCERIES_RE =
  /supermarket|grocery|wellcome|parknshop|aeon|7-eleven|circle\s*k|trader\s*joe|whole\s*foods|costco|walmart|eggs?\b|milk\b|avocado|sourdough|yogurt|cheese|butter|olive\s*oil|produce|tissue|napkin|detergent|soap|towel|battery|charger|cable|雞蛋|鮮奶|燕麥奶|牛油果|酸種麵包|乳酪|芝士|牛油|橄欖油|紙巾|洗衣液|番梘|毛巾|電池|日用|雜貨/i;

const FOOD_RE =
  /coffee|cafe|café|roast|starbucks|espresso|americano|cappuccino|latte|matcha|mocha|bakery|croissant|bagel|muffin|cake|bread|pastry|sandwich|burger|pizza|pasta|noodle|ramen|sushi|salad|soup|rice|chicken|beef|pork|shrimp|fish|wonton|curry|spring\s*roll|pad\s*thai|tom\s*yum|som\s*tum|mango|dim\s*sum|restaurant|kitchen|bistro|bar\b|grill|dining|diner|eatery|hotpot|bbq|snack|chocolate|cookie|chips|ice\s*cream|water|juice|beer|wine|tea\b|service\s*charge|table\s*\d|咖啡|拿鐵|抹茶|奶茶|檸茶|茶|牛角包|麵包|蛋糕|三文治|漢堡|薄餅|意粉|麵|拉麵|壽司|沙律|湯|飯|雞|牛|豬|蝦|魚|雲吞|咖喱|春卷|炒河粉|冬蔭功|芒果|點心|零食|朱古力|曲奇|薯片|雪糕|水|果汁|啤酒|餐|ผัดไทย|ต้มยำ|ส้มตำ|ข้าว|ชา|กาแฟ|น้ำ|ขนม/i;

export function guessItemCategory(
  itemName: string,
  chineseName = '',
  fallbackCategory: ExpenseCategory = 'other',
): ExpenseCategory {
  const haystack = `${itemName} ${chineseName}`.toLowerCase();
  if (!haystack.trim()) return fallbackCategory;

  if (ACCESSORIES_RE.test(haystack)) return 'accessories';
  if (CLOTHES_RE.test(haystack)) return 'clothes';
  if (BEAUTY_RE.test(haystack)) return 'beauty';
  if (TRANSPORT_RE.test(haystack)) return 'transport';
  if (FOOD_RE.test(haystack) && !/eggs?\b|japanese\s*milk|avocado\s*pack|sourdough\s*loaf|greek\s*yogurt|雞蛋|日本鮮奶|牛油果裝|酸種麵包|希臘乳酪/i.test(haystack)) {
    return 'food';
  }
  if (GROCERIES_RE.test(haystack)) return 'groceries';
  if (FOOD_RE.test(haystack)) return 'food';

  return fallbackCategory;
}

function guessCategory(merchant: string, rawText: string): ExpenseCategory {
  const haystack = `${merchant}\n${rawText}`.toLowerCase();

  if (ACCESSORIES_RE.test(haystack) && !CLOTHES_RE.test(haystack) && !FOOD_RE.test(haystack)) {
    return 'accessories';
  }
  if (/boutique|uniqlo|zara|h&m|apparel|clothing|fashion/.test(haystack)) {
    return 'clothes';
  }
  if (/supermarket|fresh\s*market|grocery|wellcome|parknshop|aeon|whole\s*foods|costco/.test(haystack)) {
    return 'groceries';
  }
  if (FOOD_RE.test(haystack)) return 'food';
  if (CLOTHES_RE.test(haystack)) return 'clothes';
  if (ACCESSORIES_RE.test(haystack)) return 'accessories';
  if (BEAUTY_RE.test(haystack)) return 'beauty';
  if (TRANSPORT_RE.test(haystack)) return 'transport';
  if (GROCERIES_RE.test(haystack)) return 'groceries';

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
          chineseName: '',
          category: guessItemCategory(name, '', category),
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
