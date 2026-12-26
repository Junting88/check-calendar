import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Camera,
  CloudDownload,
  CloudUpload,
  Loader2,
  RefreshCw,
  Settings,
  Sparkles,
  Wallet,
  WifiOff
} from 'lucide-react';
import type { ActiveTab, AppSettings, CheckRecord } from './types';
import {
  clearAllChecks,
  deleteCheck,
  loadAllChecks,
  loadSettings,
  saveCheck,
  saveChecksBulk,
  saveSettings
} from './services/storage';
import { formatCurrency, getTodayISO } from './utils/format';
import { isDeviceOnline } from './services/syncEngine';
import { normalizeTransferPayload } from './utils/cryptoTransfer';
import {
  fetchDrivePhotoDataUrl,
  fetchRemoteSpreadsheetModifiedTime,
  isGoogleSignedIn,
  signInGoogle,
  smartSyncWithGoogleCloud
} from './services/googleCloud';
import { isVersionDifferent } from './utils/checkValidation';
import { APP_VERSION } from './version';
import { CalendarTab } from './components/CalendarTab';
import { BatchRemitTab } from './components/BatchRemitTab';
import { StatsTab } from './components/StatsTab';
import { SettingsTab } from './components/SettingsTab';
import { CheckFormModal } from './components/CheckFormModal';
import { BatchImportModal } from './components/BatchImportModal';
import { PhotoViewerModal } from './components/PhotoViewerModal';

export { APP_VERSION };

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('calendar');
  const [checks, setChecks] = useState<CheckRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayISO());
  const [loading, setLoading] = useState<boolean>(true);
  const [isOnline, setIsOnline] = useState<boolean>(() => isDeviceOnline());
  const [incomingTransferPayload, setIncomingTransferPayload] = useState<string>('');

  // 自動偵測「線上 App 新版本」與「Google 雲端較新資料」頂部主動警示狀態
  const [remoteAppVersion, setRemoteAppVersion] = useState<string | null>(null);
  const [remoteDataNewer, setRemoteDataNewer] = useState<boolean>(false);
  const [quickSyncing, setQuickSyncing] = useState<boolean>(false);
  const [quickSyncError, setQuickSyncError] = useState<string>('');

  // 偵測新手機掃描加密換機 QR Code 開啟的 #transfer=...，自動跳轉設定頁填入並立刻清乾淨網址列
  useEffect(() => {
    const hash = window.location.hash;
    if (hash && hash.includes('transfer=')) {
      const normalized = normalizeTransferPayload(hash);
      if (normalized) {
        setIncomingTransferPayload(normalized);
        setActiveTab('settings');
        // 立刻從網址列移除 hash，避免留在瀏覽紀錄裡
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, []);

  // 新增／編輯表單狀態（支援單張模式與批次多張模式自由切換）
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [batchImportOpen, setBatchImportOpen] = useState<boolean>(false);
  const [editingCheck, setEditingCheck] = useState<CheckRecord | null>(null);
  const [formDefaultDate, setFormDefaultDate] = useState<string>(getTodayISO());

  // 照片大圖預覽狀態（支援本機原圖 ＋ App 內直接載入 Google 雲端原圖，徹底修復 iPhone 跳首頁問題！）
  const [viewerState, setViewerState] = useState<{
    check: CheckRecord;
    photoUrl?: string;
    title: string;
    loading: boolean;
    errorMsg?: string;
  } | null>(null);

  async function handleViewPhoto(check: CheckRecord, allowPromptSignIn = false) {
    const title = `${check.bankName}｜票號 ${check.checkNumber || '無'}｜${formatCurrency(check.amount)}`;

    // 1. 本機已有照片直接秒開
    if (check.photoDataUrl) {
      setViewerState({ check, photoUrl: check.photoDataUrl, title, loading: false });
      return;
    }

    // 2. 沒有本機快取但有雲端 Drive ID
    if (check.driveFileId) {
      // 若尚未登入 Google 且非從檢視窗內按鈕直接觸發，先顯示清楚的按鈕讓 iPhone 同步手勢授權（避免被 iOS 攔截卡死）
      if (!isGoogleSignedIn() && !allowPromptSignIn) {
        setViewerState({
          check,
          title,
          loading: false,
          errorMsg: '此支票原圖存於你的 Google 雲端硬碟，請點下方按鈕授權登入後立即於 App 內載入（載入後會自動快取於本機，下次免再登入）。'
        });
        return;
      }

      setViewerState({ check, title, loading: true });
      try {
        const dataUrl = await fetchDrivePhotoDataUrl(check.driveFileId, settings.googleClientId);
        // 自動快取至本機 IndexedDB，下次秒開且離線也能看！
        const cached: CheckRecord = { ...check, photoDataUrl: dataUrl };
        await saveCheck(cached);
        setChecks((prev) => prev.map((c) => (c.id === cached.id ? cached : c)));
        setViewerState({ check: cached, photoUrl: dataUrl, title, loading: false });
      } catch (err) {
        setViewerState({
          check,
          title,
          loading: false,
          errorMsg: err instanceof Error ? err.message : '載入雲端原圖失敗'
        });
      }
      return;
    }

    // 3. 若只有 driveFileUrl
    if (check.driveFileUrl) {
      setViewerState({
        check,
        title,
        loading: false,
        errorMsg: '此筆照片僅有外部連結，請點下方按鈕於瀏覽器開啟。'
      });
    }
  }

  useEffect(() => {
    loadAllChecks()
      .then((list) => setChecks(list))
      .finally(() => setLoading(false));
  }, []);

  // 即時監聽網路訊號有／無切換（防呆狀態感知）
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // 自動背景輕量檢查：① 線上是否有新版 App（version.json）② 雲端試算表是否有另一台手機剛同步的新資料
  useEffect(() => {
    let cancelled = false;

    async function checkRemoteStatus() {
      if (!isDeviceOnline()) return;

      // 1. 檢查線上 version.json 是否與目前 APP_VERSION 不同
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && typeof data.version === 'string') {
            if (isVersionDifferent(APP_VERSION, data.version)) {
              setRemoteAppVersion(data.version);
            } else {
              setRemoteAppVersion(null);
            }
          }
        }
      } catch {
        // 本機開發或離線時略過
      }

      // 2. 若已連線 Google 且有試算表 ID，檢查雲端最後修改時間是否比本機上次同步更晚
      if (settings.googleSpreadsheetId && isGoogleSignedIn()) {
        try {
          const remoteMod = await fetchRemoteSpreadsheetModifiedTime(settings.googleSpreadsheetId);
          if (!cancelled && remoteMod) {
            const remoteTs = Date.parse(remoteMod);
            const localTs = settings.lastCloudModifiedTime
              ? Date.parse(settings.lastCloudModifiedTime)
              : 0;
            // 容許 3 秒時鐘誤差，超過即標記雲端版本較新
            setRemoteDataNewer(remoteTs > localTs + 3000);
          }
        } catch {
          // 靜默失敗不干擾使用者
        }
      }
    }

    checkRemoteStatus();
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkRemoteStatus();
    };
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(checkRemoteStatus, 5 * 60 * 1000); // 每 5 分鐘自動檢查一次

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(interval);
    };
  }, [isOnline, settings.googleSpreadsheetId, settings.lastCloudModifiedTime]);

  async function handleQuickForceUpdate() {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // 略過
    }
    const baseUrl = window.location.origin + window.location.pathname.replace(/[^/]*$/, '');
    window.location.replace(`${baseUrl}?updated=${Date.now()}`);
  }

  async function handleTopBarQuickSync() {
    if (!isOnline || quickSyncing) return;
    if (!settings.googleClientId.trim()) {
      setActiveTab('settings');
      return;
    }
    setQuickSyncing(true);
    setQuickSyncError('');
    try {
      if (!isGoogleSignedIn()) {
        await signInGoogle(settings.googleClientId.trim());
      }
      const result = await smartSyncWithGoogleCloud(checks, settings, {
        onPhotoCheckpointed: handleCheckpointCheck
      });
      await handleReplaceAllChecks(result.mergedChecks);
      handleUpdateSettings({
        ...settings,
        googleSpreadsheetId: result.spreadsheetId,
        googleDriveRootFolderId: result.driveRootFolderId,
        googleQrCardFileId: result.qrCardFileId,
        googleQrCardUrl: result.qrCardUrl,
        lastCloudModifiedTime: result.cloudModifiedTime,
        lastSyncedAt: new Date().toLocaleString('zh-TW')
      });
      setRemoteDataNewer(false);
    } catch (err) {
      setQuickSyncError(err instanceof Error ? err.message : '快速同步失敗');
    } finally {
      setQuickSyncing(false);
    }
  }

  // 排除軟刪除紀錄供畫面呈現（軟刪除紀錄保留至下次連線同步清除雲端）
  const visibleChecks = useMemo(
    () => checks.filter((c) => !c.deletedAt),
    [checks]
  );

  // 計算尚未同步到雲端的變更筆數（含未上傳照片、新建／修改、軟刪除）
  const pendingSyncCount = useMemo(
    () =>
      checks.filter(
        (c) =>
          c.syncStatus === 'pending' ||
          Boolean(c.deletedAt) ||
          Boolean(c.photoDataUrl && !c.driveFileId)
      ).length,
    [checks]
  );

  // 計算待匯款應付張數（低調顯示於甲存分頁，不做干擾紅點）
  const pendingPayableCount = useMemo(
    () =>
      visibleChecks.filter((c) => !c.archivedYear && c.type === 'payable' && !c.isRemitted).length,
    [visibleChecks]
  );

  function handleUpdateSettings(next: AppSettings) {
    setSettings(next);
    saveSettings(next);
  }

  async function handleSaveCheck(record: CheckRecord) {
    const stamped: CheckRecord = { ...record, syncStatus: 'pending' };
    await saveCheck(stamped);
    setChecks((prev) => {
      const exists = prev.some((c) => c.id === stamped.id);
      const next = exists
        ? prev.map((c) => (c.id === stamped.id ? stamped : c))
        : [...prev, stamped];
      return next.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    });
    setSelectedDate(stamped.dueDate);
    setFormOpen(false);
    setEditingCheck(null);
  }

  async function handleSaveChecksBulk(records: CheckRecord[]) {
    if (records.length === 0) return;
    const stamped = records.map((r) => ({ ...r, syncStatus: 'pending' as const }));
    await saveChecksBulk(stamped);
    setChecks((prev) =>
      [...prev, ...stamped].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    );
    setSelectedDate(stamped[0].dueDate);
    setBatchImportOpen(false);
  }

  async function handleCheckpointCheck(updated: CheckRecord) {
    await saveCheck(updated);
    setChecks((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  }

  async function handleToggleRemitted(check: CheckRecord) {
    const nextRemitted = !check.isRemitted;
    const updated: CheckRecord = {
      ...check,
      isRemitted: nextRemitted,
      remittedDate: nextRemitted ? getTodayISO() : undefined,
      syncStatus: 'pending',
      updatedAt: new Date().toISOString()
    };
    await saveCheck(updated);
    setChecks((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  }

  async function handleBatchRemit(ids: string[], remittedDate: string, batchNote: string) {
    const idSet = new Set(ids);
    const now = new Date().toISOString();
    const updatedList: CheckRecord[] = [];

    const nextChecks = checks.map((c) => {
      if (!idSet.has(c.id)) return c;
      const updated: CheckRecord = {
        ...c,
        isRemitted: true,
        remittedDate,
        remitBatchNote: batchNote || c.remitBatchNote,
        syncStatus: 'pending',
        updatedAt: now
      };
      updatedList.push(updated);
      return updated;
    });

    await saveChecksBulk(updatedList);
    setChecks(nextChecks);
  }

  async function handleDeleteCheck(check: CheckRecord) {
    const ok = window.confirm(
      `確定要刪除這張支票嗎？\n${check.bankName}｜票號 ${check.checkNumber || '無'}｜$${check.amount.toLocaleString('zh-TW')}`
    );
    if (!ok) return;

    // 若已連結雲端且此筆曾同步過，改為「軟刪除」以防離線刪掉後同步又被拉回
    if (settings.googleSpreadsheetId && check.syncStatus === 'synced') {
      const now = new Date().toISOString();
      const tombstone: CheckRecord = {
        ...check,
        deletedAt: now,
        updatedAt: now,
        syncStatus: 'pending'
      };
      await saveCheck(tombstone);
      setChecks((prev) => prev.map((c) => (c.id === check.id ? tombstone : c)));
    } else {
      await deleteCheck(check.id);
      setChecks((prev) => prev.filter((c) => c.id !== check.id));
    }
  }

  async function handleReplaceAllChecks(next: CheckRecord[]) {
    await clearAllChecks();
    await saveChecksBulk(next);
    setChecks(next.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate)));
  }

  async function handleArchiveYear(targetYear: number): Promise<number> {
    const now = new Date().toISOString();
    const toUpdate: CheckRecord[] = [];
    const next = checks.map((c) => {
      const checkYear = Number(c.dueDate.slice(0, 4));
      if (!c.deletedAt && !c.archivedYear && c.isRemitted && checkYear <= targetYear) {
        const updated: CheckRecord = {
          ...c,
          archivedYear: checkYear,
          syncStatus: 'pending',
          updatedAt: now
        };
        toUpdate.push(updated);
        return updated;
      }
      return c;
    });
    if (toUpdate.length > 0) {
      await saveChecksBulk(toUpdate);
      setChecks(next);
    }
    return toUpdate.length;
  }

  async function handleUnarchiveYear(year: number): Promise<void> {
    const now = new Date().toISOString();
    const toUpdate: CheckRecord[] = [];
    const next = checks.map((c) => {
      if (c.archivedYear === year) {
        const updated: CheckRecord = {
          ...c,
          archivedYear: undefined,
          syncStatus: 'pending',
          updatedAt: now
        };
        toUpdate.push(updated);
        return updated;
      }
      return c;
    });
    if (toUpdate.length > 0) {
      await saveChecksBulk(toUpdate);
      setChecks(next);
    }
  }

  async function handleClearAll(): Promise<void> {
    await clearAllChecks();
    setChecks([]);
  }

  function openNewCheckModal(dateISO?: string) {
    setEditingCheck(null);
    setFormDefaultDate(dateISO ?? selectedDate);
    setFormOpen(true);
  }

  function openEditCheckModal(check: CheckRecord) {
    setEditingCheck(check);
    setFormDefaultDate(check.dueDate);
    setFormOpen(true);
  }

  return (
    <div className="min-h-screen bg-[#f6f7f9] pb-24 sm:pb-8">
      {/* 頂部導覽列 */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-[#1e3a5f] text-white shadow-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <img src="./icon.svg" alt="票曆" className="h-8 w-8 rounded-lg shadow-xs" />
            <div>
              <h1 className="text-base font-bold leading-tight tracking-tight">
                票曆 <span className="font-normal text-blue-200 text-xs">CheckCalendar</span>
              </h1>
              <p className="text-[11px] text-blue-200/90">個人支票日曆與甲存管理 · {APP_VERSION}</p>
            </div>
          </div>

          {/* 桌面版頂部分頁選單 */}
          <nav className="hidden items-center gap-1 sm:flex">
            {[
              { id: 'calendar', label: '日曆總覽', icon: Calendar },
              { id: 'remit', label: `甲存匯款 (${pendingPayableCount})`, icon: Wallet },
              { id: 'stats', label: '區間統計', icon: BarChart3 },
              { id: 'settings', label: '雲端與設定', icon: Settings }
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id as ActiveTab)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-white text-[#1e3a5f] shadow-xs'
                      : 'text-blue-100 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* 拍照匯入按鈕 */}
          <button
            type="button"
            onClick={() => openNewCheckModal()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-400"
          >
            <Camera className="h-4 w-4" />
            <span>拍照匯入</span>
          </button>
        </div>

        {/* 主動警示列 1：雲端 App 版本與本機不同（免進後台自動提醒，一鍵更新！） */}
        {isOnline && remoteAppVersion && (
          <div className="border-t border-white/15 bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-2">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 text-xs font-semibold text-white">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                雲端已有新版票曆（線上 {remoteAppVersion}，本機 {APP_VERSION}）
              </span>
              <button
                type="button"
                onClick={handleQuickForceUpdate}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-3 py-1 text-xs font-bold text-indigo-700 shadow-xs hover:bg-indigo-50"
              >
                <RefreshCw className="h-3 w-3" />
                立即更新
              </button>
            </div>
          </div>
        )}

        {/* 主動警示列 2：離線 ／ 雲端資料較新 ／ 本機待同步（不用進設定頁，頂部直接一鍵同步！） */}
        {!isOnline ? (
          <div className="border-t border-white/10 bg-amber-600/95 px-4 py-1.5 text-center text-xs font-medium text-white">
            <span className="inline-flex items-center gap-1.5">
              <WifiOff className="h-3.5 w-3.5" />
              離線模式（無網路訊號）：照常可拍照、記帳、查日曆
              {pendingSyncCount > 0 ? `｜待恢復訊號後同步 ${pendingSyncCount} 筆` : ''}
            </span>
          </div>
        ) : (remoteDataNewer || pendingSyncCount > 0) && settings.googleClientId ? (
          <div
            className={`border-t border-white/15 px-4 py-1.5 ${
              remoteDataNewer ? 'bg-sky-600' : 'bg-amber-600'
            }`}
          >
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 text-xs font-medium text-white">
              <span className="inline-flex items-center gap-1.5">
                {remoteDataNewer ? (
                  <>
                    <CloudDownload className="h-3.5 w-3.5 shrink-0" />
                    雲端已有另一台手機更新的新資料
                    {pendingSyncCount > 0 ? `（且本機有 ${pendingSyncCount} 筆待同步）` : '，與本機不同步'}
                  </>
                ) : (
                  <>
                    <CloudUpload className="h-3.5 w-3.5 shrink-0" />
                    本機有 {pendingSyncCount} 筆變更尚未同步至 Google 雲端
                  </>
                )}
              </span>
              <button
                type="button"
                disabled={quickSyncing}
                onClick={handleTopBarQuickSync}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/20 px-3 py-1 font-bold text-white hover:bg-white/30 disabled:opacity-50"
              >
                {quickSyncing ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    同步中...
                  </>
                ) : (
                  '立即同步'
                )}
              </button>
            </div>
            {quickSyncError && (
              <div className="mx-auto mt-1 max-w-5xl text-[11px] text-amber-100">
                {quickSyncError}
              </div>
            )}
          </div>
        ) : null}
      </header>

      {/* 主要內容區 */}
      <main className="mx-auto max-w-5xl px-3.5 pt-4 sm:px-4">
        {loading ? (
          <div className="py-20 text-center text-sm text-slate-400">正在載入支票資料...</div>
        ) : (
          <>
            {activeTab === 'calendar' && (
              <CalendarTab
                checks={visibleChecks}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                onAddCheckForDate={(dateISO) => openNewCheckModal(dateISO)}
                onToggleRemitted={handleToggleRemitted}
                onEditCheck={openEditCheckModal}
                onDeleteCheck={handleDeleteCheck}
                onViewPhoto={handleViewPhoto}
              />
            )}

            {activeTab === 'remit' && (
              <BatchRemitTab
                checks={visibleChecks}
                onBatchRemit={handleBatchRemit}
                onToggleRemitted={handleToggleRemitted}
                onEditCheck={openEditCheckModal}
                onDeleteCheck={handleDeleteCheck}
                onViewPhoto={handleViewPhoto}
              />
            )}

            {activeTab === 'stats' && (
              <StatsTab
                checks={visibleChecks}
                onToggleRemitted={handleToggleRemitted}
                onEditCheck={openEditCheckModal}
                onDeleteCheck={handleDeleteCheck}
                onViewPhoto={handleViewPhoto}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsTab
                checks={checks}
                settings={settings}
                isOnline={isOnline}
                pendingSyncCount={pendingSyncCount}
                incomingTransferPayload={incomingTransferPayload}
                onClearIncomingTransfer={() => setIncomingTransferPayload('')}
                onUpdateSettings={handleUpdateSettings}
                onCheckpointCheck={handleCheckpointCheck}
                onReplaceAllChecks={handleReplaceAllChecks}
                onArchiveYear={handleArchiveYear}
                onUnarchiveYear={handleUnarchiveYear}
                onClearAll={handleClearAll}
              />
            )}
          </>
        )}
      </main>

      {/* 手機版底部固定導覽列 */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe sm:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 items-center px-2 pt-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
              activeTab === 'calendar' ? 'text-[#1e3a5f] font-bold' : 'text-slate-400'
            }`}
          >
            <Calendar className="h-5 w-5" />
            <span>日曆</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('remit')}
            className={`relative flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
              activeTab === 'remit' ? 'text-[#1e3a5f] font-bold' : 'text-slate-400'
            }`}
          >
            <Wallet className="h-5 w-5" />
            <span>甲存匯款</span>
          </button>

          {/* 中央大顆拍照按鈕 */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => openNewCheckModal()}
              className="-mt-6 flex h-13 w-13 items-center justify-center rounded-2xl bg-[#1e3a5f] text-white shadow-lg ring-4 ring-white active:scale-95"
              aria-label="拍照匯入支票"
            >
              <Camera className="h-6 w-6" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('stats')}
            className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
              activeTab === 'stats' ? 'text-[#1e3a5f] font-bold' : 'text-slate-400'
            }`}
          >
            <BarChart3 className="h-5 w-5" />
            <span>區間統計</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
              activeTab === 'settings' ? 'text-[#1e3a5f] font-bold' : 'text-slate-400'
            }`}
          >
            <Settings className="h-5 w-5" />
            <span>雲端設定</span>
          </button>
        </div>
      </nav>

      {/* 拍照匯入／編輯彈窗（單張模式） */}
      {formOpen && (
        <CheckFormModal
          initialRecord={editingCheck}
          defaultDate={formDefaultDate}
          isOnline={isOnline}
          existingChecks={visibleChecks}
          settings={settings}
          onSave={handleSaveCheck}
          onSwitchToBatch={() => {
            setFormOpen(false);
            setEditingCheck(null);
            setBatchImportOpen(true);
          }}
          onClose={() => {
            setFormOpen(false);
            setEditingCheck(null);
          }}
        />
      )}

      {/* 批次多張拍照／多聯存根匯入彈窗 */}
      {batchImportOpen && (
        <BatchImportModal
          isOnline={isOnline}
          existingChecks={visibleChecks}
          settings={settings}
          onSaveBulk={handleSaveChecksBulk}
          onSwitchToSingle={() => {
            setBatchImportOpen(false);
            openNewCheckModal();
          }}
          onClose={() => setBatchImportOpen(false)}
        />
      )}

      {/* 支票照片全螢幕放大檢視（支援雲端原圖直接於 App 內載入＋自動快取，不跳出 iPhone App！） */}
      {viewerState && (
        <PhotoViewerModal
          photoUrl={viewerState.photoUrl}
          title={viewerState.title}
          loading={viewerState.loading}
          errorMsg={viewerState.errorMsg}
          externalUrl={viewerState.check.driveFileUrl}
          onRetry={() => handleViewPhoto(viewerState.check, true)}
          onClose={() => setViewerState(null)}
        />
      )}
    </div>
  );
}
