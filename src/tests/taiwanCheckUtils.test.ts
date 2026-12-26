import { describe, expect, it } from 'vitest';
import {
  inferDueDateFromShortMonthDay,
  parseChineseAmount,
  parseRocToIsoDate
} from '../utils/format';
import { findBankByCode, findBankByName } from '../data/taiwanBanks';
import { generateOfflineQrDataUrl, OFFICIAL_APP_URL } from '../utils/qrCard';
import { selectBestGeminiModel } from '../services/geminiOcr';

describe('台灣支票防呆解析與離線 QR 生成驗證', () => {
  it('民國年日期自動正確轉西元 YYYY-MM-DD（含存根點號與跨年簡寫推算）', () => {
    expect(parseRocToIsoDate('115/12/31')).toBe('2026-12-31');
    expect(parseRocToIsoDate('116.1.9')).toBe('2027-01-09');
    expect(parseRocToIsoDate('116年3月5日')).toBe('2027-03-05');
    expect(parseRocToIsoDate('2026-12-26')).toBe('2026-12-26');
    expect(parseRocToIsoDate('115/13/99')).toBeNull();

    // 存根簡寫：12/26 開票、到期日只寫「1/31」→ 自動推算跨年為 2027-01-31
    expect(inferDueDateFromShortMonthDay('1/31', '2026-12-26')).toBe('2027-01-31');
    // 同年：5/10 開票、到期日只寫「6.30」→ 維持同年 2026-06-30
    expect(inferDueDateFromShortMonthDay('6.30', '2026-05-10')).toBe('2026-06-30');
  });

  it('國字大寫金額解析正確（供大小寫金額交叉防呆比對）', () => {
    expect(parseChineseAmount('新台幣壹拾伍萬元整')).toBe(150000);
    expect(parseChineseAmount('貳佰零參萬肆仟伍佰元整')).toBe(2034500);
    expect(parseChineseAmount('捌萬貳仟伍佰元')).toBe(82500);
    expect(parseChineseAmount('參億零伍佰萬元整')).toBe(305000000);
    expect(parseChineseAmount('')).toBeNull();
  });

  it('台灣銀行與信用合作社代碼與名稱自動對應正確（含分行／分社後綴）', () => {
    expect(findBankByCode('004')?.name).toBe('臺灣銀行');
    expect(findBankByCode('808')?.name).toBe('玉山商業銀行');
    expect(findBankByName('中國信託 敦南分行')?.code).toBe('822');
    expect(findBankByName('玉山銀行 營業部')?.code).toBe('808');
    expect(findBankByName('第一銀行 忠孝分行')?.code).toBe('007');
    expect(findBankByName('台銀 士林分行')?.code).toBe('004');
    expect(findBankByName('花蓮第一信用合作社 中華分社')?.code).toBe('215');
  });

  it('Gemini 動態模型選擇器會自動挑出最新可用的 Flash 視覺模型', () => {
    const picked = selectBestGeminiModel([
      { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4.0-flash', supportedGenerationMethods: ['generateContent'] }
    ]);
    expect(picked).toBe('gemini-3.5-flash-lite');

    // 模擬未來只剩更新世代模型時也能自動升級
    const futurePicked = selectBestGeminiModel([
      { name: 'models/gemini-4.5-pro', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-4.5-flash', supportedGenerationMethods: ['generateContent'] }
    ]);
    expect(futurePicked).toBe('gemini-4.5-flash');
  });

  it('本機純離線生成安裝 QR Code（不發起外部請求）', async () => {
    const dataUrl = await generateOfflineQrDataUrl(OFFICIAL_APP_URL, 240);
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(dataUrl.length).toBeGreaterThan(500);
  });
});
