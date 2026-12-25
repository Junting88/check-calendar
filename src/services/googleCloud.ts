import type { AppSettings, CheckRecord } from '../types';
import { dataUrlToBlob } from '../utils/image';

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string; expires_in?: number }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  }
}

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email'
].join(' ');

const SHEET_ACTIVE_TAB = '現役支票';
const SHEET_HEADERS = [
  'ID',
  '票據類型',
  '到票日期',
  '金額',
  '支票號碼',
  '銀行代碼',
  '銀行名稱',
  '收款人/對象',
  '匯款狀態',
  '實際匯款日',
  '匯款備註',
  '一般備註',
  '雲端照片ID',
  '雲端照片連結',
  '歸檔年度',
  '建立時間',
  '更新時間'
];

let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;

function loadGisScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('無法載入 Google 登入元件')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('無法載入 Google 登入元件，請確認網路連線'));
    document.head.appendChild(script);
  });
}

export function isGoogleSignedIn(): boolean {
  return Boolean(cachedAccessToken && Date.now() < tokenExpiresAt);
}

export async function signInGoogle(clientId: string): Promise<{ token: string; email?: string }> {
  if (!clientId.trim()) {
    throw new Error('請先填入你的 Google OAuth Client ID');
  }
  await loadGisScript();

  const token = await new Promise<string>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: SCOPES,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error ? `Google 授權失敗：${resp.error}` : '未取得授權憑證'));
          return;
        }
        cachedAccessToken = resp.access_token;
        tokenExpiresAt = Date.now() + ((resp.expires_in ?? 3500) - 60) * 1000;
        resolve(resp.access_token);
      }
    });
    client.requestAccessToken({ prompt: '' });
  });

  // 取得登入 Email 方便使用者確認帳號
  let email: string | undefined;
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.ok) {
      const info = await res.json();
      email = info.email;
    }
  } catch {
    // 非必要，忽略錯誤
  }

  return { token, email };
}

async function googleFetch(url: string, options: RequestInit = {}): Promise<Response> {
  if (!cachedAccessToken || Date.now() >= tokenExpiresAt) {
    throw new Error('Google 登入已逾時，請重新點擊「連結 Google 帳號」');
  }
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${cachedAccessToken}`);
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Google API 錯誤（${res.status}）：${errBody.slice(0, 200)}`);
  }
  return res;
}

async function findOrCreateDriveFolder(name: string, parentId?: string): Promise<string> {
  const safeName = name.replace(/'/g, "\\'");
  const qParts = [
    `mimeType='application/vnd.google-apps.folder'`,
    `name='${safeName}'`,
    `trashed=false`
  ];
  if (parentId) {
    qParts.push(`'${parentId}' in parents`);
  }
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(qParts.join(' and '))}&fields=files(id,name)`;
  const searchRes = await googleFetch(searchUrl);
  const searchJson = await searchRes.json();
  if (searchJson.files && searchJson.files.length > 0) {
    return searchJson.files[0].id as string;
  }

  const createRes = await googleFetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {})
    })
  });
  const created = await createRes.json();
  return created.id as string;
}

/**
 * 自動建立或確認 Google 試算表與 Google 雲端硬碟根資料夾
 */
export async function ensureCloudResources(
  settings: AppSettings
): Promise<{ spreadsheetId: string; driveRootFolderId: string }> {
  let driveRootFolderId = settings.googleDriveRootFolderId;
  if (!driveRootFolderId) {
    driveRootFolderId = await findOrCreateDriveFolder('票曆_支票管理系統');
  }

  let spreadsheetId = settings.googleSpreadsheetId;
  if (!spreadsheetId) {
    const createRes = await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        properties: { title: '票曆_支票管理資料庫' },
        sheets: [{ properties: { title: SHEET_ACTIVE_TAB } }]
      })
    });
    const sheetData = await createRes.json();
    spreadsheetId = sheetData.spreadsheetId as string;

    // 寫入表頭
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_ACTIVE_TAB}!A1:Q1`)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [SHEET_HEADERS] })
      }
    );
  }

  return { spreadsheetId, driveRootFolderId };
}

/**
 * 上傳壓縮後的支票照片至 Google Drive，自動按「年份 / 年-月」建立資料夾
 * 路徑範例：票曆_支票管理系統 / 2026 / 2026-12 / 20261225_應付_150000_票號AA1234567.jpg
 */
export async function uploadCheckPhotoToDrive(
  check: CheckRecord,
  rootFolderId: string
): Promise<{ fileId: string; webViewLink: string }> {
  if (!check.photoDataUrl) {
    throw new Error('此筆支票無照片可上傳');
  }

  const [year, month] = check.dueDate.split('-');
  const yearFolderId = await findOrCreateDriveFolder(year || '未分類', rootFolderId);
  const monthFolderId = await findOrCreateDriveFolder(`${year}-${month}`, yearFolderId);

  const typeLabel = check.type === 'receivable' ? '應收' : '應付';
  const safeNum = (check.checkNumber || '無票號').replace(/[/\\:*?"<>|]/g, '');
  const dateCompact = check.dueDate.replace(/-/g, '');
  const fileName = `${dateCompact}_${typeLabel}_${check.amount}_票號${safeNum}.jpg`;

  const metadata = {
    name: fileName,
    parents: [monthFolderId],
    mimeType: 'image/jpeg'
  };

  const blob = dataUrlToBlob(check.photoDataUrl);
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName);

  const uploadRes = await googleFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      body: form
    }
  );
  const data = await uploadRes.json();
  return {
    fileId: data.id as string,
    webViewLink: (data.webViewLink as string) || `https://drive.google.com/file/d/${data.id}/view`
  };
}

function recordToRow(c: CheckRecord): string[] {
  return [
    c.id,
    c.type === 'receivable' ? '應收' : '應付',
    c.dueDate,
    String(c.amount),
    c.checkNumber,
    c.bankCode ?? '',
    c.bankName,
    c.payee,
    c.isRemitted ? '已匯款' : '未匯款',
    c.remittedDate ?? '',
    c.remitBatchNote ?? '',
    c.note ?? '',
    c.driveFileId ?? '',
    c.driveFileUrl ?? '',
    c.archivedYear ? String(c.archivedYear) : '',
    c.createdAt,
    c.updatedAt
  ];
}

function rowToRecord(row: string[]): CheckRecord | null {
  if (!row || !row[0] || row[0] === 'ID') return null;
  return {
    id: row[0],
    type: row[1] === '應收' ? 'receivable' : 'payable',
    dueDate: row[2] || '',
    amount: Number(row[3]) || 0,
    checkNumber: row[4] || '',
    bankCode: row[5] || undefined,
    bankName: row[6] || '',
    payee: row[7] || '',
    isRemitted: row[8] === '已匯款',
    remittedDate: row[9] || undefined,
    remitBatchNote: row[10] || undefined,
    note: row[11] || undefined,
    driveFileId: row[12] || undefined,
    driveFileUrl: row[13] || undefined,
    archivedYear: row[14] ? Number(row[14]) : undefined,
    createdAt: row[15] || new Date().toISOString(),
    updatedAt: row[16] || new Date().toISOString()
  };
}

async function ensureSheetTabExists(spreadsheetId: string, tabTitle: string): Promise<void> {
  const metaRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`
  );
  const meta = await metaRes.json();
  const exists = (meta.sheets as Array<{ properties: { title: string } }>).some(
    (s) => s.properties.title === tabTitle
  );
  if (!exists) {
    await googleFetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [{ addSheet: { properties: { title: tabTitle } } }]
      })
    });
  }
}

/**
 * 將本機支票同步寫入 Google Sheets（現役支票與各年度歷史歸檔自動分頁存放）
 */
export async function syncChecksToGoogleCloud(
  checks: CheckRecord[],
  settings: AppSettings
): Promise<{ updatedChecks: CheckRecord[]; spreadsheetId: string; driveRootFolderId: string }> {
  const { spreadsheetId, driveRootFolderId } = await ensureCloudResources(settings);

  // 1. 先將尚未上傳到 Google Drive 的照片自動上傳並按年/月歸檔
  const updatedChecks: CheckRecord[] = [];
  for (const check of checks) {
    if (check.photoDataUrl && !check.driveFileId) {
      const uploaded = await uploadCheckPhotoToDrive(check, driveRootFolderId);
      updatedChecks.push({
        ...check,
        driveFileId: uploaded.fileId,
        driveFileUrl: uploaded.webViewLink,
        updatedAt: new Date().toISOString()
      });
    } else {
      updatedChecks.push(check);
    }
  }

  // 2. 分流：現役支票 vs 各年度歷史歸檔分頁
  const activeChecks = updatedChecks.filter((c) => !c.archivedYear);
  const archivedByYear = new Map<number, CheckRecord[]>();
  for (const c of updatedChecks) {
    if (c.archivedYear) {
      const list = archivedByYear.get(c.archivedYear) ?? [];
      list.push(c);
      archivedByYear.set(c.archivedYear, list);
    }
  }

  // 寫入現役支票分頁
  await ensureSheetTabExists(spreadsheetId, SHEET_ACTIVE_TAB);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_ACTIVE_TAB}!A:Q`)}:clear`,
    { method: 'POST' }
  );
  const activeRows = [SHEET_HEADERS, ...activeChecks.map(recordToRow)];
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_ACTIVE_TAB}!A1:Q${activeRows.length}`)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: activeRows })
    }
  );

  // 寫入各年度歸檔分頁
  for (const [year, list] of archivedByYear.entries()) {
    const tabName = `${year}歷史歸檔`;
    await ensureSheetTabExists(spreadsheetId, tabName);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${tabName}!A:Q`)}:clear`,
      { method: 'POST' }
    );
    const rows = [SHEET_HEADERS, ...list.map(recordToRow)];
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${tabName}!A1:Q${rows.length}`)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: rows })
      }
    );
  }

  return { updatedChecks, spreadsheetId, driveRootFolderId };
}

/**
 * 從 Google Sheets 還原現役與歷史歸檔資料（換手機時一鍵拉回全部資料）
 */
export async function pullChecksFromGoogleCloud(
  spreadsheetId: string
): Promise<CheckRecord[]> {
  if (!spreadsheetId) {
    throw new Error('尚未連結 Google 試算表 ID');
  }
  const metaRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`
  );
  const meta = await metaRes.json();
  const titles: string[] = (meta.sheets as Array<{ properties: { title: string } }>)
    .map((s) => s.properties.title)
    .filter((t) => t === SHEET_ACTIVE_TAB || t.endsWith('歷史歸檔'));

  const allRecords: CheckRecord[] = [];
  for (const title of titles) {
    const valRes = await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${title}!A2:Q`)}`
    );
    const valJson = await valRes.json();
    const rows: string[][] = valJson.values ?? [];
    for (const row of rows) {
      const rec = rowToRecord(row);
      if (rec) allRecords.push(rec);
    }
  }
  return allRecords;
}
