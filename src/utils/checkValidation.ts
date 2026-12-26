import type { CheckRecord, OcrResult } from '../types';

/**
 * 標準化支票號碼（去除空白、連字號與特殊符號，全轉大寫）
 */
export function normalizeCheckNumber(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/[\s\-_.,:：#]/g, '').toUpperCase();
}

/**
 * 擷取支票號碼中的純數字序號（台灣支票標準為 7 碼數字，如 KZ7468210 → 7468210）
 */
export function extractNumericSerial(raw?: string): string {
  const norm = normalizeCheckNumber(raw);
  const digits = norm.replace(/\D/g, '');
  return digits.length >= 6 ? digits : '';
}

/**
 * 嚴格比對兩組票號是否指向「同一張支票」（含存根無英文前綴 vs 支票有英文前綴的交叉比對！）
 * 例如：存根讀到 "7468210" 與正本 "KZ7468210" → 判定為同一張支票！
 */
export function isSameCheckNumber(a?: string, b?: string): boolean {
  const normA = normalizeCheckNumber(a);
  const normB = normalizeCheckNumber(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  // 若其中一邊只有純數字（常見於存根聯或 MICR 磁墨碼），比對 6 碼以上數字序號
  const onlyDigitsA = /^\d{6,}$/.test(normA);
  const onlyDigitsB = /^\d{6,}$/.test(normB);
  if (onlyDigitsA || onlyDigitsB) {
    const digitsA = extractNumericSerial(normA);
    const digitsB = extractNumericSerial(normB);
    if (digitsA && digitsB && digitsA === digitsB) {
      return true;
    }
  }

  return false;
}

/**
 * 檢查是否與「系統內既有支票」票號重複（用於硬性擋下禁止重複寫入）
 */
export function findDuplicateInExisting(
  candidateNumber: string,
  existingChecks: CheckRecord[],
  excludeId?: string
): CheckRecord | undefined {
  if (!normalizeCheckNumber(candidateNumber)) return undefined;
  return existingChecks.find(
    (c) => !c.deletedAt && c.id !== excludeId && isSameCheckNumber(c.checkNumber, candidateNumber)
  );
}

/**
 * 當「支票與存根未撕開一起拍在同一張照片」時，若 AI 誤拆成兩筆相同票號，
 * 自動合併成 1 筆最完整的支票資料，並檢查兩邊金額或日期是否矛盾！
 */
export function deduplicateSamePhotoItems(items: OcrResult[]): OcrResult[] {
  const merged: OcrResult[] = [];

  for (const item of items) {
    const existingIdx = merged.findIndex(
      (m) => item.checkNumber && m.checkNumber && isSameCheckNumber(m.checkNumber, item.checkNumber)
    );

    if (existingIdx === -1) {
      merged.push({ ...item });
      continue;
    }

    const prev = merged[existingIdx];
    const warnings: string[] = [];
    if (prev.amountMismatchWarning) warnings.push(prev.amountMismatchWarning);
    if (item.amountMismatchWarning) warnings.push(item.amountMismatchWarning);

    if (prev.amount && item.amount && prev.amount !== item.amount) {
      warnings.push(
        `注意：未撕開的支票正本與存根金額不一致（${prev.amount.toLocaleString('zh-TW')} vs ${item.amount.toLocaleString('zh-TW')}），請務必核對原圖！`
      );
    }

    // 優先選字軌更完整的票號（例如 KZ7468210 優於 7468210）
    const bestCheckNumber =
      normalizeCheckNumber(item.checkNumber).length > normalizeCheckNumber(prev.checkNumber).length
        ? item.checkNumber
        : prev.checkNumber;

    // 優先保留「非存根（正本）」的金額、銀行與到期日，但用存根補齊缺少欄位（如開票日）
    const preferItem = Boolean(prev.isStub && !item.isStub);
    const primary = preferItem ? item : prev;
    const secondary = preferItem ? prev : item;

    const resolvedDueDate = primary.dueDate || secondary.dueDate;
    merged[existingIdx] = {
      isStub: prev.isStub && item.isStub,
      amount: primary.amount ?? secondary.amount,
      amountChinese: primary.amountChinese || secondary.amountChinese,
      amountMismatchWarning: warnings.length > 0 ? warnings.join(' ') : undefined,
      checkNumber: bestCheckNumber,
      bankCode: primary.bankCode || secondary.bankCode,
      bankName: primary.bankName || secondary.bankName,
      payee: primary.payee || secondary.payee,
      issueDate: primary.issueDate || secondary.issueDate,
      dueDate: resolvedDueDate,
      rawRocDate: primary.rawRocDate || secondary.rawRocDate,
      dueDateMissingWarning: resolvedDueDate ? undefined : primary.dueDateMissingWarning || secondary.dueDateMissingWarning,
      confidenceNote: `已自動比對同票號「存根＋支票正本」合併為同一筆（票號 ${bestCheckNumber}）`
    };
  }

  return merged;
}

/**
 * 比較兩個版本字串（例如 "v2.0" vs "v2.1"），判斷雲端是否有較新版本
 */
export function isVersionDifferent(localVersion: string, remoteVersion?: string | null): boolean {
  if (!remoteVersion || !remoteVersion.trim()) return false;
  return localVersion.trim().toLowerCase() !== remoteVersion.trim().toLowerCase();
}
