import { describe, expect, it } from 'vitest';
import type { CheckRecord, OcrResult } from '../types';
import { inferDueDateFromShortMonthDay, parseRocToIsoDate } from '../utils/format';
import {
  deduplicateSamePhotoItems,
  findDuplicateInExisting,
  isSameCheckNumber,
  isVersionDifferent
} from '../utils/checkValidation';

function makeExisting(id: string, checkNumber: string, deletedAt?: string): CheckRecord {
  return {
    id,
    type: 'payable',
    amount: 50000,
    checkNumber,
    bankName: '花蓮第一信用合作社 中華分社',
    payee: '國民商行',
    dueDate: '2027-01-09',
    isRemitted: false,
    deletedAt,
    createdAt: '2026-12-26T00:00:00Z',
    updatedAt: '2026-12-26T00:00:00Z'
  };
}

describe('台灣「元月」解析、未撕開支票存根合併、嚴格重複阻擋與版本偵測', () => {
  it('台灣習慣「元月／正月／臘月」自動正確換算西元日期', () => {
    expect(parseRocToIsoDate('116年元月9日')).toBe('2027-01-09');
    expect(parseRocToIsoDate('116年正月15日')).toBe('2027-01-15');
    expect(parseRocToIsoDate('115年臘月31日')).toBe('2026-12-31');
    // 簡寫「元月31日」搭配 12/26 開票 → 自動跨年變成 2027-01-31
    expect(inferDueDateFromShortMonthDay('元月31日', '2026-12-26')).toBe('2027-01-31');
  });

  it('嚴格票號比對：支援存根純數字 vs 正本含英文前綴交叉抓重複', () => {
    expect(isSameCheckNumber('KZ7468210', '7468210')).toBe(true);
    expect(isSameCheckNumber('kz-7468210', 'KZ 7468210')).toBe(true);
    expect(isSameCheckNumber('KZ7468210', 'KZ7468211')).toBe(false);
    expect(isSameCheckNumber('AA1234567', 'BB1234567')).toBe(false);
  });

  it('findDuplicateInExisting：系統中已存在同票號必須精準攔截，已軟刪除或編輯本身不誤擋', () => {
    const existing = [
      makeExisting('c1', 'KZ7468210'),
      makeExisting('c2', 'AA9999999', '2026-12-26T01:00:00Z')
    ];

    expect(findDuplicateInExisting('7468210', existing)?.id).toBe('c1');
    expect(findDuplicateInExisting('KZ7468210', existing, 'c1')).toBeUndefined();
    expect(findDuplicateInExisting('AA9999999', existing)).toBeUndefined();
  });

  it('未撕開支票＋存根一起拍：自動合併為同一筆並保留正本資訊；若金額不同自動警示', () => {
    const stubItem: OcrResult = {
      isStub: true,
      amount: 41250,
      checkNumber: '7468210',
      issueDate: '2026-12-26',
      dueDate: '2027-01-09',
      payee: '國民商行'
    };
    const checkItem: OcrResult = {
      isStub: false,
      amount: 41250,
      amountChinese: '肆萬壹仟貳佰伍拾元整',
      checkNumber: 'KZ7468210',
      bankCode: '215',
      bankName: '花蓮第一信用合作社 中華分社',
      dueDate: '2027-01-09',
      payee: '國民商行'
    };

    const merged = deduplicateSamePhotoItems([stubItem, checkItem]);
    expect(merged).toHaveLength(1);
    expect(merged[0].checkNumber).toBe('KZ7468210');
    expect(merged[0].bankName).toBe('花蓮第一信用合作社 中華分社');
    expect(merged[0].issueDate).toBe('2026-12-26');
    expect(merged[0].amountMismatchWarning).toBeUndefined();

    // 若存根與支票正本金額不符，合併同時必須跳出警示！
    const mismatchMerged = deduplicateSamePhotoItems([
      { ...stubItem, amount: 40000 },
      checkItem
    ]);
    expect(mismatchMerged).toHaveLength(1);
    expect(mismatchMerged[0].amountMismatchWarning).toContain('不一致');
  });

  it('線上版本與本機 App 版本比對正確', () => {
    expect(isVersionDifferent('v2.0', 'v2.1')).toBe(true);
    expect(isVersionDifferent('v2.1', 'v2.1')).toBe(false);
    expect(isVersionDifferent('v2.1', null)).toBe(false);
  });
});
