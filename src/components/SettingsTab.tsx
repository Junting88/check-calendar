import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  Upload,
  Wifi,
  WifiOff
} from 'lucide-react';
import type { AppSettings, CheckRecord, SyncProgress } from '../types';
import { APP_VERSION } from '../version';
import { QrScannerModal } from './QrScannerModal';
import {
  isGoogleSignedIn,
  signInGoogle,
  smartSyncWithGoogleCloud
} from '../services/googleCloud';
import { exportChecksToCsv } from '../services/exportCsv';
import { formatBytes } from '../utils/format';
import {
  generateInstallQrCardBlob,
  generateOfflineQrDataUrl,
  OFFICIAL_APP_URL
} from '../utils/qrCard';
import {
  buildTransferLink,
  decryptTransferConfig,
  encryptTransferConfig,
  normalizeTransferPayload
} from '../utils/cryptoTransfer';

interface SettingsTabProps {
  checks: CheckRecord[];
  settings: AppSettings;
  isOnline: boolean;
  pendingSyncCount: number;
  incomingTransferPayload?: string;
  onClearIncomingTransfer?: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onCheckpointCheck: (updated: CheckRecord) => Promise<void>;
  onReplaceAllChecks: (next: CheckRecord[]) => Promise<void>;
  onArchiveYear: (year: number) => Promise<number>;
  onUnarchiveYear: (year: number) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export function SettingsTab({
  checks,
  settings,
  isOnline,
  pendingSyncCount,
  incomingTransferPayload,
  onClearIncomingTransfer,
  onUpdateSettings,
  onCheckpointCheck,
  onReplaceAllChecks,
  onArchiveYear,
  onUnarchiveYear,
  onClearAll
}: SettingsTabProps) {
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const [geminiKey, setGeminiKey] = useState(settings.geminiApiKey);
  const [googleClientId, setGoogleClientId] = useState(settings.googleClientId);
  const [spreadsheetId, setSpreadsheetId] = useState(settings.googleSpreadsheetId);
  const [driveFolderId, setDriveFolderId] = useState(settings.googleDriveRootFolderId);
  const [photoMaxWidth, setPhotoMaxWidth] = useState(settings.photoMaxWidth);
  const [photoQuality, setPhotoQuality] = useState(settings.photoQuality);

  const [archiveTargetYear, setArchiveTargetYear] = useState<number>(
    new Date().getFullYear() - 1
  );
  const [cloudBusy, setCloudBusy] = useState<boolean>(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [signedIn, setSignedIn] = useState<boolean>(isGoogleSignedIn());
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // 本機離線安裝 QR Code（純網址，不含任何密鑰）
  const [installQrUrl, setInstallQrUrl] = useState<string>('');

  // AES-256 加密換機轉移狀態
  const [exportPass, setExportPass] = useState<string>('');
  const [encryptedPayload, setEncryptedPayload] = useState<string>('');
  const [encryptedLink, setEncryptedLink] = useState<string>('');
  const [encryptedQrUrl, setEncryptedQrUrl] = useState<string>('');
  const [importPayload, setImportPayload] = useState<string>(incomingTransferPayload ?? '');
  const [importPass, setImportPass] = useState<string>('');
  const [cryptoBusy, setCryptoBusy] = useState<boolean>(false);
  const [qrScannerOpen, setQrScannerOpen] = useState<boolean>(false);
  const decryptSectionRef = useRef<HTMLDivElement>(null);
  const importPassInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (incomingTransferPayload) {
      setImportPayload(incomingTransferPayload);
      setStatusMessage({
        type: 'ok',
        text: '已從 QR Code 自動帶入加密設定！請在下方輸入你設定的臨時轉移密碼，按「本機解密並套用設定」即可完成。'
      });
      setTimeout(() => {
        decryptSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
    }
  }, [incomingTransferPayload]);

  useEffect(() => {
    generateOfflineQrDataUrl(OFFICIAL_APP_URL, 260)
      .then(setInstallQrUrl)
      .catch(() => {});
  }, []);

  const visibleChecks = useMemo(() => checks.filter((c) => !c.deletedAt), [checks]);

  const storageStats = useMemo(() => {
    let photoCount = 0;
    let photoBytes = 0;
    const archivedYearsMap = new Map<number, number>();
    let activeCount = 0;

    for (const c of visibleChecks) {
      if (c.archivedYear) {
        archivedYearsMap.set(c.archivedYear, (archivedYearsMap.get(c.archivedYear) ?? 0) + 1);
      } else {
        activeCount++;
      }
      if (c.photoDataUrl) {
        photoCount++;
        photoBytes += Math.round((c.photoDataUrl.length * 3) / 4);
      }
    }

    const eligibleForArchive = visibleChecks.filter(
      (c) =>
        !c.archivedYear &&
        c.isRemitted &&
        Number(c.dueDate.slice(0, 4)) <= archiveTargetYear
    ).length;

    return {
      activeCount,
      photoCount,
      photoBytes,
      eligibleForArchive,
      archivedYears: Array.from(archivedYearsMap.entries()).sort((a, b) => b[0] - a[0])
    };
  }, [visibleChecks, archiveTargetYear]);

  function handleSaveConfig() {
    onUpdateSettings({
      ...settings,
      geminiApiKey: geminiKey.trim(),
      googleClientId: googleClientId.trim(),
      googleSpreadsheetId: spreadsheetId.trim(),
      googleDriveRootFolderId: driveFolderId.trim(),
      photoMaxWidth,
      photoQuality
    });
    setStatusMessage({ type: 'ok', text: '設定已安全儲存於本機裝置（不會上傳至任何第三方）。' });
  }

  async function handleConnectGoogle() {
    if (!isOnline) {
      setStatusMessage({ type: 'err', text: '目前無網路訊號，無法連線 Google 帳號。' });
      return;
    }
    setCloudBusy(true);
    setStatusMessage(null);
    try {
      const { email } = await signInGoogle(googleClientId.trim());
      setSignedIn(true);
      onUpdateSettings({
        ...settings,
        googleClientId: googleClientId.trim(),
        googleUserEmail: email ?? settings.googleUserEmail
      });
      setStatusMessage({
        type: 'ok',
        text: `已成功連結 Google 帳號${email ? `（${email}）` : ''}！現在可按「智慧雙向同步」自動合併並驗證資料。`
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google 帳號連結失敗'
      });
    } finally {
      setCloudBusy(false);
    }
  }

  async function handleSmartSync() {
    if (!isOnline) {
      setStatusMessage({
        type: 'err',
        text: '目前處於離線無訊號狀態，已安全暫停同步。所有本機資料皆完好，請待恢復訊號後再按同步。'
      });
      return;
    }
    if (cloudBusy) return; // 防連點互斥鎖

    setCloudBusy(true);
    setStatusMessage(null);
    setSyncProgress({ step: 1, totalSteps: 5, message: '準備進行安全雙向同步...' });

    try {
      if (!isGoogleSignedIn()) {
        await signInGoogle(googleClientId.trim());
        setSignedIn(true);
      }

      const latestSettings: AppSettings = {
        ...settings,
        googleClientId: googleClientId.trim(),
        googleSpreadsheetId: spreadsheetId.trim(),
        googleDriveRootFolderId: driveFolderId.trim()
      };

      const result = await smartSyncWithGoogleCloud(checks, latestSettings, {
        onProgress: (p) => setSyncProgress(p),
        onPhotoCheckpointed: onCheckpointCheck
      });

      await onReplaceAllChecks(result.mergedChecks);
      setSpreadsheetId(result.spreadsheetId);
      setDriveFolderId(result.driveRootFolderId);

      onUpdateSettings({
        ...latestSettings,
        googleSpreadsheetId: result.spreadsheetId,
        googleDriveRootFolderId: result.driveRootFolderId,
        googleQrCardFileId: result.qrCardFileId,
        googleQrCardUrl: result.qrCardUrl,
        lastCloudModifiedTime: result.cloudModifiedTime,
        lastSyncedAt: new Date().toLocaleString('zh-TW')
      });

      setStatusMessage({
        type: 'ok',
        text: `雙向同步與讀回驗證成功！現役支票已驗證 ${result.verifiedActiveRows} 筆（新上傳照片 ${result.uploadedPhotosCount} 張、雲端合併 ${result.pulledNewCount} 筆、本機更新 ${result.pushedLocalNewerCount} 筆），雲端硬碟「換機 QR 卡片」也已就緒。`
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '同步過程發生錯誤'
      });
    } finally {
      setCloudBusy(false);
      setSyncProgress(null);
    }
  }

  async function handleDownloadInstallQrCard() {
    try {
      const blob = await generateInstallQrCardBlob(OFFICIAL_APP_URL);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = '00_換手機掃描安裝_票曆App_QRCode.png';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '產出 QR 卡片失敗'
      });
    }
  }

  async function handleGenerateEncryptedTransfer() {
    setCryptoBusy(true);
    setStatusMessage(null);
    try {
      const payload = await encryptTransferConfig(
        {
          geminiApiKey: geminiKey.trim(),
          googleClientId: googleClientId.trim(),
          googleSpreadsheetId: spreadsheetId.trim(),
          googleDriveRootFolderId: driveFolderId.trim()
        },
        exportPass
      );
      // 將加密碼包成 #transfer= 連結，讓 iPhone / Android 相機一掃直接打開 App 自動填好欄位（# 後不傳給伺服器）
      const transferLink = buildTransferLink(OFFICIAL_APP_URL, payload);
      const qr = await generateOfflineQrDataUrl(transferLink, 280);
      setEncryptedPayload(payload);
      setEncryptedLink(transferLink);
      setEncryptedQrUrl(qr);
      setStatusMessage({
        type: 'ok',
        text: '已使用 AES-256-GCM 軍規加密產生換機 QR Code！用 iPhone / Android 相機直接掃描即可自動帶入，只需輸入臨時密碼就完成還原。'
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '加密設定失敗'
      });
    } finally {
      setCryptoBusy(false);
    }
  }

  async function handleDecryptImportTransfer() {
    setCryptoBusy(true);
    setStatusMessage(null);
    try {
      const restored = await decryptTransferConfig(importPayload, importPass);
      setGeminiKey(restored.geminiApiKey);
      setGoogleClientId(restored.googleClientId);
      setSpreadsheetId(restored.googleSpreadsheetId);
      setDriveFolderId(restored.googleDriveRootFolderId);
      onUpdateSettings({
        ...settings,
        geminiApiKey: restored.geminiApiKey,
        googleClientId: restored.googleClientId,
        googleSpreadsheetId: restored.googleSpreadsheetId,
        googleDriveRootFolderId: restored.googleDriveRootFolderId
      });
      setImportPayload('');
      setImportPass('');
      onClearIncomingTransfer?.();
      setStatusMessage({
        type: 'ok',
        text: '設定解密還原成功！現在只要點上方的「智慧雙向同步並驗證」登入 Google 帳號即可拉回全部支票。'
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '解密失敗'
      });
    } finally {
      setCryptoBusy(false);
    }
  }

  async function handleRunArchive() {
    const count = await onArchiveYear(archiveTargetYear);
    if (count === 0) {
      setStatusMessage({
        type: 'ok',
        text: `沒有符合「${archiveTargetYear} 年（含）以前且已匯款」的支票需要歸檔。`
      });
    } else {
      setStatusMessage({
        type: 'ok',
        text: `已將 ${count} 筆 ${archiveTargetYear} 年（含）以前已結清支票移入歷史歸檔！下次同步會同步建立年度歷史工作表。`
      });
    }
  }

  function handleExportJsonBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      checks: visibleChecks
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `票曆完整備份_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportJsonBackup(file: File | undefined) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list: CheckRecord[] = Array.isArray(parsed) ? parsed : parsed.checks;
      if (!Array.isArray(list)) throw new Error('備份檔格式不正確');
      await onReplaceAllChecks(list.map((c) => ({ ...c, syncStatus: 'pending' })));
      setStatusMessage({ type: 'ok', text: `已成功還原 ${list.length} 筆支票紀錄！` });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '匯入備份檔失敗'
      });
    }
  }

  async function handleForceUpdateApp() {
    if (!isOnline) {
      setStatusMessage({ type: 'err', text: '目前無網路訊號，請連上網路後再更新 App 版本。' });
      return;
    }
    try {
      // 僅清除程式快取，絕對不會動到本機 IndexedDB 支票與 localStorage 設定
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // 略過快取清除例外
    }
    // 使用標準官方首頁路徑加時間戳導向，徹底避免 iOS PWA 重整出現 404
    const baseUrl = window.location.origin + window.location.pathname.replace(/[^/]*$/, '');
    window.location.replace(`${baseUrl}?updated=${Date.now()}`);
  }

  return (
    <div className="space-y-4 pb-10">
      {/* 連線狀態與資安防護徽章 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs">
        <div className="flex items-center gap-2 text-xs font-semibold">
          {isOnline ? (
            <>
              <Wifi className="h-4 w-4 text-emerald-600" />
              <span className="text-emerald-700">網路連線正常（HTTPS 加密點對點傳輸）</span>
            </>
          ) : (
            <>
              <WifiOff className="h-4 w-4 text-amber-600" />
              <span className="text-amber-800">目前離線：已鎖定雲端傳輸防出錯，本機記帳完全正常</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!isOnline}
            onClick={handleForceUpdateApp}
            className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-40"
          >
            <RefreshCw className="h-3 w-3" />
            更新至最新版 ({APP_VERSION})
          </button>
          <div className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
            <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
            CSP 防惡意植入
          </div>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-medium leading-relaxed ${
            statusMessage.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* 1. Google 試算表＋雲端硬碟智慧同步（含離線防呆與寫後驗證） */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Cloud className="h-4 w-4 text-blue-600" />
            Google 試算表 ＋ 雲端硬碟智慧同步
          </div>
          <div className="flex items-center gap-1.5">
            {pendingSyncCount > 0 && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                待同步 {pendingSyncCount} 筆
              </span>
            )}
            {signedIn && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                已連線
              </span>
            )}
          </div>
        </div>

        <p className="text-xs leading-relaxed text-slate-500">
          採用<strong>時間戳雙向智慧合併＋寫入後讀回筆數驗證</strong>：離線記帳絕不遺失、斷訊照片自動斷點續傳不重複上傳；首次同步還會自動在你的 Google 雲端硬碟建立「<strong>換手機安裝 QR Code 卡片</strong>」與「<strong>換機安裝與說明</strong>」試算表分頁。
        </p>

        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Google OAuth Client ID（Web 應用程式）
            </label>
            <input
              type="text"
              value={googleClientId}
              onChange={(e) => setGoogleClientId(e.target.value)}
              placeholder="xxxxxxxx.apps.googleusercontent.com"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Google 試算表 ID（新手機留空可自動找回）
              </label>
              <input
                type="text"
                value={spreadsheetId}
                onChange={(e) => setSpreadsheetId(e.target.value)}
                placeholder="留空則自動尋找既有試算表或新建"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Google Drive 根資料夾 ID（自動對接）
              </label>
              <input
                type="text"
                value={driveFolderId}
                onChange={(e) => setDriveFolderId(e.target.value)}
                placeholder="留空則自動對應「票曆_支票管理系統」"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* 即時同步進度條 */}
        {syncProgress && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-blue-800">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {syncProgress.message}
              </span>
              <span className="tabular-nums">
                {syncProgress.step}/{syncProgress.totalSteps}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-100">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${(syncProgress.step / syncProgress.totalSteps) * 100}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!isOnline || cloudBusy || !googleClientId.trim()}
            onClick={handleConnectGoogle}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            連結 Google 帳號
          </button>

          <button
            type="button"
            disabled={!isOnline || cloudBusy || !googleClientId.trim()}
            onClick={handleSmartSync}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-40"
          >
            {cloudBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            {isOnline ? '智慧雙向同步並驗證' : '無訊號（暫停同步）'}
          </button>
        </div>

        {(settings.lastSyncedAt || spreadsheetId || driveFolderId || settings.googleQrCardUrl) && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
            {settings.lastSyncedAt && <span>上次驗證同步：{settings.lastSyncedAt}</span>}
            {spreadsheetId && (
              <a
                href={`https://docs.google.com/spreadsheets/d/${spreadsheetId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
              >
                開啟試算表 <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {driveFolderId && (
              <a
                href={`https://drive.google.com/drive/folders/${driveFolderId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
              >
                開啟雲端資料夾 <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {settings.googleQrCardUrl && (
              <a
                href={settings.googleQrCardUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline"
              >
                雲端換機 QR 卡片 <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}
      </section>

      {/* 2. 換新手機安裝 QR Code 與 AES-256 加密安全轉移 */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <QrCode className="h-4 w-4 text-[#1e3a5f]" />
          換手機安裝 QR Code ＆ AES-256 加密設定轉移
        </div>

        {/* 2A. 純網址安裝 QR Code（本機離線生成＋自動備份至 Google 雲端硬碟） */}
        <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:grid-cols-12 sm:items-center">
          <div className="flex justify-center sm:col-span-4">
            {installQrUrl ? (
              <img
                src={installQrUrl}
                alt="票曆安裝 QR Code"
                className="h-40 w-40 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs"
              />
            ) : (
              <div className="flex h-40 w-40 items-center justify-center rounded-xl bg-white text-xs text-slate-400">
                載入 QR 中...
              </div>
            )}
          </div>
          <div className="space-y-2 sm:col-span-8">
            <div className="text-xs font-bold text-slate-800">
              方式 1：掃描 QR Code 直接安裝 App（純 HTTPS 網址，無外洩風險）
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              此 QR Code 由手機<strong>本機離線繪製</strong>（不經過外部網站），僅含官方網址。
              即使舊手機不見了，同步 Google 雲端時已自動把這張 QR 卡片存到你的 Google 雲端硬碟{' '}
              <code className="rounded bg-white px-1 py-0.5 text-[11px]">
                票曆_支票管理系統/00_換手機掃描安裝_票曆App_QRCode.png
              </code>
              ，隨時打開雲端硬碟掃一下就能裝回！
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleDownloadInstallQrCard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a5f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#162d4b]"
              >
                <Download className="h-3.5 w-3.5" />
                下載換機 QR 卡片（PNG）
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(OFFICIAL_APP_URL);
                  setStatusMessage({ type: 'ok', text: '已複製官方安全網址。' });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" />
                複製安裝網址
              </button>
            </div>
          </div>
        </div>

        {/* 2B. AES-256-GCM 軍規加密設定轉移（防截圖外洩金鑰） */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* 舊手機：加密匯出 */}
          <div className="rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Lock className="h-3.5 w-3.5 text-blue-600" />
              舊手機：加密匯出 API 與雲端設定
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              設一組臨時轉移密碼（至少 6 碼），本機用 <strong>AES-256-GCM</strong> 加密，防止被側錄或截圖盜用。
            </p>
            <input
              type="password"
              value={exportPass}
              onChange={(e) => setExportPass(e.target.value)}
              placeholder="設定臨時轉移密碼（至少 6 碼）"
              className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
            />
            <button
              type="button"
              disabled={cryptoBusy || exportPass.trim().length < 6}
              onClick={handleGenerateEncryptedTransfer}
              className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              產生加密轉移 QR Code
            </button>

            {encryptedQrUrl && (
              <div className="space-y-2 rounded-xl bg-slate-50 p-2.5 text-center">
                <img
                  src={encryptedQrUrl}
                  alt="AES-256 加密設定轉移碼"
                  className="mx-auto h-40 w-40 rounded-lg border border-slate-200 bg-white p-1"
                />
                <p className="text-[11px] text-slate-500">
                  用 iPhone / Android 相機直接掃描此 QR Code，會自動開啟並填好加密碼！
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(encryptedLink);
                      setStatusMessage({ type: 'ok', text: '已複製一鍵加密換機連結（點開即自動帶入）。' });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Copy className="h-3 w-3" />
                    複製一鍵換機連結
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(encryptedPayload);
                      setStatusMessage({ type: 'ok', text: '已複製純加密字串（CC1:...，開頭是數字 1）。' });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3 w-3" />
                    複製純加密字串
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 新手機：解密匯入 */}
          <div
            ref={decryptSectionRef}
            className={`rounded-2xl border p-3.5 space-y-2.5 transition-all ${
              incomingTransferPayload
                ? 'border-emerald-400 bg-emerald-50/40 ring-2 ring-emerald-100'
                : 'border-slate-200'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Unlock className="h-3.5 w-3.5 text-emerald-600" />
              新手機：解密還原設定
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              <strong>iPhone／Android 桌面 App 推薦直接按下方掃碼</strong>（全程留在桌面 App 不跳 Safari），免打字、免複製長字串！
            </p>
            <button
              type="button"
              onClick={() => setQrScannerOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1e3a5f] px-3 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#162d4b]"
            >
              <Camera className="h-4 w-4" />
              直接在 App 內掃描舊手機 QR Code
            </button>
            <textarea
              rows={2}
              value={importPayload}
              onChange={(e) => setImportPayload(e.target.value)}
              placeholder="掃碼後會自動填入，也可手動貼上 CC1:... 或換機連結"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900"
            />
            <input
              ref={importPassInputRef}
              type="password"
              value={importPass}
              onChange={(e) => setImportPass(e.target.value)}
              placeholder="輸入舊手機設定的臨時密碼"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            />
            <button
              type="button"
              disabled={cryptoBusy || !importPayload.trim() || !importPass.trim()}
              onClick={handleDecryptImportTransfer}
              className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              本機解密並套用設定
            </button>
          </div>
        </div>
      </section>

      {/* 3. Gemini AI 支票拍照辨識與壓縮設定 */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <KeyRound className="h-4 w-4 text-[#1e3a5f]" />
          AI 支票拍照辨識設定（Gemini Vision）
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          填入你的 Google AI Studio API Key 後，拍照即可自動辨識台灣支票的金額、國字大寫防呆、支票號碼、銀行與民國到期日。Key 僅存於你自己的裝置本機，不會上傳至 GitHub 或第三方伺服器。
        </p>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">
            Gemini API Key
          </label>
          <input
            type="password"
            value={geminiKey}
            onChange={(e) => setGeminiKey(e.target.value)}
            placeholder="AIzaSy..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              支票照片壓縮解析度
            </label>
            <select
              value={photoMaxWidth}
              onChange={(e) => setPhotoMaxWidth(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
            >
              <option value={1400}>省空間（1400px，約 140KB）</option>
              <option value={1600}>標準清晰（1600px，約 200KB）⭐推薦</option>
              <option value={2000}>高畫質（2000px，約 350KB）</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              壓縮品質
            </label>
            <select
              value={photoQuality}
              onChange={(e) => setPhotoQuality(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
            >
              <option value={0.72}>72%（更輕巧）</option>
              <option value={0.78}>78%（推薦平衡）</option>
              <option value={0.86}>86%（印章細節更銳利）</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSaveConfig}
          className="rounded-xl bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162d4b]"
        >
          儲存 AI、雲端 ID 與壓縮設定
        </button>
      </section>

      {/* 4. 年度歷史歸檔 */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Archive className="h-4 w-4 text-purple-600" />
          年度歷史歸檔（長久使用保持流暢）
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          將指定年度（含）以前<strong>已經完成匯款</strong>的歷史支票封存到歷史分頁，不佔用平常滑日曆的空間（未到期與未匯款的支票絕不會被歸檔）。
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={archiveTargetYear}
            onChange={(e) => setArchiveTargetYear(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
          >
            {[0, 1, 2, 3, 4].map((offset) => {
              const y = new Date().getFullYear() - offset;
              return (
                <option key={y} value={y}>
                  {y} 年（民國 {y - 1911} 年）及以前
                </option>
              );
            })}
          </select>
          <button
            type="button"
            onClick={handleRunArchive}
            className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-purple-700"
          >
            <Archive className="h-3.5 w-3.5" />
            歸檔已結清支票（符合 {storageStats.eligibleForArchive} 筆）
          </button>
        </div>

        {storageStats.archivedYears.length > 0 && (
          <div className="rounded-2xl bg-slate-50 p-3 space-y-2">
            <div className="text-xs font-semibold text-slate-600">已歸檔的歷史年度</div>
            {storageStats.archivedYears.map(([year, count]) => (
              <div key={year} className="flex items-center justify-between text-xs">
                <span className="text-slate-700">
                  {year} 年歸檔（共 {count} 筆，可在「區間統計」勾選包含歷史查閱）
                </span>
                <button
                  type="button"
                  onClick={() => onUnarchiveYear(year)}
                  className="text-blue-600 hover:underline"
                >
                  還原至現役
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. 手機安裝指南與本機備份 */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Smartphone className="h-4 w-4 text-emerald-600" />
          雙平台安裝說明 ＆ 本機備份
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          <span>現役支票：{storageStats.activeCount} 筆</span>
          <span>總筆數：{visibleChecks.length} 筆</span>
          <span>本機已存照片：{storageStats.photoCount} 張（約 {formatBytes(storageStats.photoBytes)}）</span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportChecksToCsv(visibleChecks, '票曆全部支票')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            匯出全部 Excel (CSV)
          </button>

          <button
            type="button"
            onClick={handleExportJsonBackup}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Database className="h-3.5 w-3.5" />
            匯出 JSON 備份（含照片）
          </button>

          <input
            ref={jsonInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => handleImportJsonBackup(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            還原 JSON 備份
          </button>

          <button
            type="button"
            onClick={() => {
              if (window.confirm('確定要清除目前本機中的所有支票資料嗎？')) {
                onClearAll();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            清空本機資料
          </button>
        </div>
      </section>

      {/* App 內建離線 QR 掃描器彈窗 */}
      {qrScannerOpen && (
        <QrScannerModal
          onDetected={(rawText) => {
            const normalized = normalizeTransferPayload(rawText);
            setImportPayload(normalized || rawText);
            setQrScannerOpen(false);
            setStatusMessage({
              type: 'ok',
              text: '掃描成功！已自動帶入加密設定，請直接輸入你的臨時密碼並點「本機解密並套用設定」。'
            });
            setTimeout(() => importPassInputRef.current?.focus(), 120);
          }}
          onClose={() => setQrScannerOpen(false)}
        />
      )}
    </div>
  );
}
