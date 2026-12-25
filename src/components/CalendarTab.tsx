import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Calendar as CalendarIcon, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import type { CheckRecord } from '../types';
import {
  formatCurrency,
  formatRocDate,
  formatShortAmount,
  getMonthDaysGrid,
  getTodayISO,
  toRocYear
} from '../utils/format';
import { CheckCard } from './CheckCard';

interface CalendarTabProps {
  checks: CheckRecord[];
  selectedDate: string;
  onSelectDate: (dateISO: string) => void;
  onAddCheckForDate: (dateISO: string) => void;
  onToggleRemitted: (check: CheckRecord) => void;
  onEditCheck: (check: CheckRecord) => void;
  onDeleteCheck: (check: CheckRecord) => void;
  onViewPhoto: (url: string, title: string) => void;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function CalendarTab({
  checks,
  selectedDate,
  onSelectDate,
  onAddCheckForDate,
  onToggleRemitted,
  onEditCheck,
  onDeleteCheck,
  onViewPhoto
}: CalendarTabProps) {
  const todayISO = getTodayISO();
  const initialParts = selectedDate.split('-').map(Number);
  const [viewYear, setViewYear] = useState<number>(initialParts[0] || new Date().getFullYear());
  const [viewMonthIndex, setViewMonthIndex] = useState<number>(
    (initialParts[1] ? initialParts[1] - 1 : new Date().getMonth())
  );

  // 只看未歸檔的現役支票（歷史歸檔可在設定或統計中查閱）
  const activeChecks = useMemo(() => checks.filter((c) => !c.archivedYear), [checks]);

  // 頂部統計：全部未到期應收總額、全部未到期應付總額（依使用者需求，絕不顯示淨額）
  const futureSummary = useMemo(() => {
    let recTotal = 0;
    let recCount = 0;
    let payTotal = 0;
    let payCount = 0;

    for (const c of activeChecks) {
      if (c.dueDate >= todayISO) {
        if (c.type === 'receivable') {
          recTotal += c.amount;
          recCount++;
        } else {
          payTotal += c.amount;
          payCount++;
        }
      }
    }
    return { recTotal, recCount, payTotal, payCount };
  }, [activeChecks, todayISO]);

  // 當月小計（方便滑動月份時直接看該月總況）
  const monthPrefix = `${viewYear}-${String(viewMonthIndex + 1).padStart(2, '0')}`;
  const monthSummary = useMemo(() => {
    let rec = 0;
    let pay = 0;
    for (const c of activeChecks) {
      if (c.dueDate.startsWith(monthPrefix)) {
        if (c.type === 'receivable') rec += c.amount;
        else pay += c.amount;
      }
    }
    return { rec, pay };
  }, [activeChecks, monthPrefix]);

  // 依日期分組
  const checksByDate = useMemo(() => {
    const map = new Map<string, CheckRecord[]>();
    for (const c of activeChecks) {
      const list = map.get(c.dueDate) ?? [];
      list.push(c);
      map.set(c.dueDate, list);
    }
    return map;
  }, [activeChecks]);

  const gridCells = useMemo(
    () => getMonthDaysGrid(viewYear, viewMonthIndex),
    [viewYear, viewMonthIndex]
  );

  const selectedDayChecks = checksByDate.get(selectedDate) ?? [];

  function goPrevMonth() {
    if (viewMonthIndex === 0) {
      setViewYear((y) => y - 1);
      setViewMonthIndex(11);
    } else {
      setViewMonthIndex((m) => m - 1);
    }
  }

  function goNextMonth() {
    if (viewMonthIndex === 11) {
      setViewYear((y) => y + 1);
      setViewMonthIndex(0);
    } else {
      setViewMonthIndex((m) => m + 1);
    }
  }

  function goToday() {
    const [y, m] = todayISO.split('-').map(Number);
    setViewYear(y);
    setViewMonthIndex(m - 1);
    onSelectDate(todayISO);
  }

  return (
    <div className="space-y-4">
      {/* 頂部常駐：全部未到期金額總覽（獨立呈現應收與應付，不顯示淨額） */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 to-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800">
              <ArrowDownLeft className="h-3.5 w-3.5" />
              全部未到期應收
            </span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              {futureSummary.recCount} 張
            </span>
          </div>
          <div className="mt-1.5 text-xl font-extrabold tracking-tight text-emerald-800 tabular-nums sm:text-2xl">
            {formatCurrency(futureSummary.recTotal)}
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50/90 to-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
              <ArrowUpRight className="h-3.5 w-3.5" />
              全部未到期應付
            </span>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
              {futureSummary.payCount} 張
            </span>
          </div>
          <div className="mt-1.5 text-xl font-extrabold tracking-tight text-amber-800 tabular-nums sm:text-2xl">
            {formatCurrency(futureSummary.payTotal)}
          </div>
        </div>
      </div>

      {/* 桌面版雙欄：左月曆 / 右當日明細；手機版上下排列 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 月曆區塊 */}
        <div className="rounded-3xl border border-slate-200/80 bg-white p-3.5 shadow-xs sm:p-4 lg:col-span-7">
          {/* 月份切換列 */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                {viewYear} 年 {viewMonthIndex + 1} 月
                <span className="ml-1.5 text-xs font-medium text-slate-400">
                  民國 {toRocYear(viewYear)} 年
                </span>
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px] text-slate-500 tabular-nums">
                <span>
                  本月應收：<strong className="text-emerald-700">{formatCurrency(monthSummary.rec)}</strong>
                </span>
                <span>
                  本月應付：<strong className="text-amber-700">{formatCurrency(monthSummary.pay)}</strong>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={goToday}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                今天
              </button>
              <button
                type="button"
                onClick={goPrevMonth}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                aria-label="上個月"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={goNextMonth}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                aria-label="下個月"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 星期標題 */}
          <div className="mb-1 grid grid-cols-7 text-center text-xs font-semibold text-slate-400">
            {WEEKDAYS.map((w, idx) => (
              <div
                key={w}
                className={`py-1 ${idx === 0 ? 'text-rose-400' : idx === 6 ? 'text-blue-400' : ''}`}
              >
                {w}
              </div>
            ))}
          </div>

          {/* 月曆格子 */}
          <div className="grid grid-cols-7 gap-1">
            {gridCells.map((cell) => {
              const dayChecks = checksByDate.get(cell.dateISO) ?? [];
              const recSum = dayChecks
                .filter((c) => c.type === 'receivable')
                .reduce((acc, c) => acc + c.amount, 0);
              const paySum = dayChecks
                .filter((c) => c.type === 'payable')
                .reduce((acc, c) => acc + c.amount, 0);
              const hasUnremitted = dayChecks.some((c) => !c.isRemitted);
              const isSelected = cell.dateISO === selectedDate;
              const isToday = cell.dateISO === todayISO;

              return (
                <button
                  key={cell.dateISO}
                  type="button"
                  onClick={() => {
                    onSelectDate(cell.dateISO);
                    if (!cell.inCurrentMonth) {
                      const [y, m] = cell.dateISO.split('-').map(Number);
                      setViewYear(y);
                      setViewMonthIndex(m - 1);
                    }
                  }}
                  className={`relative flex min-h-[68px] flex-col items-stretch justify-between rounded-xl border p-1 text-left transition-all sm:min-h-[80px] sm:p-1.5 ${
                    isSelected
                      ? 'border-[#1e3a5f] bg-blue-50/50 ring-2 ring-[#1e3a5f]/20'
                      : cell.inCurrentMonth
                        ? 'border-slate-100 bg-white hover:border-slate-300'
                        : 'border-transparent bg-slate-50/50 text-slate-400 hover:bg-slate-100/70'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                        isToday
                          ? 'bg-[#1e3a5f] text-white'
                          : isSelected
                            ? 'text-[#1e3a5f]'
                            : cell.inCurrentMonth
                              ? 'text-slate-700'
                              : 'text-slate-400'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {dayChecks.length > 0 && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          hasUnremitted ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                        title={hasUnremitted ? '尚有未匯款支票' : '當日已全數匯款'}
                      />
                    )}
                  </div>

                  {/* 當日應收 / 應付縮寫金額 */}
                  <div className="mt-1 space-y-0.5">
                    {recSum > 0 && (
                      <div className="truncate rounded bg-emerald-50 px-1 py-0.5 text-[10px] font-bold leading-tight text-emerald-700 tabular-nums sm:text-[11px]">
                        +{formatShortAmount(recSum)}
                      </div>
                    )}
                    {paySum > 0 && (
                      <div className="truncate rounded bg-amber-50 px-1 py-0.5 text-[10px] font-bold leading-tight text-amber-800 tabular-nums sm:text-[11px]">
                        -{formatShortAmount(paySum)}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 圖例 */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded bg-emerald-100 ring-1 ring-emerald-400" />
                應收（+）
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded bg-amber-100 ring-1 ring-amber-400" />
                應付（-）
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                含待匯款
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                已全數匯款
              </span>
            </div>
          </div>
        </div>

        {/* 所選日期支票明細 */}
        <div className="flex flex-col rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <CalendarIcon className="h-4 w-4 text-[#1e3a5f]" />
                <span className="tabular-nums">{selectedDate}</span>
                {selectedDate === todayISO && (
                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                    今天
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {formatRocDate(selectedDate)} ｜ 共 {selectedDayChecks.length} 張支票
              </div>
            </div>

            <button
              type="button"
              onClick={() => onAddCheckForDate(selectedDate)}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              這天新增
            </button>
          </div>

          {selectedDayChecks.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <div className="rounded-2xl bg-slate-50 p-4 text-slate-300">
                <CalendarIcon className="h-8 w-8" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-600">這一天沒有到期的支票</p>
              <p className="mt-1 text-xs text-slate-400">
                點擊下方「拍照匯入」或右上角「這天新增」來建立支票紀錄
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {selectedDayChecks.map((check) => (
                <CheckCard
                  key={check.id}
                  check={check}
                  onToggleRemitted={onToggleRemitted}
                  onEdit={onEditCheck}
                  onDelete={onDeleteCheck}
                  onViewPhoto={onViewPhoto}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
