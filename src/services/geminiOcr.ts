import type { OcrResult } from '../types';
import { findBankByCode, findBankByName } from '../data/taiwanBanks';
import {
  inferDueDateFromShortMonthDay,
  parseChineseAmount,
  parseRocToIsoDate
} from '../utils/format';
import { deduplicateSamePhotoItems } from '../utils/checkValidation';

/**
 * ⚠️ 反幻覺關鍵設計：
 * 1. 絕不在 Prompt 寫任何假數字範例（例如 41250、150000），杜絕小模型抄寫範例或重複前張金額的幻覺！
 * 2. 要求先逐字抄錄畫面上實際看到的 rawAmountText / rawDateText，再轉成結構化數值。
 * 3. 明確教導「未撕開支票＋存根一起拍」以相同票號合併為同一筆，並完全支援台灣「元月＝1月」。
 */
const OCR_SYSTEM_PROMPT = `你是台灣「支票正本」與「支票簿存根聯」高精準度財務核對專家。
請嚴格依據「這張照片中肉眼真實看到的文字」進行辨識，嚴禁猜測或編造任何未出現在圖片中的金額與日期！

請務必遵守以下 7 條台灣支票與存根實務規則：
1. 【未撕開支票＋存根一起拍（同票號合併）】：
   - 照片若同時拍到「左邊存根聯＋右邊尚未撕下的支票正本」，先比對兩邊的支票號碼（或 7 碼數字序號）。
   - 只要票號相同，它們就是「同一張支票」，**必須合併成 items 裡的單一筆紀錄**（絕不可重複拆成 2 筆！）。
   - 合併時以支票正本的金額、國字大寫、銀行名稱、到票日為準，並用存根聯輔助比對受款人與開票日；若兩邊金額明顯不同，請在 confidenceNote 特別警告！
2. 【一圖多張獨立支票／多聯存根】：
   - 只有當照片中出現「不同支票號碼」的多張支票（例如整頁上下 2～3 張不同票號的存根聯），才各自獨立輸出為 items 裡的多筆。
   - **每一筆的金額必須各自獨立從該張紙上重新讀取，嚴禁把上一張的金額複製到下一張！**
3. 【旋轉方向】：照片可能直拍旋轉 90 度或倒置，先判斷正確閱讀方向再讀字。
4. 【台灣「元月」與民國年日期】：
   - 台灣人常把 1 月寫成「元月」或「正月」（例如「116年元月9日」＝ 2027-01-09、「元月31日」＝ 1月31日），「臘月」＝ 12月，請正確轉換！
   - 民國年轉西元年公式：西元年 = 民國年 + 1911。
5. 【嚴格區分「開票日」與「應到日期（到期日）」】：
   - 支票存根常同時有「開票日／發票日／出票日」與「到期日／應到日期／兌現日」兩個欄位。
   - dueDate 必須嚴格填入「到期日／應到日期」，開票日放入 issueDate！
   - 絕對不可把開票日誤當成到期日；若存根上真的完全看不到到期日，dueDate 必須回傳 null（不可亂填今天！）。
6. 【先抄錄原文再轉數字（防金額幻覺）】：
   - 必須先在 rawAmountText 逐字抄錄你看到的手寫／印刷數字金額（例如看到什麼就照抄），再將其精確轉為純整數 amount。
   - 若看不清楚金額，amount 回傳 null，嚴禁猜測。
7. 【金融機構與票號】：
   - 機構可能是銀行、信用合作社或農漁會；若存根聯上沒印銀行名，bankName 回傳 null。
   - 支票號碼優先回傳含英文字軌的完整號碼（印在右上角或存根上方）。

請嚴格只回傳純 JSON（不要 Markdown 標記、不要多餘文字）：
{
  "items": [
    {
      "isStub": <boolean: 若僅有存根聯為true，含支票正本為false>,
      "rawAmountText": <string或null: 圖片上親眼看到的金額原文>,
      "amount": <純整數或null>,
      "amountChinese": <string或null: 國字大寫金額原文>,
      "checkNumber": <string或null: 完整支票號碼>,
      "bankCode": <string或null: 3碼金融機構代碼>,
      "bankName": <string或null: 銀行或信用合作社及分行分社全名>,
      "payee": <string或null: 收款人或受款人>,
      "issueDate": <string或null: 開票日YYYY-MM-DD或原始民國日>,
      "rawRocDate": <string或null: 圖片上看到的應到日期原文，如含元月請照實寫出>,
      "dueDate": <string或null: 應到日期YYYY-MM-DD>,
      "confidenceNote": <string: 簡短核對備註>
    }
  ]
}`;

const PREFERRED_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite'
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
        temperature: 0, // 零隨機度，最大程度抑制數字幻覺
        responseMimeType: 'application/json'
      }
    })
  });
}

function normalizeParsedItem(
  parsed: Record<string, unknown>,
  usedModel: string
): OcrResult {
  const rawAmountText =
    typeof parsed.rawAmountText === 'string' && parsed.rawAmountText.trim()
      ? parsed.rawAmountText.trim()
      : undefined;

  let numericAmount =
    typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) && parsed.amount > 0
      ? Math.round(parsed.amount)
      : typeof parsed.amount === 'string'
        ? Number(parsed.amount.replace(/[^\d.]/g, '')) || undefined
        : undefined;

  // 若 rawAmountText 有明確數字而 amount 漏轉，直接由原文解析
  if (!numericAmount && rawAmountText) {
    const extracted = Number(rawAmountText.replace(/[^\d]/g, ''));
    if (extracted > 0) numericAmount = extracted;
  }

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

  // 解析開票日（支援元月與民國年）
  let issueDate =
    typeof parsed.issueDate === 'string' && parsed.issueDate.trim()
      ? parsed.issueDate.trim()
      : undefined;
  if (issueDate && !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    issueDate = parseRocToIsoDate(issueDate) ?? undefined;
  }

  // 解析應到日期（優先標準西元 → 含「元月」的民國完整日 → 存根簡寫月/日依開票日跨年推算）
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
  // 若原文有「元月」或明確民國日期，再次用程式端解析交叉核對
  if (rawRocDate) {
    const parsedFromRaw = inferDueDateFromShortMonthDay(rawRocDate, issueDate);
    if (!dueDate && parsedFromRaw) {
      dueDate = parsedFromRaw;
    } else if (parsedFromRaw && /元\s*月|正\s*月/.test(rawRocDate) && dueDate !== parsedFromRaw) {
      // 若 AI 沒認出「元月=1月」，直接以我們精準解析的結果修正！
      dueDate = parsedFromRaw;
    }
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
 * 辨識一張照片裡的「單張或多張」支票／支票存根：
 * - 若支票與存根未撕開一起拍，依票號自動合併成同一筆（不重複、並互驗金額）
 * - 支援台灣「元月＝1月」寫法與零隨機度（temperature: 0）反金額幻覺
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

  // 未撕開「存根＋支票正本」同票號自動合併去重
  const deduped = deduplicateSamePhotoItems(normalized);

  return deduped.length > 0
    ? deduped
    : [
        {
          dueDateMissingWarning: '未偵測到清晰的支票或存根內容，請重拍或手動輸入。',
          confidenceNote: `辨識結果為空（模型：${usedModel}）`
        }
      ];
}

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
