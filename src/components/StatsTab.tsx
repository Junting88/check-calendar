import { useMemo, useState } from 'react';
import { Download, Filter, Search, Building2 } from 'lucide-react';
import type { CheckRecord } from '../types';
import { formatCurrency } from '../utils/format';
import { exportChecksToCsv } from '../services/exportCsv';
import { CheckCard } from './CheckCard';

interface StatsTabProps {
  checks: CheckRecord[];
  onToggleRemitted: (check: CheckRecord) => void;
  onEditCheck: (check: CheckRecord) => void;
  onDeleteCheck: (check: CheckRecord) => void;
  onViewPhoto: (url: string, title: string) => void;
}

function getMonthRange(offsetMonths = 0): { start: string; end: string } {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const last = new Date(now.getFullYear(), now.getMonth() + offsetMonths + 1, 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { start: fmt(first), end: fmt(last) };
}

function getNextDaysRange(days: number): { start: string; end: string } {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { start: fmt(now), end: fmt(end) };
}

export function StatsTab({
  checks,
  onToggleRemitted,
  onEditCheck,
  onDeleteCheck,
  onViewPhoto
}: StatsTabProps) {
  const initialRange = getMonthRange(0);
  const [startDate, setStartDate] = useState<string>(initialRange.start);
  const [endDate, setEndDate] = useState<string>(initialRange.end);
  const [typeFilter, setTypeFilter] = useState<'all' | 'receivable' | 'payable'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unremitted' | 'remitted'>('all');
  const [bankFilter, setBankFilter] = useState<string>('ALL');
  const [keyword, setKeyword] = useState<string>('');
  const [includeArchived, setIncludeArchived] = useState<boolean>(false);

  const availableBanks = useMemo(() => {
    const set = new Set<string>();
    checks.forEach((c) => {
      if (c.bankName) set.add(c.bankName);
    });
    return Array.from(set).sort();
  }, [checks]);

  const filteredChecks = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return checks
      .filter((c) => {
        if (!includeArchived && c.archivedYear) return false;
        if (startDate && c.dueDate < startDate) return false;
        if (endDate && c.dueDate > endDate) return false;
        if (typeFilter !== 'all' && c.type !== typeFilter) return false;
        if (statusFilter === 'unremitted' && c.isRemitted) return false;
        if (statusFilter === 'remitted' && !c.isRemitted) return false;
        if (bankFilter !== 'ALL' && c.bankName !== bankFilter) return false;
        if (q) {
          const hay = `${c.payee} ${c.checkNumber} ${c.bankName} ${c.bankCode ?? ''} ${c.note ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [checks, includeArchived, startDate, endDate, typeFilter, statusFilter, bankFilter, keyword]);

  // 統計小計（嚴格分開統計應收與應付，不顯示淨額）
  const stats = useMemo(() => {
    let recTotal = 0;
    let recRemitted = 0;
    let recUnremitted = 0;
    let recCount = 0;

    let payTotal = 0;
    let payRemitted = 0;
    let payUnremitted = 0;
    let payCount = 0;

    const byBank = new Map<string, { rec: number; pay: number; count: number }>();

    for (const c of filteredChecks) {
      if (c.type === 'receivable') {
        recTotal += c.amount;
        recCount++;
        if (c.isRemitted) recRemitted += c.amount;
        else recUnremitted += c.amount;
      } else {
        payTotal += c.amount;
        payCount++;
        if (c.isRemitted) payRemitted += c.amount;
        else payUnremitted += c.amount;
      }

      const bKey = c.bankName || '未填寫銀行';
      const cur = byBank.get(bKey) ?? { rec: 0, pay: 0, count: 0 };
      if (c.type === 'receivable') cur.rec += c.amount;
      else cur.pay += c.amount;
      cur.count++;
      byBank.set(bKey, cur);
    }

    return {
      recTotal,
      recRemitted,
      recUnremitted,
      recCount,
      payTotal,
      payRemitted,
      payUnremitted,
      payCount,
      bankBreakdown: Array.from(byBank.entries()).sort(
        (a, b) => b[1].rec + b[1].pay - (a[1].rec + a[1].pay)
      )
    };
  }, [filteredChecks]);

  function applyQuickPreset(preset: 'thisMonth' | 'nextMonth' | 'next7' | 'next30' | 'thisYear' | 'all') {
    const now = new Date();
    if (preset === 'thisMonth') {
      const r = getMonthRange(0);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'nextMonth') {
      const r = getMonthRange(1);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'next7') {
      const r = getNextDaysRange(7);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'next30') {
      const r = getNextDaysRange(30);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'thisYear') {
      setStartDate(`${now.getFullYear()}-01-01`);
      setEndDate(`${now.getFullYear()}-12-31`);
    } else {
      setStartDate('');
      setEndDate('');
    }
  }

  return (
    <div className="space-y-4">
      {/* 篩選與指定區間控制器 */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Filter className="h-4 w-4 text-[#1e3a5f]" />
            指定區間小計與條件篩選
          </div>
          <button
            type="button"
            onClick={() =>
              exportChecksToCsv(
                filteredChecks,
                `支票區間小計_${startDate || '起始'}_${endDate || '至今'}`
              )
            }
            disabled={filteredChecks.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            匯出 Excel (CSV)
          </button>
        </div>

        {/* 快速區間按鈕 */}
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'thisMonth', label: '本月' },
            { id: 'nextMonth', label: '下個月' },
            { id: 'next7', label: '未來 7 天' },
            { id: 'next30', label: '未來 30 天' },
            { id: 'thisYear', label: '今年全年' },
            { id: 'all', label: '不限日期' }
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() =>
                applyQuickPreset(btn.id as 'thisMonth' | 'nextMonth' | 'next7' | 'next30' | 'thisYear' | 'all')
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
            >
              {btn.label}
            </button>
          ))}
        </div>

        {/* 自訂起訖日 */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">起始到期日</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">結束到期日</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        {/* 類型、匯款狀態、銀行與關鍵字 */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | 'receivable' | 'payable')}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            <option value="all">票據類型：全部（應收＋應付）</option>
            <option value="receivable">只看應收支票</option>
            <option value="payable">只看應付支票</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'unremitted' | 'remitted')}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            <option value="all">匯款狀態：全部</option>
            <option value="unremitted">僅看未匯款</option>
            <option value="remitted">僅看已匯款</option>
          </select>

          <select
            value={bankFilter}
            onChange={(e) => setBankFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            <option value="ALL">銀行：全部銀行</option>
            {availableBanks.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜尋收款人、支票號碼、銀行或備註..."
              className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            包含歷史歸檔年度
          </label>
        </div>
      </div>

      {/* 指定區間小計卡片（應收與應付分開呈現，不顯示淨額） */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-800">指定區間・應收小計</span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
              {stats.recCount} 張
            </span>
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
            {formatCurrency(stats.recTotal)}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-500 tabular-nums">
            <span>已匯款：{formatCurrency(stats.recRemitted)}</span>
            <span>未匯款：{formatCurrency(stats.recUnremitted)}</span>
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-800">指定區間・應付小計</span>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
              {stats.payCount} 張
            </span>
          </div>
          <div className="mt-1.5 text-2xl font-extrabold text-amber-700 tabular-nums">
            {formatCurrency(stats.payTotal)}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-500 tabular-nums">
            <span>已匯款：{formatCurrency(stats.payRemitted)}</span>
            <span>未匯款：{formatCurrency(stats.payUnremitted)}</span>
          </div>
        </div>
      </div>

      {/* 依銀行分組小計 */}
      {stats.bankBreakdown.length > 0 && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <Building2 className="h-4 w-4 text-slate-400" />
            此區間各銀行金額統計
          </div>
          <div className="divide-y divide-slate-100">
            {stats.bankBreakdown.map(([bank, data]) => (
              <div
                key={bank}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
              >
                <div className="font-medium text-slate-800">
                  {bank} <span className="text-slate-400">({data.count} 張)</span>
                </div>
                <div className="flex items-center gap-3 tabular-nums">
                  {data.rec > 0 && (
                    <span className="font-semibold text-emerald-700">
                      應收 {formatCurrency(data.rec)}
                    </span>
                  )}
                  {data.pay > 0 && (
                    <span className="font-semibold text-amber-700">
                      應付 {formatCurrency(data.pay)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 符合條件的支票明細 */}
      <div className="space-y-2.5">
        <div className="px-1 text-xs font-semibold text-slate-500">
          區間明細（共 {filteredChecks.length} 張）
        </div>
        {filteredChecks.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white py-10 text-center text-sm text-slate-500">
            此篩選條件下沒有符合的支票紀錄
          </div>
        ) : (
          filteredChecks.map((check) => (
            <CheckCard
              key={check.id}
              check={check}
              onToggleRemitted={onToggleRemitted}
              onEdit={onEditCheck}
              onDelete={onDeleteCheck}
              onViewPhoto={onViewPhoto}
            />
          ))
        )}
      </div>
    </div>
  );
}
