import type { OcrResult } from '../types';
import { findBankByCode, findBankByName } from '../data/taiwanBanks';
import { parseChineseAmount, parseRocToIsoDate } from '../utils/format';

const OCR_SYSTEM_PROMPT = `你是台灣支票（銀行支票／信用合作社支票／農漁會支票／本票）精準辨識專家。
請仔細閱讀這張台灣支票照片，特別注意：
1. 照片可能是「直拍（順時針或逆時針旋轉 90 度）」或倒置，請先判斷正確文字閱讀方向再精準讀取！
2. 付款金融機構可能是銀行、信用合作社（例如：花蓮第一信用合作社 中華分社）或農漁會，請完整保留「機構名稱＋分行／分社名稱」。
3. 支票號碼常印在右上角（含英文字軌，例如 KZ7468210）及底部磁墨印刷碼（MICR），優先回傳含英文字軌的完整票號。
4. 日期常為「民國年」（例如 中華民國 116 年 1 月 9 日 或 115/12/31），請同時回傳原始民國日期與轉換後的西元 YYYY-MM-DD（民國年 + 1911）。
5. 金額請同時讀取「阿拉伯數字（NT$）」與「國字大寫（壹貳參...）」。
6. 收款人（憑票祈付／受款人）若為空白或寫「現金」請如實填寫。

請嚴格只回傳純 JSON（不要 Markdown 標記、不要多餘文字），格式如下：
{
  "amount": 41250,
  "amountChinese": "肆萬壹仟貳佰伍拾元整",
  "checkNumber": "KZ7468210",
  "bankCode": "215",
  "bankName": "花蓮第一信用合作社 中華分社",
  "payee": "國民商行",
  "rawRocDate": "116/01/09",
  "dueDate": "2027-01-09",
  "confidenceNote": "辨識順利或需人工核對的欄位備註"
}
若某欄位看不清楚或支票上沒有，請給 null 或空字串。`;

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

/**
 * 從 Google API 回傳的可用模型清單中，自動挑選最新且支援視覺辨識的 Flash 模型（未來模型改版永不失效）
 */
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

  // 1. 優先符合我們偏好的最新穩定模型順序
  for (const pref of PREFERRED_MODELS) {
    if (candidates.includes(pref)) return pref;
  }

  // 2. 若 Google 未來推出更新版本（如 gemini-4.0-flash），按版本號由高到低、優先選 flash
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

export async function recognizeCheckWithGemini(
  dataUrl: string,
  apiKey: string
): Promise<OcrResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('尚未設定 Gemini API Key');
  }

  const [meta, base64Data] = dataUrl.split(',');
  const mimeMatch = meta.match(/data:(.*?);base64/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  // 建立本次嘗試順序：先試上次成功模型 → 最新推薦模型 → 動態向 Google 查詢可用清單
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
    // 僅在模型不存在 (404) 或暫時限流 (429) 時自動切換下一個模型；金鑰錯誤 (400/401/403) 直接回報
    if (res.status !== 404 && res.status !== 429) {
      throw new Error(`Gemini 辨識呼叫失敗（${lastErrorText}）`);
    }
  }

  // 若固定清單皆 404/429，動態向 Google 查詢你帳號目前最新可用模型再試一次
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

  const numericAmount =
    typeof parsed.amount === 'number'
      ? Math.round(parsed.amount)
      : typeof parsed.amount === 'string'
        ? Number(parsed.amount.replace(/[^\d.]/g, '')) || undefined
        : undefined;

  const amountChinese =
    typeof parsed.amountChinese === 'string' ? parsed.amountChinese.trim() : undefined;

  // 大小寫金額交叉防呆驗證
  let amountMismatchWarning: string | undefined;
  const parsedChineseVal = parseChineseAmount(amountChinese);
  if (numericAmount && parsedChineseVal && numericAmount !== parsedChineseVal) {
    amountMismatchWarning = `注意：阿拉伯數字（${numericAmount.toLocaleString('zh-TW')}）與國字大寫「${amountChinese}」（${parsedChineseVal.toLocaleString('zh-TW')}）不一致，請務必核對支票原圖！`;
  }

  // 銀行／信用合作社代碼與名稱自動補全
  let bankCode =
    typeof parsed.bankCode === 'string' ? parsed.bankCode.replace(/\D/g, '').slice(0, 3) : undefined;
  let bankName = typeof parsed.bankName === 'string' ? parsed.bankName.trim() : undefined;

  if (bankCode && !bankName) {
    bankName = findBankByCode(bankCode)?.name;
  } else if (!bankCode && bankName) {
    bankCode = findBankByName(bankName)?.code;
  }

  // 日期換算防呆（若只讀到民國年也自動轉西元）
  const rawRocDate = typeof parsed.rawRocDate === 'string' ? parsed.rawRocDate.trim() : undefined;
  let dueDate = typeof parsed.dueDate === 'string' ? parsed.dueDate.trim() : undefined;
  if ((!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) && rawRocDate) {
    dueDate = parseRocToIsoDate(rawRocDate) ?? undefined;
  }

  const modelBadge = usedModel ? `（模型：${usedModel}）` : '';
  const baseNote =
    typeof parsed.confidenceNote === 'string' && parsed.confidenceNote.trim()
      ? parsed.confidenceNote.trim()
      : 'AI 辨識完成，請對照上方支票原圖確認無誤後按儲存。';

  return {
    amount: numericAmount ?? parsedChineseVal ?? undefined,
    amountChinese,
    amountMismatchWarning,
    checkNumber: typeof parsed.checkNumber === 'string' ? parsed.checkNumber.trim().toUpperCase() : undefined,
    bankCode,
    bankName,
    payee: typeof parsed.payee === 'string' ? parsed.payee.trim() : undefined,
    dueDate,
    rawRocDate,
    confidenceNote: `${baseNote}${modelBadge}`
  };
}

/**
 * 尚未輸入 Gemini API Key 時的離線模擬辨識（方便測試流程）
 */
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
