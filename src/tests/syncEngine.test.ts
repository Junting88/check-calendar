import { describe, expect, it } from 'vitest';
import type { CheckRecord } from '../types';
import { formatNetworkError, smartMergeChecks } from '../services/syncEngine';

function makeCheck(overrides: Partial<CheckRecord> & { id: string }): CheckRecord {
  return {
    type: 'payable',
    amount: 50000,
    checkNumber: 'AA1000001',
    bankCode: '007',
    bankName: '第一商業銀行',
    payee: '測試廠商',
    dueDate: '2026-12-30',
    isRemitted: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides
  };
}

describe('離線／連線雙向智慧合併與防呆驗證', () => {
  it('本機離線新增支票 + 雲端既有支票：合併後兩邊資料皆完整保留', () => {
    const local = [
      makeCheck({ id: 'local-offline-1', amount: 88000, syncStatus: 'pending' })
    ];
    const remote = [
      makeCheck({ id: 'remote-existing-1', amount: 120000, syncStatus: 'synced' })
    ];

    const res = smartMergeChecks(local, remote);
    expect(res.mergedActiveAndArchived).toHaveLength(2);
    expect(res.pulledNewCount).toBe(1);
    expect(res.pushedLocalNewerCount).toBe(1);
    expect(res.mergedActiveAndArchived.every((c) => c.syncStatus === 'synced')).toBe(true);
  });

  it('同筆支票兩邊皆修改：以較新 updatedAt 勝出，並保留已上傳雲端照片連結與本機預覽圖', () => {
    const local = [
      makeCheck({
        id: 'shared-1',
        isRemitted: true,
        remittedDate: '2026-12-26',
        photoDataUrl: 'data:image/jpeg;base64,LOCAL_THUMB',
        updatedAt: '2026-12-26T08:00:00.000Z'
      })
    ];
    const remote = [
      makeCheck({
        id: 'shared-1',
        isRemitted: false,
        driveFileId: 'drive-file-999',
        driveFileUrl: 'https://drive.google.com/file/d/drive-file-999/view',
        updatedAt: '2026-12-25T08:00:00.000Z'
      })
    ];

    const res = smartMergeChecks(local, remote);
    expect(res.mergedActiveAndArchived).toHaveLength(1);
    const merged = res.mergedActiveAndArchived[0];
    expect(merged.isRemitted).toBe(true);
    expect(merged.driveFileId).toBe('drive-file-999');
    expect(merged.photoDataUrl).toBe('data:image/jpeg;base64,LOCAL_THUMB');
  });

  it('雲端版本較新時採用雲端版本，但仍保留本機已快取的支票預覽圖', () => {
    const local = [
      makeCheck({
        id: 'shared-2',
        amount: 50000,
        photoDataUrl: 'data:image/jpeg;base64,CACHED',
        updatedAt: '2026-12-20T00:00:00.000Z'
      })
    ];
    const remote = [
      makeCheck({
        id: 'shared-2',
        amount: 65000,
        updatedAt: '2026-12-26T00:00:00.000Z'
      })
    ];

    const res = smartMergeChecks(local, remote);
    expect(res.mergedActiveAndArchived[0].amount).toBe(65000);
    expect(res.mergedActiveAndArchived[0].photoDataUrl).toBe('data:image/jpeg;base64,CACHED');
  });

  it('離線軟刪除防呆：本機離線刪除已同步支票後，恢復連線同步時不會被雲端復活', () => {
    const local = [
      makeCheck({
        id: 'del-1',
        deletedAt: '2026-12-26T10:00:00.000Z',
        updatedAt: '2026-12-26T10:00:00.000Z',
        syncStatus: 'pending'
      })
    ];
    const remote = [
      makeCheck({
        id: 'del-1',
        updatedAt: '2026-12-25T10:00:00.000Z',
        syncStatus: 'synced'
      })
    ];

    const res = smartMergeChecks(local, remote);
    expect(res.mergedActiveAndArchived).toHaveLength(0);
    expect(res.removedCount).toBe(1);
  });

  it('網路中斷錯誤會轉譯成友善明確的中文提示', () => {
    const msg = formatNetworkError(new TypeError('Failed to fetch'));
    expect(msg).toContain('網路連線中斷');
    expect(msg).toContain('不會重複上傳');
  });
});
