import type { OcrResult } from '../types';
import { findBankByCode, findBankByName } from '../data/taiwanBanks';
import {
  inferDueDateFromShortMonthDay,
  parseChineseAmount,
  parseRocToIsoDate
} from '../utils/format';

const OCR_SYSTEM_PROMPT = `你是台灣「支票正本」與「支票簿存根聯（支票存根）」精準辨識專家。
請仔細閱讀照片，特別注意以下台灣支票與存根實務規則：
1. 【支援一圖多張】：這張照片裡可能只有 1 張支票／存根，也可能「同時拍了多張支票」或「一整頁上下排列的 2～3 張支票存根」。請把照片裡**每一張可辨識的支票／存根**都各自獨立輸出為 items 陣列裡的一筆！
2. 【旋轉方向】：照片可能是直拍旋轉 90 度或倒置，請先判斷正確閱讀方向再精準讀取。
3. 【⚠️ 最重要：支票存根的兩個日期嚴格區分】：
   - 台灣支票存根上常**同時有兩個日期欄位**：
     (a) 「開票日／發票日／出票日／日期」（開票當天的日期） → 放進 issueDate
     (b) 「到期日／應到日期／兌現日／票期」（支票要兌現的那一天） → 放進 dueDate 與 rawRocDate！
   - ⚠️ 絕對不要把「開票日」誤當成「到期日」！若存根上「到期日」有寫，dueDate 必須是「到期日」（民國年 + 1911 轉西元 YYYY-MM-DD）。
   - 若到期日只手寫簡寫如「1/31」或「2.15」（沒重複寫年份），請保留在 rawRocDate（例如 "1/31"），並依開票日推算跨年後的西元日期填入 dueDate。
   - 若存根或支票上真的完全沒寫到期日或看不清楚，dueDate 請回傳 null（不要亂猜今天！）。
4. 【金額】：同時讀取阿拉伯數字（如 41,250）與國字大寫（若有），注意手寫數字與逗號。
5. 【金融機構與票號】：
   - 付款機構可能是銀行、信用合作社（如花蓮第一信用合作社 中華分社）或農漁會。存根聯若沒印銀行名稱，bankName 請回傳 null。
   - 支票號碼優先回傳含英文字軌的完整號碼（例如 KZ7468210）。
6. 【收款人／抬頭】：讀取受款人／抬頭／憑票祈付／廠商名稱；若寫「現金」請如實填「現金」。

請嚴格只回傳純 JSON（不要 Markdown 標記、不要多餘文字），格式如下：
{
  "items": [
    {
      "isStub": true,
      "amount": 41250,
      "amountChinese": "肆萬壹仟貳佰伍拾元整",
      "checkNumber": "KZ7468210",
      "bankCode": "215",
      "bankName": "花蓮第一信用合作社 中華分社",
      "payee": "國民商行",
      "issueDate": "2026-12-26",
      "rawRocDate": "116/01/09",
      "dueDate": "2027-01-09",
      "confidenceNote": "支票存根辨識完成（已區分開票日與到期日）"
    }
  ]
}`;

const PREFERRED_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash'
];

let cachedWorkingModel: string | null = null;

export interface GeminiModelInfo {
  name: string;
  supportedGenerationMethods?: string[];
}

export function selectBestGeminiModel(models: GeminiModelInfo[]): string | null {
  const candidates = models
    .filter((m) => {
      const methods = m.supportedGenerationMethods ?? [];
      if (!methods.includes('generateContent')) return false;
      const shortName = m.name.replace(/^models\//, '').toLowerCase();
      if (!shortName.startsWith('gemini-')) return false;
      if (/(embedding|tts|audio|image-generation|veo|imagen|robotics|computer-use)/i.test(shortName)) {
        return false;
      }
      return true;
    })
    .map((m) => m.name.replace(/^models\//, ''));

  if (candidates.length === 0) return null;

  for (const pref of PREFERRED_MODELS) {
    if (candidates.includes(pref)) return pref;
  }

  const sorted = candidates.slice().sort((a, b) => {
    const aFlash = a.includes('flash') ? 1 : 0;
    const bFlash = b.includes('flash') ? 1 : 0;
    if (aFlash !== bFlash) return bFlash - aFlash;
    const aVer = Number((a.match(/gemini-(\d+(?:\.\d+)?)/)?.[1]) ?? 0);
    const bVer = Number((b.match(/gemini-(\d+(?:\.\d+)?)/)?.[1]) ?? 0);
    if (aVer !== bVer) return bVer - aVer;
    const aPreview = /preview|exp/i.test(a) ? 0 : 1;
    const bPreview = /preview|exp/i.test(b) ? 0 : 1;
    return bPreview - aPreview;
  });

  return sorted[0] ?? null;
}

async function discoverLatestModelFromApi(apiKey: string): Promise<string | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = await res.json();
  const models: GeminiModelInfo[] = Array.isArray(json.models) ? json.models : [];
  return selectBestGeminiModel(models);
}

async function callGeminiModel(
  modelName: string,
  apiKey: string,
  mimeType: string,
  base64Data: string
): Promise<Response> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  return fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: OCR_SYSTEM_PROMPT },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64Data
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    })
  });
}

function normalizeParsedItem(
  parsed: Record<string, unknown>,
  usedModel: string
): OcrResult {
  const numericAmount =
    typeof parsed.amount === 'number'
      ? Math.round(parsed.amount)
      : typeof parsed.amount === 'string'
        ? Number(parsed.amount.replace(/[^\d.]/g, '')) || undefined
        : undefined;

  const amountChinese =
    typeof parsed.amountChinese === 'string' && parsed.amountChinese.trim()
      ? parsed.amountChinese.trim()
      : undefined;

  let amountMismatchWarning: string | undefined;
  const parsedChineseVal = parseChineseAmount(amountChinese);
  if (numericAmount && parsedChineseVal && numericAmount !== parsedChineseVal) {
    amountMismatchWarning = `注意：阿拉伯數字（${numericAmount.toLocaleString('zh-TW')}）與國字大寫「${amountChinese}」（${parsedChineseVal.toLocaleString('zh-TW')}）不一致，請務必核對支票原圖！`;
  }

  let bankCode =
    typeof parsed.bankCode === 'string'
      ? parsed.bankCode.replace(/\D/g, '').slice(0, 3) || undefined
      : undefined;
  let bankName =
    typeof parsed.bankName === 'string' && parsed.bankName.trim()
      ? parsed.bankName.trim()
      : undefined;

  if (bankCode && !bankName) {
    bankName = findBankByCode(bankCode)?.name;
  } else if (!bankCode && bankName) {
    bankCode = findBankByName(bankName)?.code;
  }

  // 解析開票日（僅供參考與推算簡寫到期日跨年）
  let issueDate =
    typeof parsed.issueDate === 'string' && parsed.issueDate.trim()
      ? parsed.issueDate.trim()
      : undefined;
  if (issueDate && !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    issueDate = parseRocToIsoDate(issueDate) ?? undefined;
  }

  // 解析應到日期（優先標準西元 → 民國完整日 → 存根簡寫月/日依開票日跨年推算）
  const rawRocDate =
    typeof parsed.rawRocDate === 'string' && parsed.rawRocDate.trim()
      ? parsed.rawRocDate.trim()
      : undefined;
  let dueDate =
    typeof parsed.dueDate === 'string' && parsed.dueDate.trim()
      ? parsed.dueDate.trim()
      : undefined;

  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    dueDate = inferDueDateFromShortMonthDay(dueDate, issueDate) ?? undefined;
  }
  if (!dueDate && rawRocDate) {
    dueDate = inferDueDateFromShortMonthDay(rawRocDate, issueDate) ?? undefined;
  }

  const isStub = Boolean(parsed.isStub);
  let dueDateMissingWarning: string | undefined;
  if (!dueDate) {
    dueDateMissingWarning = isStub
      ? '這張支票存根上未辨識出明確的「應到日期（到期日）」，請對照上方原圖手動選擇正確到期日！'
      : '未在圖片上辨識到明確的「到票日期」，請務必對照原圖手動確認到期日！';
  }

  const modelBadge = usedModel ? `（模型：${usedModel}）` : '';
  const stubTag = isStub ? '【支票存根】' : '';
  const baseNote =
    typeof parsed.confidenceNote === 'string' && parsed.confidenceNote.trim()
      ? parsed.confidenceNote.trim()
      : 'AI 辨識完成，請對照原圖確認無誤。';

  return {
    isStub,
    amount: numericAmount ?? parsedChineseVal ?? undefined,
    amountChinese,
    amountMismatchWarning,
    checkNumber:
      typeof parsed.checkNumber === 'string' && parsed.checkNumber.trim()
        ? parsed.checkNumber.trim().toUpperCase()
        : undefined,
    bankCode,
    bankName,
    payee:
      typeof parsed.payee === 'string' && parsed.payee.trim()
        ? parsed.payee.trim()
        : undefined,
    issueDate,
    dueDate,
    rawRocDate,
    dueDateMissingWarning,
    confidenceNote: `${stubTag}${baseNote}${modelBadge}`
  };
}

/**
 * 辨識一張照片裡的「單張或多張」支票／支票存根（一頁多聯存根自動拆成多筆！）
 */
export async function recognizeChecksInPhotoWithGemini(
  dataUrl: string,
  apiKey: string
): Promise<OcrResult[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('尚未設定 Gemini API Key');
  }

  const [meta, base64Data] = dataUrl.split(',');
  const mimeMatch = meta.match(/data:(.*?);base64/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  const tryModels = Array.from(
    new Set([...(cachedWorkingModel ? [cachedWorkingModel] : []), ...PREFERRED_MODELS])
  );

  let response: Response | null = null;
  let lastErrorText = '';
  let usedModel = '';

  for (const model of tryModels) {
    const res = await callGeminiModel(model, cleanKey, mimeType, base64Data);
    if (res.ok) {
      response = res;
      usedModel = model;
      cachedWorkingModel = model;
      break;
    }
    const errText = await res.text();
    lastErrorText = `HTTP ${res.status} (${model})：${errText.slice(0, 180)}`;
    if (res.status !== 404 && res.status !== 429) {
      throw new Error(`Gemini 辨識呼叫失敗（${lastErrorText}）`);
    }
  }

  if (!response) {
    const discovered = await discoverLatestModelFromApi(cleanKey);
    if (discovered && !tryModels.includes(discovered)) {
      const res = await callGeminiModel(discovered, cleanKey, mimeType, base64Data);
      if (res.ok) {
        response = res;
        usedModel = discovered;
        cachedWorkingModel = discovered;
      } else {
        const errText = await res.text();
        lastErrorText = `HTTP ${res.status} (${discovered})：${errText.slice(0, 180)}`;
      }
    }
  }

  if (!response) {
    throw new Error(`Gemini 辨識呼叫失敗（${lastErrorText || '找不到可用模型'}）`);
  }

  const json = await response.json();
  const rawText: string =
    json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';

  if (!rawText) {
    throw new Error('AI 未回傳辨識結果，請確認照片清晰度後再試');
  }

  const cleanedText = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const parsed = JSON.parse(cleanedText) as Record<string, unknown>;
  const rawItems: Array<Record<string, unknown>> = Array.isArray(parsed.items)
    ? (parsed.items as Array<Record<string, unknown>>)
    : [parsed];

  const normalized = rawItems
    .filter((item) => item && typeof item === 'object')
    .map((item) => normalizeParsedItem(item, usedModel));

  return normalized.length > 0
    ? normalized
    : [
        {
          dueDateMissingWarning: '未偵測到清晰的支票或存根內容，請重拍或手動輸入。',
          confidenceNote: `辨識結果為空（模型：${usedModel}）`
        }
      ];
}

/**
 * 單張模式快捷介面（若該照片內含多張存根，會自動提示可切到批次模式）
 */
export async function recognizeCheckWithGemini(
  dataUrl: string,
  apiKey: string
): Promise<{ first: OcrResult; totalDetected: number; all: OcrResult[] }> {
  const all = await recognizeChecksInPhotoWithGemini(dataUrl, apiKey);
  return {
    first: all[0],
    totalDetected: all.length,
    all
  };
}

export async function simulateCheckOcr(): Promise<OcrResult> {
  await new Promise((r) => setTimeout(r, 700));
  const today = new Date();
  const future = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 14);
  const y = future.getFullYear();
  const m = String(future.getMonth() + 1).padStart(2, '0');
  const d = String(future.getDate()).padStart(2, '0');

  return {
    amount: 128000,
    amountChinese: '壹拾貳萬捌仟元整',
    checkNumber: `AA${Math.floor(1000000 + Math.random() * 8999999)}`,
    bankCode: '808',
    bankName: '玉山商業銀行 營業部',
    payee: '範例往來廠商（請依原圖修改）',
    rawRocDate: `${y - 1911}/${m}/${d}`,
    dueDate: `${y}-${m}-${d}`,
    confidenceNote: '目前為離線模擬填入；到「設定」填入 Gemini API Key 後即可啟用真實 AI 支票拍照辨識。'
  };
}
