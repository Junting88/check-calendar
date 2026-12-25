import { useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload
} from 'lucide-react';
import type { AppSettings, CheckRecord } from '../types';
import {
  isGoogleSignedIn,
  pullChecksFromGoogleCloud,
  signInGoogle,
  syncChecksToGoogleCloud
} from '../services/googleCloud';
import { exportChecksToCsv } from '../services/exportCsv';
import { formatBytes } from '../utils/format';

interface SettingsTabProps {
  checks: CheckRecord[];
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onReplaceAllChecks: (next: CheckRecord[]) => Promise<void>;
  onArchiveYear: (year: number) => Promise<number>;
  onUnarchiveYear: (year: number) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export function SettingsTab({
  checks,
  settings,
  onUpdateSettings,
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
  const [signedIn, setSignedIn] = useState<boolean>(isGoogleSignedIn());
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // 計算本機照片佔用空間與歸檔年度統計
  const storageStats = useMemo(() => {
    let photoCount = 0;
    let photoBytes = 0;
    const archivedYearsMap = new Map<number, number>();
    let activeCount = 0;

    for (const c of checks) {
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

    const eligibleForArchive = checks.filter(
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
  }, [checks, archiveTargetYear]);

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
    setStatusMessage({ type: 'ok', text: '設定已儲存於此裝置本機。' });
  }

  async function handleConnectGoogle() {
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
        text: `已成功連結 Google 帳號${email ? `（${email}）` : ''}！`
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

  async function handlePushToGoogleCloud() {
    setCloudBusy(true);
    setStatusMessage(null);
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
      const result = await syncChecksToGoogleCloud(checks, latestSettings);
      await onReplaceAllChecks(result.updatedChecks);
      setSpreadsheetId(result.spreadsheetId);
      setDriveFolderId(result.driveRootFolderId);
      onUpdateSettings({
        ...latestSettings,
        googleSpreadsheetId: result.spreadsheetId,
        googleDriveRootFolderId: result.driveRootFolderId,
        lastSyncedAt: new Date().toLocaleString('zh-TW')
      });
      setStatusMessage({
        type: 'ok',
        text: `已將 ${result.updatedChecks.length} 筆支票與新照片同步至你的 Google 試算表與雲端硬碟！`
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '上傳同步失敗'
      });
    } finally {
      setCloudBusy(false);
    }
  }

  async function handlePullFromGoogleCloud() {
    if (!spreadsheetId.trim()) {
      setStatusMessage({ type: 'err', text: '請先填入 Google 試算表 ID（或先執行一次上傳同步自動建立）' });
      return;
    }
    setCloudBusy(true);
    setStatusMessage(null);
    try {
      if (!isGoogleSignedIn()) {
        await signInGoogle(googleClientId.trim());
        setSignedIn(true);
      }
      const remoteChecks = await pullChecksFromGoogleCloud(spreadsheetId.trim());
      // 保留本機已快取的照片縮圖
      const localPhotoMap = new Map(checks.map((c) => [c.id, c.photoDataUrl]));
      const merged = remoteChecks.map((r) => ({
        ...r,
        photoDataUrl: r.photoDataUrl ?? localPhotoMap.get(r.id)
      }));
      await onReplaceAllChecks(merged);
      onUpdateSettings({
        ...settings,
        googleSpreadsheetId: spreadsheetId.trim(),
        lastSyncedAt: new Date().toLocaleString('zh-TW')
      });
      setStatusMessage({
        type: 'ok',
        text: `已從 Google 試算表拉回 ${merged.length} 筆支票資料！`
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '拉回雲端資料失敗'
      });
    } finally {
      setCloudBusy(false);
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
        text: `已將 ${count} 筆 ${archiveTargetYear} 年（含）以前已結清支票移入歷史歸檔！主日曆更清爽流暢。`
      });
    }
  }

  function handleExportJsonBackup() {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      checks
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
      await onReplaceAllChecks(list);
      setStatusMessage({ type: 'ok', text: `已成功還原 ${list.length} 筆支票紀錄！` });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '匯入備份檔失敗'
      });
    }
  }

  return (
    <div className="space-y-4 pb-10">
      {statusMessage && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-medium ${
            statusMessage.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      {/* 1. Gemini AI 支票拍照辨識設定 */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <KeyRound className="h-4 w-4 text-[#1e3a5f]" />
          AI 支票拍照辨識設定（Gemini Vision）
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          填入你的 Google AI Studio 免費／個人 API Key 後，拍照即可自動辨識台灣支票的金額、國字大寫防呆、支票號碼、銀行與民國到期日。Key 僅存於你自己的裝置本機，不會上傳至任何第三方伺服器。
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

        {/* 照片壓縮最佳化設定 */}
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
          儲存 AI 與壓縮設定
        </button>
      </section>

      {/* 2. Google 試算表＋Google 雲端硬碟同步 */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Cloud className="h-4 w-4 text-blue-600" />
            Google 試算表 ＋ 雲端硬碟同步
          </div>
          {signedIn && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              已連線
            </span>
          )}
        </div>

        <p className="text-xs leading-relaxed text-slate-500">
          支票明細同步至你自己的 <strong>Google 試算表</strong>（自動分「現役支票」與各年度「歷史歸檔」分頁），照片自動依{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">
            票曆_支票管理系統/YYYY/YYYY-MM/
          </code>{' '}
          存入你的 <strong>Google 雲端硬碟</strong>，換手機登入即秒回全部資料。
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
                Google 試算表 ID（首次同步自動建立）
              </label>
              <input
                type="text"
                value={spreadsheetId}
                onChange={(e) => setSpreadsheetId(e.target.value)}
                placeholder="留空則自動建立新試算表"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Google Drive 根資料夾 ID（自動建立）
              </label>
              <input
                type="text"
                value={driveFolderId}
                onChange={(e) => setDriveFolderId(e.target.value)}
                placeholder="留空則自動建立資料夾"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={cloudBusy || !googleClientId.trim()}
            onClick={handleConnectGoogle}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-40"
          >
            {cloudBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            連結 Google 帳號
          </button>

          <button
            type="button"
            disabled={cloudBusy || !googleClientId.trim()}
            onClick={handlePushToGoogleCloud}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
          >
            <CloudUpload className="h-3.5 w-3.5" />
            上傳同步至雲端
          </button>

          <button
            type="button"
            disabled={cloudBusy || !googleClientId.trim() || !spreadsheetId.trim()}
            onClick={handlePullFromGoogleCloud}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <CloudDownload className="h-3.5 w-3.5" />
            從雲端拉回（換機）
          </button>
        </div>

        {(settings.lastSyncedAt || spreadsheetId || driveFolderId) && (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
            {settings.lastSyncedAt && <span>上次同步：{settings.lastSyncedAt}</span>}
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
                開啟照片資料夾 <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}
      </section>

      {/* 3. 年度歷史歸檔（長期使用不卡頓、不雜亂） */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Archive className="h-4 w-4 text-purple-600" />
          年度歷史歸檔（長久使用保持流暢）
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          將指定年度（含）以前<strong>已經完成匯款</strong>的歷史支票封存到歷史分頁，不佔用平常滑日曆的空間（未到期與未匯款的支票絕不會被歸檔）。同步 Google 試算表時也會自動建立獨立的年度歷史工作表。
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

      {/* 4. 手機安裝成 App 指南（Android + iPhone） */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Smartphone className="h-4 w-4 text-emerald-600" />
          Android ／ iPhone 安裝成手機桌面 App
        </div>
        <div className="grid grid-cols-1 gap-2.5 text-xs text-slate-600 sm:grid-cols-2">
          <div className="rounded-2xl bg-slate-50 p-3">
            <div className="font-bold text-slate-800">iPhone（Safari）</div>
            <p className="mt-1 leading-relaxed">
              用 Safari 打開 GitHub Pages 網址 → 點底部「分享（方框向上箭頭）」→ 選<strong>「加入主畫面」</strong>→ 桌面即出現「票曆」全螢幕 App，永久免費不過期。
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <div className="font-bold text-slate-800">Android（Chrome / 原生 APK）</div>
            <p className="mt-1 leading-relaxed">
              用 Chrome 打開網址 → 點右上角選單 → 選<strong>「安裝應用程式 / 加到主畫面」</strong>；亦可直接透過內建的 Capacitor 設定打包獨立 <code className="rounded bg-white px-1">.apk</code>。
            </p>
          </div>
        </div>
      </section>

      {/* 5. 本機資料管理與備份 */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Database className="h-4 w-4 text-slate-600" />
          本機資料庫與備份
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          <span>現役支票：{storageStats.activeCount} 筆</span>
          <span>總筆數：{checks.length} 筆</span>
          <span>本機已存照片：{storageStats.photoCount} 張（約 {formatBytes(storageStats.photoBytes)}）</span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportChecksToCsv(checks, '票曆全部支票')}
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
            <Download className="h-3.5 w-3.5" />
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
              if (window.confirm('確定要清除目前本機中的所有支票資料（包含範例資料）嗎？')) {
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
    </div>
  );
}
