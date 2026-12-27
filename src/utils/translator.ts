const CACHE_KEY = 'slipsum_tr_cache_v1';

const memoryCache = new Map<string, string>();
let cacheLoaded = false;

function loadCache(): void {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw) as Record<string, string>;
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && v.trim()) {
        memoryCache.set(k, v);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function persistCache(): void {
  try {
    const entries = Array.from(memoryCache.entries()).slice(-300);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

export function isMostlyChinese(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const cjkCount = (trimmed.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const letterCount = (trimmed.match(/[a-zA-Z\u4e00-\u9fff\u0e00-\u0e7f\u3040-\u30ff\uac00-\ud7af]/g) ?? [])
    .length;
  return cjkCount > 0 && letterCount > 0 && cjkCount / letterCount >= 0.5;
}

function detectSourceLang(text: string): string {
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  return 'en';
}

/**
 * Offline dictionary of common receipt items (English & Thai -> Traditional Chinese).
 * Sorted longest-phrase-first at runtime so multi-word names translate cleanly.
 */
const RAW_PHRASE_DICT: Array<[string, string]> = [
  // Multi-word Food & Drinks
  ['flat white oat milk', '燕麥奶澳白咖啡'],
  ['iced matcha latte', '冰抹茶拿鐵'],
  ['thai iced milk tea', '泰式凍奶茶'],
  ['thai milk tea', '泰式奶茶'],
  ['iced lemon tea', '凍檸茶'],
  ['iced coffee', '凍咖啡'],
  ['iced latte', '冰拿鐵'],
  ['hot latte', '熱拿鐵'],
  ['flat white', '澳白咖啡'],
  ['matcha latte', '抹茶拿鐵'],
  ['bubble tea', '珍珠奶茶'],
  ['almond croissant', '杏仁牛角包'],
  ['wonton noodle soup', '雲吞麵'],
  ['beef brisket curry', '咖喱牛腩'],
  ['crispy spring rolls', '脆皮春卷'],
  ['pad thai goong', '鮮蝦泰式炒河粉'],
  ['pad thai', '泰式炒河粉'],
  ['tom yum goong', '冬蔭功蝦湯'],
  ['tom yum', '冬蔭功湯'],
  ['mango sticky rice', '芒果糯米飯'],
  ['green curry', '青咖喱'],
  ['som tum', '青木瓜沙律'],
  ['fried rice', '炒飯'],
  ['fried chicken', '炸雞'],
  ['dim sum', '點心'],
  ['green tea', '綠茶'],
  ['black tea', '紅茶'],
  ['orange juice', '橙汁'],
  ['mineral water', '礦泉水'],
  ['sparkling water', '氣泡水'],
  // Multi-word Groceries
  ['organic eggs', '有機雞蛋'],
  ['japanese milk', '日本鮮奶'],
  ['avocado pack', '牛油果裝'],
  ['sourdough loaf', '酸種麵包'],
  ['greek yogurt', '希臘乳酪'],
  ['oat milk', '燕麥奶'],
  ['fresh milk', '鮮奶'],
  ['olive oil', '橄欖油'],
  ['potato chips', '薯片'],
  ['ice cream', '雪糕'],
  // Multi-word Clothes
  ['cotton linen shirt', '棉麻襯衫'],
  ['linen shirt', '亞麻襯衫'],
  ['polo shirt', 'Polo衫'],
  ['t-shirt', 'T恤'],
  ['t shirt', 'T恤'],
  ['denim jacket', '牛仔外套'],
  ['winter coat', '大衣外套'],
  ['wide leg pants', '闊腳長褲'],
  ['running shoes', '跑步鞋'],
  ['sports bra', '運動內衣'],
  ['tank top', '背心'],
  ['crop top', '短版上衣'],
  // Multi-word Accessories
  ['silver hoop earrings', '銀色圈形耳環'],
  ['hoop earrings', '圈形耳環'],
  ['gold necklace', '金色項鍊'],
  ['silver ring', '銀戒指'],
  ['canvas tote bag', '帆布托特包'],
  ['tote bag', '托特包'],
  ['crossbody bag', '斜孭袋'],
  ['shoulder bag', '單肩包'],
  ['leather belt', '真皮皮帶'],
  ['leather wallet', '皮銀包'],
  ['hair clip', '髮夾'],
  ['hair tie', '髮圈'],
  ['phone case', '手機殼'],
  ['baseball cap', '棒球帽'],
  ['bucket hat', '漁夫帽'],
  ['silk scarf', '絲巾'],
  // Multi-word Beauty & Care
  ['face mask', '面膜'],
  ['sheet mask', '片裝面膜'],
  ['lip balm', '潤唇膏'],
  ['hand cream', '護手霜'],
  ['body lotion', '身體乳液'],
  ['facial cleanser', '洗面奶'],
  ['sunscreen', '防曬霜'],
  ['shampoo', '洗頭水'],
  ['conditioner', '護髮素'],
  ['body wash', '沐浴露'],
  ['toothpaste', '牙膏'],
  ['perfume', '香水'],
  // Single words (Food)
  ['coffee', '咖啡'],
  ['espresso', '濃縮咖啡'],
  ['americano', '美式咖啡'],
  ['cappuccino', '卡布奇諾'],
  ['latte', '拿鐵'],
  ['mocha', '摩卡'],
  ['croissant', '牛角包'],
  ['bagel', '貝果'],
  ['muffin', '鬆餅'],
  ['cake', '蛋糕'],
  ['bread', '麵包'],
  ['sandwich', '三文治'],
  ['burger', '漢堡'],
  ['pizza', '薄餅'],
  ['pasta', '意粉'],
  ['noodle', '麵'],
  ['noodles', '麵'],
  ['ramen', '拉麵'],
  ['sushi', '壽司'],
  ['salad', '沙律'],
  ['soup', '湯'],
  ['rice', '飯'],
  ['chicken', '雞肉'],
  ['beef', '牛肉'],
  ['pork', '豬肉'],
  ['shrimp', '蝦'],
  ['fish', '魚'],
  ['eggs', '雞蛋'],
  ['egg', '雞蛋'],
  ['milk', '鮮奶'],
  ['yogurt', '乳酪'],
  ['cheese', '芝士'],
  ['butter', '牛油'],
  ['avocado', '牛油果'],
  ['mango', '芒果'],
  ['banana', '香蕉'],
  ['apple', '蘋果'],
  ['snacks', '零食'],
  ['snack', '零食'],
  ['chocolate', '朱古力'],
  ['cookies', '曲奇'],
  ['cookie', '曲奇'],
  ['water', '飲用水'],
  ['juice', '果汁'],
  ['beer', '啤酒'],
  ['wine', '葡萄酒'],
  ['tea', '茶'],
  // Single words (Clothes)
  ['shirt', '襯衫'],
  ['tee', 'T恤'],
  ['blouse', '女裝襯衫'],
  ['dress', '連身裙'],
  ['skirt', '半身裙'],
  ['jeans', '牛仔褲'],
  ['pants', '長褲'],
  ['trousers', '長褲'],
  ['shorts', '短褲'],
  ['jacket', '外套'],
  ['coat', '大衣'],
  ['hoodie', '連帽衛衣'],
  ['sweater', '毛衣'],
  ['cardigan', '針織開衫'],
  ['vest', '背心'],
  ['sneakers', '運動鞋'],
  ['shoes', '鞋'],
  ['sandals', '涼鞋'],
  ['boots', '靴子'],
  ['socks', '襪子'],
  ['underwear', '內衣褲'],
  ['pajamas', '睡衣'],
  ['swimwear', '泳衣'],
  // Single words (Accessories)
  ['earrings', '耳環'],
  ['earring', '耳環'],
  ['necklace', '項鍊'],
  ['bracelet', '手鍊'],
  ['bangle', '手鐲'],
  ['ring', '戒指'],
  ['sunglasses', '太陽眼鏡'],
  ['glasses', '眼鏡'],
  ['handbag', '手袋'],
  ['backpack', '背囊'],
  ['pouch', '收納袋'],
  ['bag', '袋'],
  ['wallet', '銀包'],
  ['purse', '錢包'],
  ['belt', '皮帶'],
  ['hat', '帽子'],
  ['cap', '鴨舌帽'],
  ['scarf', '圍巾'],
  ['watch', '手錶'],
  ['keychain', '鎖匙扣'],
  ['umbrella', '雨傘'],
  ['jewelry', '首飾'],
  ['brooch', '胸針'],
  ['ribbon', '絲帶'],
  // Single words (Groceries & Daily)
  ['tissue', '紙巾'],
  ['napkin', '餐巾紙'],
  ['detergent', '洗衣液'],
  ['soap', '番梘'],
  ['towel', '毛巾'],
  ['battery', '電池'],
  ['charger', '充電器'],
  ['cable', '充電線'],
  // Single words (Transport)
  ['taxi', '的士車費'],
  ['grab', '網約車'],
  ['uber', '網約車'],
  ['bts', '曼谷空鐵車票'],
  ['mrt', '地鐵車票'],
  ['mtr', '港鐵車費'],
  ['ticket', '車票'],
  ['parking', '泊車費'],
  ['toll', '路費'],
  // Common Thai Receipt Terms
  ['ผัดไทย', '泰式炒河粉'],
  ['ต้มยำกุ้ง', '冬蔭功蝦湯'],
  ['ต้มยำ', '冬蔭功湯'],
  ['ข้าวเหนียวมะม่วง', '芒果糯米飯'],
  ['ส้มตำ', '青木瓜沙律'],
  ['ข้าวผัด', '炒飯'],
  ['ชาไทย', '泰式奶茶'],
  ['ชาเย็น', '泰式凍奶茶'],
  ['กาแฟเย็น', '凍咖啡'],
  ['กาแฟ', '咖啡'],
  ['น้ำเปล่า', '飲用水'],
  ['น้ำดื่ม', '飲用水'],
  ['ขนม', '零食點心'],
  ['เสื้อยืด', 'T恤'],
  ['เสื้อเชิ้ต', '襯衫'],
  ['เสื้อผ้า', '服飾'],
  ['เสื้อ', '上衣'],
  ['กางเกงยีนส์', '牛仔褲'],
  ['กางเกงขาสั้น', '短褲'],
  ['กางเกง', '長褲'],
  ['กระโปรง', '裙子'],
  ['ชุดเดรส', '連身裙'],
  ['รองเท้า', '鞋子'],
  ['ถุงเท้า', '襪子'],
  ['ต่างหู', '耳環'],
  ['สร้อยคอ', '項鍊'],
  ['กำไล', '手鐲'],
  ['แหวน', '戒指'],
  ['กระเป๋าผ้า', '帆布袋'],
  ['กระเป๋าตังค์', '銀包'],
  ['กระเป๋า', '手袋/包包'],
  ['แว่นกันแดด', '太陽眼鏡'],
  ['แว่นตา', '眼鏡'],
  ['หมวก', '帽子'],
  ['เข็มขัด', '皮帶'],
  ['นาฬิกา', '手錶'],
  ['กิ๊บติดผม', '髮夾'],
  ['ครีมกันแดด', '防曬霜'],
  ['มาส์กหน้า', '面膜'],
  ['ลิปบาล์ม', '潤唇膏'],
  ['แชมพู', '洗頭水'],
  ['สบู่', '沐浴皂'],
];

const PHRASE_DICT: Array<[string, string]> = [...RAW_PHRASE_DICT].sort(
  (a, b) => b[0].length - a[0].length,
);

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function translateOfflineDictionary(text: string): string {
  let result = text.trim();
  let matched = false;

  for (const [src, zh] of PHRASE_DICT) {
    const isAscii = /^[\x20-\x7e]+$/.test(src);
    const re = isAscii
      ? new RegExp(`\\b${escapeRegex(src)}\\b`, 'gi')
      : new RegExp(escapeRegex(src), 'g');
    if (re.test(result)) {
      result = result.replace(re, zh);
      matched = true;
    }
  }

  if (!matched) return '';

  // Clean up spacing between adjacent Chinese segments while keeping units like 12pk, 1L, x2
  return result
    .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, '$1$2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

interface BrowserTranslatorInstance {
  translate(input: string): Promise<string>;
  destroy?: () => void;
}

interface BrowserTranslatorConstructor {
  availability?: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
  create(opts: { sourceLanguage: string; targetLanguage: string }): Promise<BrowserTranslatorInstance>;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

async function tryChromeTranslator(text: string): Promise<string | null> {
  const g = globalThis as unknown as { Translator?: BrowserTranslatorConstructor };
  if (!g.Translator || typeof g.Translator.create !== 'function') return null;

  try {
    const sourceLanguage = detectSourceLang(text);
    // Only use Chrome built-in Translator if the model is already locally available
    // (avoid blocking on large on-demand downloads)
    if (typeof g.Translator.availability === 'function') {
      const status = await withTimeout(
        g.Translator.availability({ sourceLanguage, targetLanguage: 'zh-Hant' }),
        800,
        'unavailable',
      );
      if (status !== 'available' && status !== 'readily') {
        return null;
      }
    } else {
      return null;
    }

    const translator = await withTimeout(
      g.Translator.create({
        sourceLanguage,
        targetLanguage: 'zh-Hant',
      }),
      1500,
      null,
    );
    if (!translator) return null;

    const out = await withTimeout(translator.translate(text), 1500, '');
    translator.destroy?.();
    return out && out.trim() ? out.trim() : null;
  } catch {
    return null;
  }
}

async function tryGoogleTranslateBatch(texts: string[]): Promise<string[] | null> {
  if (texts.length === 0) return [];
  const joined = texts.join('\n');
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-TW&dt=t&q=${encodeURIComponent(joined)}`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;

    const fullTranslated = (data[0] as Array<[string]>)
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('');

    const split = fullTranslated.split('\n').map((s) => s.trim());
    if (split.length === texts.length && split.every((s) => s.length > 0)) {
      return split;
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function tryMyMemorySingle(text: string): Promise<{ text: string | null; networkFailed: boolean }> {
  const srcLang = detectSourceLang(text);
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${srcLang}|zh-TW`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { text: null, networkFailed: res.status === 429 || res.status >= 500 };
    const json = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    if (json.responseStatus !== 200) return { text: null, networkFailed: true };
    const out = json.responseData?.translatedText?.trim();
    if (!out || /MYMEMORY WARNING/i.test(out)) return { text: null, networkFailed: true };
    return { text: out, networkFailed: false };
  } catch {
    return { text: null, networkFailed: true };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function translateSingleToChinese(text: string): Promise<string> {
  loadCache();
  const clean = text.trim();
  if (!clean) return '';
  if (isMostlyChinese(clean)) return clean;

  const cacheKey = clean.toLowerCase();
  const cached = memoryCache.get(cacheKey);
  if (cached) return cached;

  // 1. Try browser built-in Chrome Translator API (only when already downloaded locally)
  const chromeResult = await tryChromeTranslator(clean);
  if (chromeResult) {
    memoryCache.set(cacheKey, chromeResult);
    persistCache();
    return chromeResult;
  }

  // 2. Try Google Translate free web endpoint (works directly from user browsers)
  const googleBatch = await tryGoogleTranslateBatch([clean]);
  if (googleBatch?.[0]) {
    memoryCache.set(cacheKey, googleBatch[0]);
    persistCache();
    return googleBatch[0];
  }

  // 3. Try MyMemory free endpoint
  const myMemory = await tryMyMemorySingle(clean);
  if (myMemory.text) {
    memoryCache.set(cacheKey, myMemory.text);
    persistCache();
    return myMemory.text;
  }

  // 4. Offline receipt phrase dictionary fallback
  const dictResult = translateOfflineDictionary(clean);
  if (dictResult) {
    memoryCache.set(cacheKey, dictResult);
    persistCache();
    return dictResult;
  }

  return '';
}

/**
 * Translates an array of item descriptions to Traditional Chinese in a single batched pass
 * when possible, falling back cleanly to MyMemory and the built-in offline dictionary.
 */
export async function translateBatchToChinese(texts: string[]): Promise<string[]> {
  loadCache();
  const results = new Array<string>(texts.length).fill('');
  const pendingIndices: number[] = [];
  const pendingTexts: string[] = [];

  texts.forEach((raw, idx) => {
    const clean = raw.trim();
    if (!clean) {
      results[idx] = '';
      return;
    }
    if (isMostlyChinese(clean)) {
      results[idx] = clean;
      return;
    }
    const cached = memoryCache.get(clean.toLowerCase());
    if (cached) {
      results[idx] = cached;
      return;
    }
    pendingIndices.push(idx);
    pendingTexts.push(clean);
  });

  if (pendingTexts.length === 0) return results;

  // 1. Try single fast batch call via Google Translate first
  const batchTranslated = await tryGoogleTranslateBatch(pendingTexts);
  if (batchTranslated) {
    batchTranslated.forEach((zh, i) => {
      const idx = pendingIndices[i];
      results[idx] = zh;
      memoryCache.set(pendingTexts[i].toLowerCase(), zh);
    });
    persistCache();
    return results;
  }

  // 2. Fallback per-item: Chrome Translator (if ready) -> MyMemory (stop on first network/quota fail) -> Offline Dictionary
  let myMemoryBlocked = false;
  for (let i = 0; i < pendingTexts.length; i += 1) {
    const src = pendingTexts[i];
    const idx = pendingIndices[i];

    const chromeOut = await tryChromeTranslator(src);
    if (chromeOut) {
      results[idx] = chromeOut;
      memoryCache.set(src.toLowerCase(), chromeOut);
      continue;
    }

    if (!myMemoryBlocked) {
      const mmOut = await tryMyMemorySingle(src);
      if (mmOut.text) {
        results[idx] = mmOut.text;
        memoryCache.set(src.toLowerCase(), mmOut.text);
        continue;
      }
      if (mmOut.networkFailed) {
        myMemoryBlocked = true;
      }
    }

    const dictOut = translateOfflineDictionary(src);
    if (dictOut) {
      results[idx] = dictOut;
      memoryCache.set(src.toLowerCase(), dictOut);
    }
  }

  persistCache();
  return results;
}
