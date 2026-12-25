import { useMemo, useState } from 'react';
import { CheckCheck, CheckSquare, Landmark, Square, Wallet } from 'lucide-react';
import type { CheckRecord } from '../types';
import { formatCurrency, getTodayISO } from '../utils/format';
import { CheckCard } from './CheckCard';

interface BatchRemitTabProps {
  checks: CheckRecord[];
  onBatchRemit: (ids: string[], remittedDate: string, batchNote: string) => void;
  onToggleRemitted: (check: CheckRecord) => void;
  onEditCheck: (check: CheckRecord) => void;
  onDeleteCheck: (check: CheckRecord) => void;
  onViewPhoto: (url: string, title: string) => void;
}

export function BatchRemitTab({
  checks,
  onBatchRemit,
  onToggleRemitted,
  onEditCheck,
  onDeleteCheck,
  onViewPhoto
}: BatchRemitTabProps) {
  const todayISO = getTodayISO();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bankFilter, setBankFilter] = useState<string>('ALL');
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [remitDate, setRemitDate] = useState<string>(todayISO);
  const [batchNote, setBatchNote] = useState<string>('');

  // 所有「未歸檔、應付、未匯款」支票
  const unremittedPayables = useMemo(
    () =>
      checks
        .filter((c) => !c.archivedYear && c.type === 'payable' && !c.isRemitted)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [checks]
  );

  // 可篩選的銀行清單（方便有多個甲存帳戶時，逐一銀行核對補匯）
  const banks = useMemo(() => {
    const set = new Set<string>();
    unremittedPayables.forEach((c) => {
      if (c.bankName) set.add(c.bankName);
    });
    return Array.from(set).sort();
  }, [unremittedPayables]);

  const filtered = useMemo(
    () =>
      bankFilter === 'ALL'
        ? unremittedPayables
        : unremittedPayables.filter((c) => c.bankName === bankFilter),
    [unremittedPayables, bankFilter]
  );

  const pastDueList = useMemo(
    () => filtered.filter((c) => c.dueDate < todayISO),
    [filtered, todayISO]
  );
  const upcomingList = useMemo(
    () => filtered.filter((c) => c.dueDate >= todayISO),
    [filtered, todayISO]
  );

  const pastDueTotal = useMemo(
    () => pastDueList.reduce((acc, c) => acc + c.amount, 0),
    [pastDueList]
  );
  const upcomingTotal = useMemo(
    () => upcomingList.reduce((acc, c) => acc + c.amount, 0),
    [upcomingList]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedChecks = useMemo(
    () => unremittedPayables.filter((c) => selectedSet.has(c.id)),
    [unremittedPayables, selectedSet]
  );
  const selectedTotal = useMemo(
    () => selectedChecks.reduce((acc, c) => acc + c.amount, 0),
    [selectedChecks]
  );

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function selectAllPastDue() {
    const ids = pastDueList.map((c) => c.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedSet.has(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  }

  function handleConfirmBatch() {
    if (selectedChecks.length === 0) return;
    onBatchRemit(
      selectedChecks.map((c) => c.id),
      remitDate || todayISO,
      batchNote.trim()
    );
    setSelectedIds([]);
    setBatchNote('');
    setShowConfirmModal(false);
  }

  return (
    <div className="space-y-4 pb-24">
      {/* 說明條 */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-amber-50 p-2.5 text-amber-700">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h2 className="text-base font-bold text-slate-900">甲存批次補匯試算</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              已到期但對方尚未領款的應付支票會安靜列在下方，<strong>不會跳出干擾通知</strong>。
              當累積金額差不多、準備一併匯款入甲存時，勾選要補匯的支票即可即時加總並一次標記「已匯款」。
            </p>
          </div>
        </div>

        {/* 銀行甲存帳戶快篩 */}
        {banks.length > 1 && (
          <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
            <Landmark className="h-4 w-4 shrink-0 text-slate-400" />
            <button
              type="button"
              onClick={() => setBankFilter('ALL')}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                bankFilter === 'ALL'
                  ? 'bg-[#1e3a5f] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              全部銀行（{unremittedPayables.length}）
            </button>
            {banks.map((bank) => (
              <button
                key={bank}
                type="button"
                onClick={() => setBankFilter(bank)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  bankFilter === bank
                    ? 'bg-[#1e3a5f] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {bank}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 兩區小計卡片 */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-stone-200 bg-stone-50/80 p-3.5">
          <div className="text-xs font-semibold text-stone-600">
            已到期・待匯款（{pastDueList.length} 張）
          </div>
          <div className="mt-1 text-xl font-bold text-stone-800 tabular-nums">
            {formatCurrency(pastDueTotal)}
          </div>
        </div>
        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-3.5">
          <div className="text-xs font-semibold text-amber-800">
            尚未到期・未匯款（{upcomingList.length} 張）
          </div>
          <div className="mt-1 text-xl font-bold text-amber-800 tabular-nums">
            {formatCurrency(upcomingTotal)}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white py-14 text-center shadow-xs">
          <CheckCheck className="mx-auto h-10 w-10 text-emerald-500" />
          <p className="mt-3 text-sm font-semibold text-slate-700">目前沒有未匯款的應付支票</p>
          <p className="mt-1 text-xs text-slate-400">所有應付票據均已標記完成</p>
        </div>
      ) : (
        <>
          {/* 區段一：已到期・待匯款 */}
          {pastDueList.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-bold text-stone-700">
                  已到期・待匯款（{pastDueList.length} 張）
                </h3>
                <button
                  type="button"
                  onClick={selectAllPastDue}
                  className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-200"
                >
                  {pastDueList.every((c) => selectedSet.has(c.id)) ? (
                    <>
                      <CheckSquare className="h-3.5 w-3.5 text-blue-600" />
                      取消全選已到期
                    </>
                  ) : (
                    <>
                      <Square className="h-3.5 w-3.5" />
                      全選已到期
                    </>
                  )}
                </button>
              </div>
              <div className="space-y-2.5">
                {pastDueList.map((check) => (
                  <CheckCard
                    key={check.id}
                    check={check}
                    selectable
                    selected={selectedSet.has(check.id)}
                    onToggleSelect={toggleSelect}
                    onToggleRemitted={onToggleRemitted}
                    onEdit={onEditCheck}
                    onDelete={onDeleteCheck}
                    onViewPhoto={onViewPhoto}
                  />
                ))}
              </div>
            </section>
          )}

          {/* 區段二：尚未到期・未匯款 */}
          {upcomingList.length > 0 && (
            <section className="space-y-2.5">
              <div className="px-1">
                <h3 className="text-sm font-bold text-slate-700">
                  即將到期・尚未匯款（{upcomingList.length} 張）
                </h3>
              </div>
              <div className="space-y-2.5">
                {upcomingList.map((check) => (
                  <CheckCard
                    key={check.id}
                    check={check}
                    selectable
                    selected={selectedSet.has(check.id)}
                    onToggleSelect={toggleSelect}
                    onToggleRemitted={onToggleRemitted}
                    onEdit={onEditCheck}
                    onDelete={onDeleteCheck}
                    onViewPhoto={onViewPhoto}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* 底部懸浮勾選加總列 */}
      {selectedChecks.length > 0 && (
        <div className="fixed inset-x-0 bottom-[74px] z-30 mx-auto max-w-4xl px-4 sm:bottom-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#1e3a5f] px-4 py-3 text-white shadow-xl ring-1 ring-white/15">
            <div>
              <div className="text-xs text-blue-200">
                已勾選 {selectedChecks.length} 張應付支票
              </div>
              <div className="text-lg font-extrabold tabular-nums">
                本次匯款合計：{formatCurrency(selectedTotal)}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20"
              >
                清除
              </button>
              <button
                type="button"
                onClick={() => {
                  setRemitDate(todayISO);
                  setShowConfirmModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-400"
              >
                <CheckCheck className="h-4 w-4" />
                批次標記已匯款
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 確認批次匯款彈窗 */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900">確認批次標記已匯款</h3>
            <p className="mt-1 text-xs text-slate-500">
              即將把所選的 <strong>{selectedChecks.length} 張</strong> 應付支票（合計{' '}
              <strong className="text-amber-700 tabular-nums">{formatCurrency(selectedTotal)}</strong>
              ）標記為已匯款。
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  實際匯款日期
                </label>
                <input
                  type="date"
                  value={remitDate}
                  onChange={(e) => setRemitDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  匯款備註（選填）
                </label>
                <input
                  type="text"
                  value={batchNote}
                  onChange={(e) => setBatchNote(e.target.value)}
                  placeholder="例如：網銀轉帳補入一銀甲存"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmBatch}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                確認全部已匯款
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
