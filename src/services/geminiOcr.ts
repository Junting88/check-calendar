import type { OcrResult } from '../types';
import { findBankByCode, findBankByName } from '../data/taiwanBanks';
import { parseChineseAmount, parseRocToIsoDate } from '../utils/format';

const OCR_SYSTEM_PROMPT = `你是台灣支票（銀行本票／商業支票）精準辨識專家。
請仔細閱讀這張台灣支票照片，特別注意：
1. 底部磁墨印刷碼（MICR）常包含支票號碼與3碼付款銀行代碼。
2. 日期常為「民國年」（例如 115年12月31日 或 115/12/31），請同時回傳原始民國日期與轉換後的西元 YYYY-MM-DD（民國年 + 1911）。
3. 金額請同時讀取「阿拉伯數字（NT$）」與「國字大寫（壹貳參...）」。
4. 收款人（憑票祈付／受款人）若為空白或寫「現金」請如實填寫。

請嚴格只回傳純 JSON（不要 Markdown 標記、不要多餘文字），格式如下：
{
  "amount": 150000,
  "amountChinese": "壹拾伍萬元整",
  "checkNumber": "AA1234567",
  "bankCode": "004",
  "bankName": "臺灣銀行 忠孝分行",
  "payee": "大安工程有限公司",
  "rawRocDate": "115/12/31",
  "dueDate": "2026-12-31",
  "confidenceNote": "辨識順利或需人工核對的欄位備註"
}
若某欄位看不清楚或支票上沒有，請給 null 或空字串。`;

export async function recognizeCheckWithGemini(
  dataUrl: string,
  apiKey: string
): Promise<OcrResult> {
  if (!apiKey.trim()) {
    throw new Error('尚未設定 Gemini API Key');
  }

  const [meta, base64Data] = dataUrl.split(',');
  const mimeMatch = meta.match(/data:(.*?);base64/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const response = await fetch(endpoint, {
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

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini 辨識呼叫失敗（HTTP ${response.status}）：${errText.slice(0, 180)}`);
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

  // 銀行代碼與名稱自動補全
  let bankCode = typeof parsed.bankCode === 'string' ? parsed.bankCode.replace(/\D/g, '').slice(0, 3) : undefined;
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
    confidenceNote: typeof parsed.confidenceNote === 'string' ? parsed.confidenceNote.trim() : undefined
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
