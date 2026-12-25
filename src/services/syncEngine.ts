import type { CheckRecord } from '../types';

export interface MergeResult {
  /** 要寫回雲端與保留於本機的最終有效支票清單（已排除已刪除紀錄） */
  mergedActiveAndArchived: CheckRecord[];
  /** 需要保留在本機待後續同步清除的軟刪除 ID 數量 */
  removedCount: number;
  /** 本次從雲端新合併進來的筆數 */
  pulledNewCount: number;
  /** 本次由本機更新覆蓋雲端的筆數 */
  pushedLocalNewerCount: number;
}

/**
 * 雙向智慧合併引擎（離線與連線衝突防呆）：
 * 1. 本機離線新增的支票 + 雲端既有支票 → 兩邊完整保留，絕不互蓋遺失。
 * 2. 兩邊皆有同一筆 ID → 比較 updatedAt 時間戳，較新者勝出，同時保留已上傳的雲端照片連結與本機縮圖。
 * 3. 離線軟刪除防呆（deletedAt）：若本機刪除時間晚於雲端最後更新時間，則將該筆正式移除，避免離線刪掉的支票又被拉回來。
 */
export function smartMergeChecks(
  localChecks: CheckRecord[],
  remoteChecks: CheckRecord[]
): MergeResult {
  const localMap = new Map<string, CheckRecord>();
  for (const c of localChecks) {
    localMap.set(c.id, c);
  }

  const remoteMap = new Map<string, CheckRecord>();
  for (const c of remoteChecks) {
    remoteMap.set(c.id, c);
  }

  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const merged: CheckRecord[] = [];
  let removedCount = 0;
  let pulledNewCount = 0;
  let pushedLocalNewerCount = 0;

  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);

    // 情況 A：僅本機存在
    if (local && !remote) {
      if (local.deletedAt) {
        // 本機建了又在同步前刪掉 → 直接清理
        removedCount++;
        continue;
      }
      pushedLocalNewerCount++;
      merged.push({ ...local, syncStatus: 'synced' });
      continue;
    }

    // 情況 B：僅雲端存在（例如另一台裝置新增或新手機拉資料）
    if (!local && remote) {
      if (remote.deletedAt) {
        removedCount++;
        continue;
      }
      pulledNewCount++;
      merged.push({ ...remote, syncStatus: 'synced' });
      continue;
    }

    // 情況 C：兩邊都存在 → 依時間戳比對
    if (local && remote) {
      const localTime = Date.parse(local.deletedAt || local.updatedAt || '1970-01-01T00:00:00Z');
      const remoteTime = Date.parse(remote.deletedAt || remote.updatedAt || '1970-01-01T00:00:00Z');

      // 若較新的版本是「已刪除」，正式移除
      if (local.deletedAt && localTime >= remoteTime) {
        removedCount++;
        continue;
      }
      if (remote.deletedAt && remoteTime > localTime) {
        removedCount++;
        continue;
      }

      if (localTime >= remoteTime) {
        if (localTime > remoteTime) pushedLocalNewerCount++;
        merged.push({
          ...local,
          // 保留任一方已取得的雲端照片 ID 與連結
          driveFileId: local.driveFileId || remote.driveFileId,
          driveFileUrl: local.driveFileUrl || remote.driveFileUrl,
          syncStatus: 'synced'
        });
      } else {
        pulledNewCount++;
        merged.push({
          ...remote,
          // 保留本機既有的快取預覽圖，免重複下載
          photoDataUrl: remote.photoDataUrl || local.photoDataUrl,
          syncStatus: 'synced'
        });
      }
    }
  }

  merged.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  return {
    mergedActiveAndArchived: merged,
    removedCount,
    pulledNewCount,
    pushedLocalNewerCount
  };
}

/**
 * 檢查目前是否有網路訊號（防呆）
 */
export function isDeviceOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

/**
 * 將底層網路／傳輸例外轉為清楚的繁體中文操作指引
 */
export function formatNetworkError(err: unknown): string {
  if (!isDeviceOnline()) {
    return '目前裝置無網路訊號，已安全中斷雲端傳輸。你的本機資料與照片均完好無損，待有訊號後再按同步即可續傳。';
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (/Failed to fetch|NetworkError|Load failed|AbortError/i.test(msg)) {
    return '網路連線中斷或訊號不穩定，傳輸已安全暫停（已上傳完成的支票照片已自動紀錄，不會重複上傳）。請確認訊號穩定後重試。';
  }
  return msg;
}
