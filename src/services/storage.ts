import type { AppSettings, CheckRecord } from '../types';

const DB_NAME = 'check_calendar_db';
const DB_VERSION = 2;
const STORE_NAME = 'checks';
const KV_STORE_NAME = 'kv';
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

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(KV_STORE_NAME)) {
        db.createObjectStore(KV_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('無法開啟本機資料庫'));
  });
}

export async function loadAllChecks(): Promise<CheckRecord[]> {
  const db = await openDb();
  const existing = await new Promise<CheckRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as CheckRecord[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error('讀取支票資料失敗'));
  });

  return existing.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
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
    const db = await openDb();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(KV_STORE_NAME, 'readonly');
      const req = tx.objectStore(KV_STORE_NAME).get(CUSTOM_BG_KEY);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveCustomCalendarBg(dataUrl: string | null): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KV_STORE_NAME, 'readwrite');
    const store = tx.objectStore(KV_STORE_NAME);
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
