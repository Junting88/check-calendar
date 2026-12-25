import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  X
} from 'lucide-react';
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
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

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
    initialParts[1] ? initialParts[1] - 1 : new Date().getMonth()
  );

  // 年／月快速跳轉面板開關與暫選年份
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [pickerYear, setPickerYear] = useState<number>(viewYear);

  // 觸控左右滑動換月狀態
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [swipeFeedback, setSwipeFeedback] = useState<'left' | 'right' | null>(null);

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

  // 每個年月的支票張數統計（供年／月快選器顯示哪幾個月有票！）
  const countByYearMonth = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of activeChecks) {
      const ym = c.dueDate.slice(0, 7); // YYYY-MM
      map.set(ym, (map.get(ym) ?? 0) + 1);
    }
    return map;
  }, [activeChecks]);

  // 可快速點選的年份範圍（目前年份前後 5 年，加上所有現有支票涵蓋年份）
  const quickYears = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const set = new Set<number>();
    for (let y = currentYear - 5; y <= currentYear + 5; y++) {
      set.add(y);
    }
    for (const c of activeChecks) {
      const y = Number(c.dueDate.slice(0, 4));
      if (y >= 1990 && y <= 2100) set.add(y);
    }
    set.add(viewYear);
    set.add(pickerYear);
    return Array.from(set).sort((a, b) => a - b);
  }, [activeChecks, viewYear, pickerYear]);

  // 當月小計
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

  function triggerSwipeFeedback(dir: 'left' | 'right') {
    setSwipeFeedback(dir);
    window.setTimeout(() => setSwipeFeedback(null), 180);
  }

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
    setPickerYear(y);
    setPickerOpen(false);
    onSelectDate(todayISO);
  }

  function handleOpenPicker() {
    setPickerYear(viewYear);
    setPickerOpen((prev) => !prev);
  }

  function handleSelectYearMonth(year: number, monthIndex: number) {
    setViewYear(year);
    setViewMonthIndex(monthIndex);
    setPickerOpen(false);
  }

  // 手機觸控左右滑動換月（防垂直捲動誤觸）
  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY
    };
  }

  function handleTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    // 水平滑動超過 48px 且明顯比垂直位移大，才判定為換月手勢
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) {
        goNextMonth();
        triggerSwipeFeedback('left');
      } else {
        goPrevMonth();
        triggerSwipeFeedback('right');
      }
    }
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
        {/* 月曆區塊（支援觸控左右滑動換月 + 年/月快速跳轉） */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative rounded-3xl border border-slate-200/80 bg-white p-3.5 shadow-xs select-none sm:p-4 lg:col-span-7"
        >
          {/* 月份標題與年/月快選觸發鈕 */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <button
                type="button"
                onClick={handleOpenPicker}
                className="group inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-1 text-left transition-colors hover:bg-blue-50"
                title="點擊快速選擇年份與月份"
              >
                <span className="text-base font-bold text-slate-900 group-hover:text-[#1e3a5f] sm:text-lg tabular-nums">
                  {viewYear} 年 {viewMonthIndex + 1} 月
                </span>
                <span className="text-xs font-medium text-slate-400">
                  民國 {toRocYear(viewYear)} 年
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-500 transition-transform ${
                    pickerOpen ? 'rotate-180 text-[#1e3a5f]' : ''
                  }`}
                />
              </button>

              <div className="mt-1 flex flex-wrap items-center gap-x-3 px-1 text-[11px] text-slate-500 tabular-nums">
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

          {/* 年／月快速跳轉面板（跨年跨月 1 秒直達，並顯示各月份支票張數！） */}
          {pickerOpen && (
            <div className="mb-3 rounded-2xl border border-blue-200 bg-blue-50/40 p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPickerYear((y) => y - 1)}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                    aria-label="上一年"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  <select
                    value={pickerYear}
                    onChange={(e) => setPickerYear(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold text-slate-900 tabular-nums"
                  >
                    {quickYears.map((y) => (
                      <option key={y} value={y}>
                        {y} 年（民國 {toRocYear(y)} 年）
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setPickerYear((y) => y + 1)}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                    aria-label="下一年"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-600"
                  aria-label="關閉快選面板"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* 12 個月快選格（標註該月有多少張支票） */}
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                {MONTHS.map((m) => {
                  const ymKey = `${pickerYear}-${String(m).padStart(2, '0')}`;
                  const count = countByYearMonth.get(ymKey) ?? 0;
                  const isCurrentViewing = pickerYear === viewYear && m - 1 === viewMonthIndex;

                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSelectYearMonth(pickerYear, m - 1)}
                      className={`flex flex-col items-center justify-center rounded-xl border py-2 text-xs font-semibold transition-all ${
                        isCurrentViewing
                          ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white shadow-xs'
                          : count > 0
                            ? 'border-blue-200 bg-white text-slate-800 hover:border-blue-400 hover:bg-blue-50'
                            : 'border-slate-200/80 bg-white/70 text-slate-500 hover:bg-white'
                      }`}
                    >
                      <span>{m} 月</span>
                      <span
                        className={`mt-0.5 text-[10px] tabular-nums ${
                          isCurrentViewing
                            ? 'text-blue-200'
                            : count > 0
                              ? 'font-bold text-blue-600'
                              : 'text-slate-300'
                        }`}
                      >
                        {count > 0 ? `${count} 張` : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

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

          {/* 月曆格子（支援平滑手勢切換回饋） */}
          <div
            className={`grid grid-cols-7 gap-1 transition-transform duration-150 ${
              swipeFeedback === 'left'
                ? '-translate-x-1.5 opacity-80'
                : swipeFeedback === 'right'
                  ? 'translate-x-1.5 opacity-80'
                  : 'translate-x-0 opacity-100'
            }`}
          >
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

          {/* 圖例與手機手勢提示 */}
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
              <span className="text-slate-400 sm:hidden">左右滑換月・點標題快選年月</span>
              <span className="hidden items-center gap-1 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                含待匯款
              </span>
              <span className="hidden items-center gap-1 sm:inline-flex">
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
