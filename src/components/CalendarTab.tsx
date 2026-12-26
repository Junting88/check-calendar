import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Palette,
  Plus,
  Sparkles,
  Trash2,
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
import { compressCheckPhoto } from '../utils/image';
import { loadCustomCalendarBg, saveCustomCalendarBg } from '../services/storage';
import { CheckCard } from './CheckCard';
import {
  CALENDAR_THEMES,
  CalendarBackdrop,
  getCalendarTheme,
  type CalendarThemeId
} from './CalendarBackdrop';

interface CalendarTabProps {
  checks: CheckRecord[];
  selectedDate: string;
  onSelectDate: (dateISO: string) => void;
  onAddCheckForDate: (dateISO: string) => void;
  onToggleRemitted: (check: CheckRecord) => void;
  onEditCheck: (check: CheckRecord) => void;
  onDeleteCheck: (check: CheckRecord) => void;
  onViewPhoto: (check: CheckRecord) => void;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const THEME_STORAGE_KEY = 'check_calendar_theme_v1';
const BG_OVERLAY_STORAGE_KEY = 'check_calendar_bg_overlay_v1';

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

  // 月曆舒爽／可愛主題 ＋ 自訂相簿照片背景
  const [themeId, setThemeId] = useState<CalendarThemeId>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY) as CalendarThemeId | null;
      if (saved === 'custom') return 'custom';
      return saved && CALENDAR_THEMES.some((t) => t.id === saved) ? saved : 'sky';
    } catch {
      return 'sky';
    }
  });
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [customBgOverlay, setCustomBgOverlay] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(BG_OVERLAY_STORAGE_KEY));
      return saved >= 0.1 && saved <= 0.75 ? saved : 0.32;
    } catch {
      return 0.32;
    }
  });
  const [themeMenuOpen, setThemeMenuOpen] = useState<boolean>(false);
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  // 每次點選日期都遞增 tapTick，確保 Q 彈果凍與漣漪閃星動畫 100% 明顯重播！
  const [tapTick, setTapTick] = useState<number>(0);

  useEffect(() => {
    loadCustomCalendarBg().then((url) => {
      if (url) {
        setCustomBgUrl(url);
      } else if (themeId === 'custom') {
        setThemeId('sky');
      }
    });
  }, []);

  const currentTheme = useMemo(
    () => getCalendarTheme(themeId === 'custom' && !customBgUrl ? 'sky' : themeId),
    [themeId, customBgUrl]
  );

  function handleSelectTheme(next: CalendarThemeId) {
    setThemeId(next);
    if (next !== 'custom') setThemeMenuOpen(false);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // 忽略
    }
  }

  async function handleCustomBgSelected(file: File | undefined) {
    if (!file) return;
    try {
      const compressed = await compressCheckPhoto(file, 1280, 0.82);
      await saveCustomCalendarBg(compressed.dataUrl);
      setCustomBgUrl(compressed.dataUrl);
      handleSelectTheme('custom');
    } catch {
      // 忽略錯誤
    }
  }

  async function handleRemoveCustomBg() {
    await saveCustomCalendarBg(null);
    setCustomBgUrl(null);
    handleSelectTheme('sky');
  }

  function handleChangeOverlay(val: number) {
    setCustomBgOverlay(val);
    try {
      localStorage.setItem(BG_OVERLAY_STORAGE_KEY, String(val));
    } catch {
      // 忽略
    }
  }

  // 自訂輕巧年／月快速跳轉面板（完全不用系統原生黑色全螢幕 select！）
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [pickerMode, setPickerMode] = useState<'months' | 'years'>('months');
  const [pickerYear, setPickerYear] = useState<number>(viewYear);
  const [yearPageStart, setYearPageStart] = useState<number>(Math.floor(viewYear / 12) * 12);
  const yearStripRef = useRef<HTMLDivElement>(null);

  // 觸控左右滑動換月狀態
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [swipeFeedback, setSwipeFeedback] = useState<'left' | 'right' | null>(null);

  const activeChecks = useMemo(() => checks.filter((c) => !c.archivedYear), [checks]);

  // 頂部統計：全部未到期應收總額、全部未到期應付總額（嚴格不顯示淨額）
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

  const { countByYearMonth, countByYear } = useMemo(() => {
    const ymMap = new Map<string, number>();
    const yMap = new Map<number, number>();
    for (const c of activeChecks) {
      const ym = c.dueDate.slice(0, 7);
      const y = Number(c.dueDate.slice(0, 4));
      ymMap.set(ym, (ymMap.get(ym) ?? 0) + 1);
      if (y) yMap.set(y, (yMap.get(y) ?? 0) + 1);
    }
    return { countByYearMonth: ymMap, countByYear: yMap };
  }, [activeChecks]);

  const horizontalYears = useMemo(() => {
    const base = new Date().getFullYear();
    const minY = Math.min(base - 15, viewYear - 5, pickerYear - 5);
    const maxY = Math.max(base + 15, viewYear + 5, pickerYear + 5);
    const arr: number[] = [];
    for (let y = minY; y <= maxY; y++) {
      arr.push(y);
    }
    return arr;
  }, [viewYear, pickerYear]);

  const yearGridList = useMemo(() => {
    return Array.from({ length: 12 }, (_, idx) => yearPageStart + idx);
  }, [yearPageStart]);

  useEffect(() => {
    if (pickerOpen && pickerMode === 'months' && yearStripRef.current) {
      const activeBtn = yearStripRef.current.querySelector<HTMLButtonElement>(
        `[data-year="${pickerYear}"]`
      );
      if (activeBtn) {
        activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    }
  }, [pickerOpen, pickerMode, pickerYear]);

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
    setTapTick((t) => t + 1);
    onSelectDate(todayISO);
  }

  function handleTogglePicker() {
    setPickerYear(viewYear);
    setYearPageStart(Math.floor(viewYear / 12) * 12);
    setPickerMode('months');
    setPickerOpen((prev) => !prev);
  }

  function handleSelectYearMonth(year: number, monthIndex: number) {
    setViewYear(year);
    setViewMonthIndex(monthIndex);
    setPickerOpen(false);
  }

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) return;
    if ((e.target as HTMLElement)?.closest('[data-year-strip="true"]')) return;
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
        {/* 月曆主卡片 */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className={`relative overflow-hidden rounded-3xl border p-3.5 shadow-xs select-none transition-colors duration-300 sm:p-4 lg:col-span-7 ${currentTheme.cardClass}`}
        >
          {/* 背景插畫層 或 自訂相簿照片層 */}
          <CalendarBackdrop
            theme={themeId}
            customBgUrl={customBgUrl}
            customBgOverlay={customBgOverlay}
          />

          <div className="relative z-10">
            {/* 月份標題、主題切換與導覽列 */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <button
                  type="button"
                  onClick={handleTogglePicker}
                  className="group inline-flex items-center gap-1.5 rounded-2xl border border-white/85 bg-white/88 px-3 py-1.5 text-left shadow-xs backdrop-blur-xs transition-all hover:bg-white active:scale-95"
                  title="點擊快速選擇年份與月份"
                >
                  <span className="text-base font-extrabold text-slate-900 group-hover:text-[#1e3a5f] sm:text-lg tabular-nums">
                    {viewYear} 年 {viewMonthIndex + 1} 月
                  </span>
                  <span className="rounded-full bg-slate-100/90 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                    民國 {toRocYear(viewYear)}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-500 transition-transform duration-200 ${
                      pickerOpen ? 'rotate-180 text-[#1e3a5f]' : ''
                    }`}
                  />
                </button>

                <div className="mt-1.5 inline-flex flex-wrap items-center gap-x-3 rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] text-slate-700 backdrop-blur-xs tabular-nums">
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
                  onClick={() => setThemeMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/85 bg-white/88 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-xs hover:bg-white"
                  title="切換月曆背景插畫或選自己相簿照片"
                >
                  <Palette className="h-3.5 w-3.5 text-blue-600" />
                  <span>{currentTheme.emoji}</span>
                </button>
                <button
                  type="button"
                  onClick={goToday}
                  className="rounded-xl border border-white/85 bg-white/88 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-xs hover:bg-white"
                >
                  今天
                </button>
                <button
                  type="button"
                  onClick={goPrevMonth}
                  className="rounded-xl border border-white/85 bg-white/88 p-1.5 text-slate-700 shadow-xs backdrop-blur-xs hover:bg-white"
                  aria-label="上個月"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goNextMonth}
                  className="rounded-xl border border-white/85 bg-white/88 p-1.5 text-slate-700 shadow-xs backdrop-blur-xs hover:bg-white"
                  aria-label="下個月"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 9 款內建背景插畫 ＋ 自訂相簿照片選擇器 */}
            {themeMenuOpen && (
              <div className="animate-pop-bounce mb-3 rounded-2xl border border-white/95 bg-white/96 p-3 shadow-md backdrop-blur-md space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    選擇月曆背景（9 款插畫 ＋ 自己的相簿照片）
                  </span>
                  <button
                    type="button"
                    onClick={() => setThemeMenuOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* 9 款內建插畫 */}
                <div className="flex flex-wrap gap-1.5">
                  {CALENDAR_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTheme(t.id)}
                      className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-all active:scale-95 ${
                        themeId === t.id
                          ? 'bg-[#1e3a5f] text-white shadow-xs scale-105'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                      }`}
                    >
                      <span>{t.emoji}</span>
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>

                {/* 自訂相簿照片專區 */}
                <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-2.5 space-y-2">
                  <input
                    ref={bgFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleCustomBgSelected(e.target.files?.[0])}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => bgFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-blue-700 active:scale-95"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      {customBgUrl ? '更換相簿背景照片' : '從相簿選自己的照片當背景'}
                    </button>

                    {customBgUrl && themeId !== 'custom' && (
                      <button
                        type="button"
                        onClick={() => handleSelectTheme('custom')}
                        className="rounded-xl border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                      >
                        🖼️ 套用我的照片
                      </button>
                    )}

                    {customBgUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveCustomBg}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        移除照片
                      </button>
                    )}
                  </div>

                  {/* 柔霧淡化程度滑桿（讓照片漂亮又不會遮蔽金額數字） */}
                  {customBgUrl && themeId === 'custom' && (
                    <div className="flex items-center gap-2.5 pt-1 text-[11px] text-slate-600">
                      <span className="shrink-0 font-semibold">背景柔霧淡化：</span>
                      <input
                        type="range"
                        min={0.1}
                        max={0.7}
                        step={0.05}
                        value={customBgOverlay}
                        onChange={(e) => handleChangeOverlay(Number(e.target.value))}
                        className="h-1.5 flex-1 cursor-pointer accent-blue-600"
                      />
                      <span className="w-9 text-right tabular-nums">
                        {Math.round(customBgOverlay * 100)}%
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 輕巧活潑「自訂年／月快選卡片」 */}
            {pickerOpen && (
              <div className="animate-pop-bounce mb-3 rounded-2xl border border-blue-200/90 bg-white/96 p-3 shadow-md backdrop-blur-md space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPickerMode((m) => (m === 'months' ? 'years' : 'months'));
                      setYearPageStart(Math.floor(pickerYear / 12) * 12);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-[#1e3a5f] to-blue-600 px-3 py-1 text-xs font-bold text-white shadow-xs transition-transform active:scale-95"
                  >
                    <Sparkles className="h-3 w-3 text-amber-300" />
                    {pickerMode === 'months'
                      ? `${pickerYear} 年（民國 ${toRocYear(pickerYear)}）▾ 換年份`
                      : '返回選月份'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    aria-label="關閉快選面板"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {pickerMode === 'years' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-1 text-xs font-bold text-slate-600">
                      <button
                        type="button"
                        onClick={() => setYearPageStart((s) => s - 12)}
                        className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        前 12 年
                      </button>
                      <span className="tabular-nums text-slate-500">
                        {yearPageStart} – {yearPageStart + 11} 年
                      </span>
                      <button
                        type="button"
                        onClick={() => setYearPageStart((s) => s + 12)}
                        className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                      >
                        後 12 年
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {yearGridList.map((y) => {
                        const yCount = countByYear.get(y) ?? 0;
                        const isPicked = y === pickerYear;
                        return (
                          <button
                            key={y}
                            type="button"
                            onClick={() => {
                              setPickerYear(y);
                              setPickerMode('months');
                            }}
                            className={`flex flex-col items-center rounded-xl border py-2 transition-all active:scale-95 ${
                              isPicked
                                ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white shadow-xs'
                                : yCount > 0
                                  ? 'border-blue-200 bg-blue-50/50 text-slate-800 hover:border-blue-400'
                                  : 'border-slate-200/80 bg-slate-50/70 text-slate-600 hover:bg-white'
                            }`}
                          >
                            <span className="text-xs font-extrabold tabular-nums">{y}</span>
                            <span
                              className={`text-[10px] tabular-nums ${
                                isPicked ? 'text-blue-200' : 'text-slate-400'
                              }`}
                            >
                              民{toRocYear(y)}
                              {yCount > 0 ? ` · ${yCount}張` : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      ref={yearStripRef}
                      data-year-strip="true"
                      className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
                    >
                      {horizontalYears.map((y) => {
                        const isPicked = y === pickerYear;
                        const hasChecks = (countByYear.get(y) ?? 0) > 0;
                        return (
                          <button
                            key={y}
                            type="button"
                            data-year={y}
                            onClick={() => setPickerYear(y)}
                            className={`relative shrink-0 rounded-full border px-3 py-1 text-xs font-bold tabular-nums transition-all active:scale-95 ${
                              isPicked
                                ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 hover:bg-blue-50/50'
                            }`}
                          >
                            <span>{y}</span>
                            <span
                              className={`ml-1 text-[10px] font-medium ${
                                isPicked ? 'text-blue-100' : 'text-slate-400'
                              }`}
                            >
                              民{toRocYear(y)}
                            </span>
                            {hasChecks && !isPicked && (
                              <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 align-middle" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                      {MONTHS.map((m) => {
                        const ymKey = `${pickerYear}-${String(m).padStart(2, '0')}`;
                        const count = countByYearMonth.get(ymKey) ?? 0;
                        const isCurrentViewing =
                          pickerYear === viewYear && m - 1 === viewMonthIndex;

                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => handleSelectYearMonth(pickerYear, m - 1)}
                            className={`flex flex-col items-center justify-center rounded-xl border py-1.5 text-xs font-bold transition-all active:scale-95 ${
                              isCurrentViewing
                                ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white shadow-xs'
                                : count > 0
                                  ? 'border-blue-200 bg-blue-50/40 text-slate-800 hover:border-blue-400 hover:bg-blue-50'
                                  : 'border-slate-200/70 bg-slate-50/60 text-slate-500 hover:bg-white'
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
                  </>
                )}
              </div>
            )}

            {/* 星期標題 */}
            <div className="mb-1 grid grid-cols-7 rounded-xl bg-white/65 text-center text-xs font-bold text-slate-600 backdrop-blur-xs">
              {WEEKDAYS.map((w, idx) => (
                <div
                  key={w}
                  className={`py-1 ${idx === 0 ? 'text-rose-500' : idx === 6 ? 'text-sky-600' : ''}`}
                >
                  {w}
                </div>
              ))}
            </div>

            {/* 月曆格子（超有感 Q 彈果凍彈跳＋漣漪光圈＋跳出閃星） */}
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
                const hasChecks = dayChecks.length > 0;
                const hasUnremitted = dayChecks.some((c) => !c.isRemitted);
                const allRemitted = hasChecks && !hasUnremitted;
                const isSelected = cell.dateISO === selectedDate;
                const isToday = cell.dateISO === todayISO;

                return (
                  <button
                    key={cell.dateISO}
                    type="button"
                    onClick={() => {
                      setTapTick((t) => t + 1);
                      onSelectDate(cell.dateISO);
                      if (!cell.inCurrentMonth) {
                        const [y, m] = cell.dateISO.split('-').map(Number);
                        setViewYear(y);
                        setViewMonthIndex(m - 1);
                      }
                    }}
                    className={`relative flex min-h-[70px] flex-col items-stretch justify-between overflow-visible rounded-2xl border p-1 text-left transition-colors sm:min-h-[82px] sm:p-1.5 ${
                      isSelected
                        ? currentTheme.accentRing
                        : cell.inCurrentMonth
                          ? currentTheme.cellClass
                          : 'border-transparent bg-white/45 text-slate-400 hover:bg-white/70'
                    }`}
                  >
                    {/* 點擊時的擴散光圈漣漪 + 彈出可愛小星星 */}
                    {isSelected && tapTick > 0 && (
                      <span
                        key={`fx-${cell.dateISO}-${tapTick}`}
                        className="pointer-events-none absolute inset-0 z-20"
                      >
                        <span className="animate-tap-ripple absolute inset-0 rounded-2xl border-2 border-blue-400" />
                        <span className="animate-sparkle-burst absolute -right-1 -top-1 text-sm leading-none">
                          ✨
                        </span>
                      </span>
                    )}

                    <div className="flex items-center justify-between">
                      {/* 1～31 號 Q 彈果凍日期數字徽章 */}
                      <span
                        key={isSelected ? `num-${cell.dateISO}-${tapTick}` : cell.dateISO}
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold tabular-nums ${
                          isSelected ? 'animate-jelly-pop' : ''
                        } ${
                          isToday
                            ? 'animate-soft-glow bg-gradient-to-br from-[#1e3a5f] to-blue-600 text-white shadow-xs'
                            : isSelected
                              ? 'bg-blue-600 text-white shadow-xs'
                              : hasChecks && cell.inCurrentMonth
                                ? 'bg-slate-100/95 text-slate-800'
                                : cell.inCurrentMonth
                                  ? 'text-slate-700'
                                  : 'text-slate-400'
                        }`}
                      >
                        {cell.day}
                      </span>

                      {isToday && !hasChecks ? (
                        <span className="animate-twinkle text-[10px] leading-none" title="今天">
                          ✨
                        </span>
                      ) : allRemitted ? (
                        <span
                          className="animate-gentle-bob inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-white shadow-2xs"
                          title="當日已全數匯款"
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      ) : hasChecks ? (
                        <span className="relative flex h-2.5 w-2.5" title="含待匯款支票">
                          <span
                            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-55 ${
                              recSum > 0 && paySum === 0 ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                            style={{ animationDuration: '2.5s' }}
                          />
                          <span
                            className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                              recSum > 0 && paySum === 0 ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-1 space-y-0.5">
                      {recSum > 0 && (
                        <div className="truncate rounded-md bg-emerald-50/95 px-1 py-0.5 text-[10px] font-bold leading-tight text-emerald-700 ring-1 ring-emerald-200/70 tabular-nums sm:text-[11px]">
                          +{formatShortAmount(recSum)}
                        </div>
                      )}
                      {paySum > 0 && (
                        <div className="truncate rounded-md bg-amber-50/95 px-1 py-0.5 text-[10px] font-bold leading-tight text-amber-800 ring-1 ring-amber-200/70 tabular-nums sm:text-[11px]">
                          -{formatShortAmount(paySum)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 圖例與手機手勢提示 */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/75 px-2.5 py-1.5 text-[11px] text-slate-600 backdrop-blur-xs">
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
                <span className="text-slate-500 sm:hidden">左右滑換月 · 點🎨換背景</span>
                <span className="hidden items-center gap-1 sm:inline-flex">
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  含待匯款
                </span>
                <span className="hidden items-center gap-1 sm:inline-flex">
                  <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-[9px] text-white">
                    ✓
                  </span>
                  已全數匯款
                </span>
              </div>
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
                    今天 ✨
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
