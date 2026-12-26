export type CheckType = 'receivable' | 'payable'; // receivable: 應收票據, payable: 應付票據

export type SyncStatus = 'synced' | 'pending' | 'error';

export interface CheckRecord {
  id: string;
  type: CheckType;
  amount: number;
  checkNumber: string; // 支票號碼
  bankCode?: string; // 3碼銀行代碼，例如 004, 822
  bankName: string; // 銀行名稱（含分行可填）
  payee: string; // 收款人 / 往來對象
  dueDate: string; // 到票日期 YYYY-MM-DD（西元）
  isRemitted: boolean; // 已匯款 / 已入帳
  remittedDate?: string; // 實際匯款或入帳日期 YYYY-MM-DD
  remitBatchNote?: string; // 匯款備註（例如批次轉入甲存備註）
  note?: string; // 一般備註
  photoDataUrl?: string; // 本機預覽或壓縮後 Base64 Data URL
  driveFileId?: string; // Google Drive 檔案 ID
  driveFileUrl?: string; // Google Drive 檢視連結
  archivedYear?: number; // 若已年度歸檔，標記歸檔年份（例如 2025）
  syncStatus?: SyncStatus; // 本機與雲端同步狀態
  deletedAt?: string; // 軟刪除時間戳（離線刪除防呆，待同步清除雲端後移除）
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  geminiApiKey: string;
  googleClientId: string;
  googleSpreadsheetId: string;
  googleDriveRootFolderId: string;
  googleQrCardFileId?: string;
  googleQrCardUrl?: string;
  photoMaxWidth: number; // 預設 1600
  photoQuality: number; // 預設 0.78
  lastSyncedAt?: string;
  lastCloudModifiedTime?: string; // 雲端試算表最後修改 ISO 時間，供自動比對雙端是否不同步
  googleUserEmail?: string;
}

export interface OcrResult {
  amount?: number;
  amountChinese?: string; // 國字大寫金額（用於交叉防呆比對）
  amountMismatchWarning?: string;
  checkNumber?: string;
  bankCode?: string;
  bankName?: string;
  payee?: string;
  dueDate?: string; // YYYY-MM-DD（應到日期／到期日）
  rawRocDate?: string; // 原始辨識到的民國到期日，方便核對
  issueDate?: string; // 存根上的開票日／發票日（僅供對照，不會誤當成到期日）
  isStub?: boolean; // 是否為支票存根聯
  dueDateMissingWarning?: string; // 若辨識不到應到日期，明確警告提醒手動填寫
  confidenceNote?: string;
}

export interface SyncProgress {
  step: number;
  totalSteps: number;
  message: string;
}

export type ActiveTab = 'calendar' | 'remit' | 'stats' | 'settings';
