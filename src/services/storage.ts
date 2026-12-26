import type { AppSettings, CheckRecord } from '../types';

const DB_NAME = 'check_calendar_db';
const DB_VERSION = 2; // 保持與 v1.8 相容避免 VersionError，搭配 onversionchange 與 onblocked 防鎖死
const STORE_NAME = 'checks';

const BG_DB_NAME = 'check_calendar_bg_db';
const BG_DB_VERSION = 1;
const BG_STORE_NAME = 'media';
const CUSTOM_BG_KEY = 'calendar_custom_bg';
const SETTINGS_KEY = 'check_calendar_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  geminiApiKey: '',
  googleClientId: '',
  googleSpreadsheetId: '',
  googleDriveRootFolderId: '',
  photoMaxWidth: 1600,
  photoQuality: 0.78
};

function openIdbSafe(
  name: string,
  version: number,
  onUpgrade: (db: IDBDatabase) => void
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('開啟本機資料庫逾時，請重新整理頁面'));
      }
    }, 4500);

    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => {
      onUpgrade(request.result);
    };
    request.onblocked = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('本機資料庫被其他分頁佔用，請關閉多餘分頁後再試'));
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // 允許其他分頁／版本安全接管，不鎖死 iOS PWA
      db.onversionchange = () => {
        db.close();
      };
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(db);
      }
    };
    request.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(request.error ?? new Error('無法開啟本機資料庫'));
      }
    };
  });
}

function openDb(): Promise<IDBDatabase> {
  return openIdbSafe(DB_NAME, DB_VERSION, (db) => {
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME, { keyPath: 'id' });
    }
  });
}

function openBgDb(): Promise<IDBDatabase> {
  return openIdbSafe(BG_DB_NAME, BG_DB_VERSION, (db) => {
    if (!db.objectStoreNames.contains(BG_STORE_NAME)) {
      db.createObjectStore(BG_STORE_NAME);
    }
  });
}

export async function loadAllChecks(): Promise<CheckRecord[]> {
  try {
    const db = await openDb();
    const existing = await new Promise<CheckRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as CheckRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('讀取支票資料失敗'));
    });

    return existing.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  } catch (err) {
    console.error('loadAllChecks error:', err);
    return [];
  }
}

export async function saveCheck(record: CheckRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('儲存支票失敗'));
  });
}

export async function saveChecksBulk(records: CheckRecord[]): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const r of records) {
      store.put(r);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('批次儲存支票失敗'));
  });
}

export async function deleteCheck(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('刪除支票失敗'));
  });
}

export async function clearAllChecks(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('清除支票資料失敗'));
  });
}

export async function loadCustomCalendarBg(): Promise<string | null> {
  try {
    const db = await openBgDb();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(BG_STORE_NAME, 'readonly');
      const req = tx.objectStore(BG_STORE_NAME).get(CUSTOM_BG_KEY);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveCustomCalendarBg(dataUrl: string | null): Promise<void> {
  const db = await openBgDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BG_STORE_NAME, 'readwrite');
    const store = tx.objectStore(BG_STORE_NAME);
    if (dataUrl) store.put(dataUrl, CUSTOM_BG_KEY);
    else store.delete(CUSTOM_BG_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('儲存自訂月曆背景失敗'));
  });
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
