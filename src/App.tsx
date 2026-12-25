import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Camera,
  Settings,
  Wallet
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
import { getTodayISO } from './utils/format';
import { CalendarTab } from './components/CalendarTab';
import { BatchRemitTab } from './components/BatchRemitTab';
import { StatsTab } from './components/StatsTab';
import { SettingsTab } from './components/SettingsTab';
import { CheckFormModal } from './components/CheckFormModal';
import { PhotoViewerModal } from './components/PhotoViewerModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('calendar');
  const [checks, setChecks] = useState<CheckRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayISO());
  const [loading, setLoading] = useState<boolean>(true);

  // 新增／編輯表單狀態
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingCheck, setEditingCheck] = useState<CheckRecord | null>(null);
  const [formDefaultDate, setFormDefaultDate] = useState<string>(getTodayISO());

  // 照片大圖預覽狀態
  const [viewerPhoto, setViewerPhoto] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    loadAllChecks()
      .then((list) => setChecks(list))
      .finally(() => setLoading(false));
  }, []);

  // 計算待匯款應付張數（低調顯示於甲存分頁，不用干擾性紅點警告）
  const pendingPayableCount = useMemo(
    () => checks.filter((c) => !c.archivedYear && c.type === 'payable' && !c.isRemitted).length,
    [checks]
  );

  function handleUpdateSettings(next: AppSettings) {
    setSettings(next);
    saveSettings(next);
  }

  async function handleSaveCheck(record: CheckRecord) {
    await saveCheck(record);
    setChecks((prev) => {
      const exists = prev.some((c) => c.id === record.id);
      const next = exists ? prev.map((c) => (c.id === record.id ? record : c)) : [...prev, record];
      return next.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    });
    setSelectedDate(record.dueDate);
    setFormOpen(false);
    setEditingCheck(null);
  }

  async function handleToggleRemitted(check: CheckRecord) {
    const nextRemitted = !check.isRemitted;
    const updated: CheckRecord = {
      ...check,
      isRemitted: nextRemitted,
      remittedDate: nextRemitted ? getTodayISO() : undefined,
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
    await deleteCheck(check.id);
    setChecks((prev) => prev.filter((c) => c.id !== check.id));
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
      if (!c.archivedYear && c.isRemitted && checkYear <= targetYear) {
        const updated: CheckRecord = {
          ...c,
          archivedYear: checkYear,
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
              <p className="text-[11px] text-blue-200/90">個人支票日曆與甲存管理</p>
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
      </header>

      {/* 主要內容區 */}
      <main className="mx-auto max-w-5xl px-3.5 pt-4 sm:px-4">
        {loading ? (
          <div className="py-20 text-center text-sm text-slate-400">正在載入支票資料...</div>
        ) : (
          <>
            {activeTab === 'calendar' && (
              <CalendarTab
                checks={checks}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                onAddCheckForDate={(dateISO) => openNewCheckModal(dateISO)}
                onToggleRemitted={handleToggleRemitted}
                onEditCheck={openEditCheckModal}
                onDeleteCheck={handleDeleteCheck}
                onViewPhoto={(url, title) => setViewerPhoto({ url, title })}
              />
            )}

            {activeTab === 'remit' && (
              <BatchRemitTab
                checks={checks}
                onBatchRemit={handleBatchRemit}
                onToggleRemitted={handleToggleRemitted}
                onEditCheck={openEditCheckModal}
                onDeleteCheck={handleDeleteCheck}
                onViewPhoto={(url, title) => setViewerPhoto({ url, title })}
              />
            )}

            {activeTab === 'stats' && (
              <StatsTab
                checks={checks}
                onToggleRemitted={handleToggleRemitted}
                onEditCheck={openEditCheckModal}
                onDeleteCheck={handleDeleteCheck}
                onViewPhoto={(url, title) => setViewerPhoto({ url, title })}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsTab
                checks={checks}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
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

      {/* 拍照匯入／編輯彈窗 */}
      {formOpen && (
        <CheckFormModal
          initialRecord={editingCheck}
          defaultDate={formDefaultDate}
          existingChecks={checks}
          settings={settings}
          onSave={handleSaveCheck}
          onClose={() => {
            setFormOpen(false);
            setEditingCheck(null);
          }}
        />
      )}

      {/* 支票照片全螢幕放大檢視 */}
      {viewerPhoto && (
        <PhotoViewerModal
          photoUrl={viewerPhoto.url}
          title={viewerPhoto.title}
          onClose={() => setViewerPhoto(null)}
        />
      )}
    </div>
  );
}
