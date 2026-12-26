import type { AppSettings, CheckRecord, SyncProgress } from '../types';
import { dataUrlToBlob } from '../utils/image';
import { generateInstallQrCardBlob, OFFICIAL_APP_URL } from '../utils/qrCard';
import { formatNetworkError, isDeviceOnline, smartMergeChecks } from './syncEngine';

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

const DRIVE_ROOT_FOLDER_NAME = '票曆_支票管理系統';
const SPREADSHEET_TITLE = '票曆_支票管理資料庫';
const QR_CARD_FILENAME = '00_換手機掃描安裝_票曆App_QRCode.png';
const SHEET_ACTIVE_TAB = '現役支票';
const SHEET_HANDOFF_TAB = '換機安裝與說明';
const REQUEST_TIMEOUT_MS = 25000;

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

function assertOnline(): void {
  if (!isDeviceOnline()) {
    throw new Error('目前無網路訊號，已安全取消雲端傳輸。本機資料已保留，請待恢復訊號後再試。');
  }
}

function loadGisScript(): Promise<void> {
  assertOnline();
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
    script.onerror = () => reject(new Error('無法載入 Google 登入元件，請確認網路訊號'));
    document.head.appendChild(script);
  });
}

export function isGoogleSignedIn(): boolean {
  return Boolean(cachedAccessToken && Date.now() < tokenExpiresAt);
}

export async function signInGoogle(clientId: string): Promise<{ token: string; email?: string }> {
  assertOnline();
  if (!clientId.trim()) {
    throw new Error('請先填入你的 Google OAuth Client ID');
  }

  // 若 index.html 已預載完成，直接同步呼叫 requestAccessToken，避免 iOS Safari 認定手勢過期阻擋彈窗！
  if (!window.google?.accounts?.oauth2) {
    await loadGisScript();
  }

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
    // 非必要資訊，略過錯誤
  }

  return { token, email };
}

async function googleFetch(url: string, options: RequestInit = {}): Promise<Response> {
  assertOnline();
  if (!cachedAccessToken || Date.now() >= tokenExpiresAt) {
    throw new Error('Google 登入已逾時，請重新點擊「連結 Google 帳號」');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${cachedAccessToken}`);
    const res = await fetch(url, { ...options, headers, signal: controller.signal });
    if (!res.ok) {
      const errBody = await res.text();
      if (res.status === 401) {
        cachedAccessToken = null;
        tokenExpiresAt = 0;
        throw new Error('Google 登入憑證已過期，請重新連結 Google 帳號後再試。');
      }
      throw new Error(`Google API 回應錯誤（HTTP ${res.status}）：${errBody.slice(0, 160)}`);
    }
    return res;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('網路訊號過弱導致連線逾時（25 秒），已安全中止傳輸，請於訊號穩定處重試。');
    }
    throw new Error(formatNetworkError(err));
  } finally {
    clearTimeout(timer);
  }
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
 * 自動尋找既有的「票曆_支票管理資料庫」試算表（新手機登入免手動輸入 ID！）
 */
async function findExistingSpreadsheetByName(): Promise<string | null> {
  const q = `mimeType='application/vnd.google-apps.spreadsheet' and name='${SPREADSHEET_TITLE}' and trashed=false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`;
  const res = await googleFetch(url);
  const json = await res.json();
  if (json.files && json.files.length > 0) {
    return json.files[0].id as string;
  }
  return null;
}

/**
 * 上傳或更新「00_換手機掃描安裝_票曆App_QRCode.png」到 Google 雲端硬碟根資料夾，
 * 讓使用者就算舊手機不在身邊，打開 Google 雲端硬碟就能直接掃 QR Code 安裝並還原！
 */
export async function ensureDriveInstallQrCard(
  rootFolderId: string
): Promise<{ fileId: string; webViewLink: string }> {
  const q = `name='${QR_CARD_FILENAME}' and '${rootFolderId}' in parents and trashed=false`;
  const searchRes = await googleFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,webViewLink)`
  );
  const searchJson = await searchRes.json();
  if (searchJson.files && searchJson.files.length > 0) {
    const existing = searchJson.files[0];
    return {
      fileId: existing.id as string,
      webViewLink: (existing.webViewLink as string) || `https://drive.google.com/file/d/${existing.id}/view`
    };
  }

  const blob = await generateInstallQrCardBlob(OFFICIAL_APP_URL);
  const metadata = {
    name: QR_CARD_FILENAME,
    parents: [rootFolderId],
    mimeType: 'image/png',
    description: '換新手機時可直接掃描此 QR Code 安裝「票曆 CheckCalendar」App（僅含官方 HTTPS 網址，無任何金鑰）'
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, QR_CARD_FILENAME);

  const uploadRes = await googleFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    { method: 'POST', body: form }
  );
  const created = await uploadRes.json();
  return {
    fileId: created.id as string,
    webViewLink: (created.webViewLink as string) || `https://drive.google.com/file/d/${created.id}/view`
  };
}

/**
 * 自動尋找或建立 Google 試算表與 Google 雲端硬碟根資料夾（支援換新手機自動認出舊資料！）
 */
export async function ensureCloudResources(
  settings: AppSettings
): Promise<{
  spreadsheetId: string;
  driveRootFolderId: string;
  qrCardFileId: string;
  qrCardUrl: string;
}> {
  let driveRootFolderId = settings.googleDriveRootFolderId;
  if (!driveRootFolderId) {
    driveRootFolderId = await findOrCreateDriveFolder(DRIVE_ROOT_FOLDER_NAME);
  }

  let spreadsheetId = settings.googleSpreadsheetId;
  if (!spreadsheetId) {
    // 優先搜尋既有的雲端試算表，換新手機時自動對接舊資料，不會重複建新檔！
    const existingSheetId = await findExistingSpreadsheetByName();
    if (existingSheetId) {
      spreadsheetId = existingSheetId;
    } else {
      const createRes = await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          properties: { title: SPREADSHEET_TITLE },
          sheets: [{ properties: { title: SHEET_ACTIVE_TAB } }]
        })
      });
      const sheetData = await createRes.json();
      spreadsheetId = sheetData.spreadsheetId as string;

      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_ACTIVE_TAB}!A1:Q1`)}?valueInputOption=USER_ENTERED`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: [SHEET_HEADERS] })
        }
      );
    }
  }

  // 自動確保雲端硬碟內有換機 QR Code 卡片，萬一舊手機遺失也能從雲端硬碟掃描
  const qrCard = await ensureDriveInstallQrCard(driveRootFolderId);

  return {
    spreadsheetId,
    driveRootFolderId,
    qrCardFileId: qrCard.fileId,
    qrCardUrl: qrCard.webViewLink
  };
}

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
    syncStatus: 'synced',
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
 * 在 Google 試算表內自動維護「換機安裝與說明」分頁，方便忘記舊手機時直接查看 QR 卡片連結與還原步驟
 */
async function updateHandoffSheetTab(
  spreadsheetId: string,
  driveRootFolderId: string,
  qrCardUrl: string
): Promise<void> {
  await ensureSheetTabExists(spreadsheetId, SHEET_HANDOFF_TAB);
  const rows = [
    ['票曆 CheckCalendar — 換新手機安裝與雲端還原中心', ''],
    ['App 官方安全網址（HTTPS）', OFFICIAL_APP_URL],
    ['換機安裝 QR Code 圖片（存於你的 Google 雲端硬碟）', qrCardUrl],
    ['本試算表 ID', spreadsheetId],
    ['支票照片雲端資料夾連結', `https://drive.google.com/drive/folders/${driveRootFolderId}`],
    ['最後更新時間', new Date().toLocaleString('zh-TW')],
    ['', ''],
    ['【新手機 3 步驟還原說明】', ''],
    ['步驟 1', '打開上方「換機安裝 QR Code 圖片」用新手機相機掃描（或直接點擊官方網址）。'],
    ['步驟 2', 'iPhone（Safari 分享 → 加入主畫面）／ Android（Chrome 選單 → 安裝應用程式）。'],
    ['步驟 3', '在 App「雲端與設定」登入同一個 Google 帳號 → 按「智慧雙向同步」，系統會自動認出這份試算表並還原全部支票！'],
    ['資安聲明', '本分頁與 QR 圖片均不含任何 API 金鑰或密碼，不會造成外洩風險。']
  ];

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_HANDOFF_TAB}!A1:B${rows.length}`)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rows })
    }
  );
}

export async function pullChecksFromGoogleCloud(spreadsheetId: string): Promise<CheckRecord[]> {
  assertOnline();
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

export interface SmartSyncResult {
  mergedChecks: CheckRecord[];
  spreadsheetId: string;
  driveRootFolderId: string;
  qrCardFileId: string;
  qrCardUrl: string;
  cloudModifiedTime?: string;
  uploadedPhotosCount: number;
  pulledNewCount: number;
  pushedLocalNewerCount: number;
  removedCount: number;
  verifiedActiveRows: number;
}

/**
 * 企業級「智慧雙向同步」流程（含斷線續傳、智慧合併防覆蓋、寫後讀回驗證）：
 * 1. 檢查網路與雲端試算表／雲端硬碟資料夾（含換機 QR 卡片）
 * 2. 逐張上傳尚未同步的支票照片（每張成功即立即回存本機，斷訊絕不重複傳）
 * 3. 拉回雲端既有紀錄並與本機執行「時間戳智慧合併＋離線刪除防呆」
 * 4. 寫入雲端試算表（現役支票 + 各年度歸檔分頁 + 換機安裝與說明分頁）
 * 5. 讀回雲端筆數驗證，確認寫入 100% 完整無漏筆
 */
export async function smartSyncWithGoogleCloud(
  localChecks: CheckRecord[],
  settings: AppSettings,
  callbacks: {
    onProgress?: (p: SyncProgress) => void;
    onPhotoCheckpointed?: (updatedCheck: CheckRecord) => Promise<void>;
  } = {}
): Promise<SmartSyncResult> {
  const totalSteps = 5;
  const emit = (step: number, message: string) =>
    callbacks.onProgress?.({ step, totalSteps, message });

  assertOnline();
  emit(1, '檢查網路訊號與 Google 雲端資料庫／換機 QR 卡片...');
  const { spreadsheetId, driveRootFolderId, qrCardFileId, qrCardUrl } =
    await ensureCloudResources(settings);

  // 步驟 2：逐張上傳尚未傳至雲端硬碟的照片（中途斷訊已傳的會立刻保留 checkpoint）
  const workingLocal: CheckRecord[] = [];
  const photosToUpload = localChecks.filter(
    (c) => !c.deletedAt && c.photoDataUrl && !c.driveFileId
  );
  let uploadedPhotosCount = 0;

  for (const check of localChecks) {
    if (!check.deletedAt && check.photoDataUrl && !check.driveFileId) {
      assertOnline();
      emit(
        2,
        `正在上傳支票照片至雲端硬碟（${uploadedPhotosCount + 1} / ${photosToUpload.length}）...`
      );
      const uploaded = await uploadCheckPhotoToDrive(check, driveRootFolderId);
      const checkpointed: CheckRecord = {
        ...check,
        driveFileId: uploaded.fileId,
        driveFileUrl: uploaded.webViewLink,
        updatedAt: new Date().toISOString()
      };
      // 立即落盤本機 IndexedDB，避免後面若突然斷線造成這張照片重複上傳
      await callbacks.onPhotoCheckpointed?.(checkpointed);
      workingLocal.push(checkpointed);
      uploadedPhotosCount++;
    } else {
      workingLocal.push(check);
    }
  }
  if (photosToUpload.length === 0) {
    emit(2, '支票照片均已備份至雲端硬碟，略過重複上傳。');
  }

  // 步驟 3：拉回雲端資料並執行雙向智慧合併
  emit(3, '比對本機與雲端試算表紀錄（智慧合併防覆蓋）...');
  const remoteChecks = await pullChecksFromGoogleCloud(spreadsheetId);
  const mergeResult = smartMergeChecks(workingLocal, remoteChecks);
  const finalChecks = mergeResult.mergedActiveAndArchived;

  // 步驟 4：寫入雲端試算表（現役 + 歷史歸檔 + 換機安裝分頁）
  emit(4, `寫入 ${finalChecks.length} 筆合併後支票資料至 Google 試算表...`);
  const activeChecks = finalChecks.filter((c) => !c.archivedYear);
  const archivedByYear = new Map<number, CheckRecord[]>();
  for (const c of finalChecks) {
    if (c.archivedYear) {
      const list = archivedByYear.get(c.archivedYear) ?? [];
      list.push(c);
      archivedByYear.set(c.archivedYear, list);
    }
  }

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

  await updateHandoffSheetTab(spreadsheetId, driveRootFolderId, qrCardUrl);

  // 步驟 5：寫後讀回驗證（確認雲端實際筆數與預期一致，絕無漏筆！）
  emit(5, '正在驗證雲端寫入完整性...');
  const verifyRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`${SHEET_ACTIVE_TAB}!A2:A`)}`
  );
  const verifyJson = await verifyRes.json();
  const verifiedActiveRows: number = (verifyJson.values ?? []).length;

  if (verifiedActiveRows !== activeChecks.length) {
    throw new Error(
      `雲端寫入驗證未通過：預期 ${activeChecks.length} 筆現役支票，但雲端讀回 ${verifiedActiveRows} 筆。請確認網路穩定後再試一次。`
    );
  }

  // 取得本次同步後雲端試算表的最新 modifiedTime，作為日後自動檢查是否不同步的基準
  const cloudModifiedTime = await fetchRemoteSpreadsheetModifiedTime(spreadsheetId).catch(
    () => new Date().toISOString()
  );

  return {
    mergedChecks: finalChecks,
    spreadsheetId,
    driveRootFolderId,
    qrCardFileId,
    qrCardUrl,
    cloudModifiedTime: cloudModifiedTime ?? new Date().toISOString(),
    uploadedPhotosCount,
    pulledNewCount: mergeResult.pulledNewCount,
    pushedLocalNewerCount: mergeResult.pushedLocalNewerCount,
    removedCount: mergeResult.removedCount,
    verifiedActiveRows
  };
}

/**
 * 輕量檢查 Google 試算表最後修改時間（僅查詢單一欄位 modifiedTime），
 * 讓手機端自動偵測「另一台手機是否已更新雲端資料」，並在頂部主動跳出警示！
 */
export async function fetchRemoteSpreadsheetModifiedTime(
  spreadsheetId: string
): Promise<string | null> {
  if (!spreadsheetId || !isDeviceOnline() || !isGoogleSignedIn()) return null;
  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(spreadsheetId)}?fields=modifiedTime`
  );
  const json = await res.json();
  return typeof json.modifiedTime === 'string' ? json.modifiedTime : null;
}

/**
 * 直接在 App 內部向 Google Drive API 載入支票原圖並轉為 Data URL：
 * 徹底解決 iPhone 桌面 PWA 點外部連結看圖會跳出並重整回首頁的問題！
 */
export async function fetchDrivePhotoDataUrl(
  fileId: string,
  clientId: string
): Promise<string> {
  assertOnline();
  if (!isGoogleSignedIn()) {
    if (!clientId.trim()) {
      throw new Error('請先在「雲端與設定」填入 Google Client ID 並連結帳號，即可於 App 內直接開啟雲端原圖。');
    }
    await signInGoogle(clientId.trim());
  }

  const res = await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
  );
  const blob = await res.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('讀取雲端支票圖片失敗'));
    reader.readAsDataURL(blob);
  });
}
