export type CalendarThemeId = 'sky' | 'sakura' | 'mint' | 'lucky' | 'plain';

export interface CalendarThemeMeta {
  id: CalendarThemeId;
  label: string;
  emoji: string;
  cardClass: string;
  cellClass: string;
  accentRing: string;
}

export const CALENDAR_THEMES: CalendarThemeMeta[] = [
  {
    id: 'sky',
    label: '晴空微風',
    emoji: '🌤️',
    cardClass: 'bg-gradient-to-br from-sky-50 via-white to-blue-50/90 border-sky-200/80',
    cellClass: 'bg-white/82 backdrop-blur-[2px] border-sky-100/90 hover:border-sky-300',
    accentRing: 'border-sky-600 bg-sky-50/90 ring-2 ring-sky-200'
  },
  {
    id: 'sakura',
    label: '粉櫻柔霧',
    emoji: '🌸',
    cardClass: 'bg-gradient-to-br from-rose-50/95 via-white to-pink-50/90 border-pink-200/80',
    cellClass: 'bg-white/84 backdrop-blur-[2px] border-pink-100/90 hover:border-pink-300',
    accentRing: 'border-rose-500 bg-rose-50/90 ring-2 ring-rose-200'
  },
  {
    id: 'mint',
    label: '晨露青苔',
    emoji: '🌿',
    cardClass: 'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/85 border-emerald-200/80',
    cellClass: 'bg-white/84 backdrop-blur-[2px] border-emerald-100/90 hover:border-emerald-300',
    accentRing: 'border-emerald-600 bg-emerald-50/90 ring-2 ring-emerald-200'
  },
  {
    id: 'lucky',
    label: '暖陽招財',
    emoji: '🐱',
    cardClass: 'bg-gradient-to-br from-amber-50/95 via-[#fffdf7] to-orange-50/85 border-amber-200/80',
    cellClass: 'bg-white/85 backdrop-blur-[2px] border-amber-100/90 hover:border-amber-300',
    accentRing: 'border-amber-500 bg-amber-50/90 ring-2 ring-amber-200'
  },
  {
    id: 'plain',
    label: '極簡純白',
    emoji: '⬜',
    cardClass: 'bg-white border-slate-200/80',
    cellClass: 'bg-white border-slate-100 hover:border-slate-300',
    accentRing: 'border-[#1e3a5f] bg-blue-50/50 ring-2 ring-[#1e3a5f]/20'
  }
];

export function getCalendarTheme(id: CalendarThemeId): CalendarThemeMeta {
  return CALENDAR_THEMES.find((t) => t.id === id) ?? CALENDAR_THEMES[0];
}

/**
 * 純離線 SVG 可愛／舒爽月曆背景插畫（零外部圖檔請求，100% 符合 CSP 資安，淡雅不遮蔽數字）
 */
export function CalendarBackdrop({ theme }: { theme: CalendarThemeId }) {
  if (theme === 'plain') return null;

  if (theme === 'sky') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        {/* 柔和太陽 */}
        <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-amber-200/35 blur-xl" />
        <svg
          className="animate-float-slow absolute right-4 top-3 h-20 w-36 opacity-55"
          viewBox="0 0 180 90"
          fill="none"
        >
          <path
            d="M38 66h96c14 0 25-10 25-23 0-12-9-21-21-22-4-12-16-20-30-20-16 0-29 11-32 26-2-.5-4-.8-6-.8-14 0-25 10-25 22.8 0 10 8 17-7 17z"
            fill="#bae6fd"
          />
          <circle cx="145" cy="24" r="13" fill="#fde68a" opacity="0.85" />
        </svg>
        <svg
          className="animate-float-slow absolute -left-6 bottom-6 h-16 w-32 opacity-40"
          style={{ animationDelay: '1.8s' }}
          viewBox="0 0 160 80"
          fill="none"
        >
          <path
            d="M24 60h102c12 0 21-8 21-19 0-10-8-18-18-19-4-10-14-17-26-17-14 0-25 9-28 22-11 0-20 8-20 18 0 8-10 15-31 15z"
            fill="#93c5fd"
          />
        </svg>
      </div>
    );
  }

  if (theme === 'sakura') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -left-10 -top-10 h-36 w-36 rounded-full bg-pink-200/35 blur-2xl" />
        <div className="absolute -bottom-10 -right-8 h-40 w-40 rounded-full bg-rose-200/30 blur-2xl" />
        {/* 漂浮櫻花花瓣 */}
        <svg
          className="animate-float-slow absolute right-5 top-4 h-16 w-16 opacity-50"
          viewBox="0 0 64 64"
          fill="none"
        >
          <path
            d="M32 10c4 8 4 16 0 22-4-6-4-14 0-22zM54 32c-8 4-16 4-22 0 6-4 14-4 22 0zM32 54c-4-8-4-16 0-22 4 6 4 14 0 22zM10 32c8-4 16-4 22 0-6 4-14 4-22 0z"
            fill="#f9a8d4"
          />
          <circle cx="32" cy="32" r="4" fill="#fb7185" />
        </svg>
        <svg
          className="animate-float-slow absolute left-6 bottom-8 h-10 w-10 opacity-45"
          style={{ animationDelay: '2.2s' }}
          viewBox="0 0 40 40"
          fill="none"
        >
          <path d="M20 4c9 5 11 16 4 24-7 6-16 1-16-8 0-8 5-12 12-16z" fill="#fbcfe8" />
        </svg>
      </div>
    );
  }

  if (theme === 'mint') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-teal-200/30 blur-2xl" />
        <div className="absolute -bottom-10 -left-8 h-36 w-36 rounded-full bg-emerald-200/30 blur-2xl" />
        {/* 清新葉片 */}
        <svg
          className="animate-float-slow absolute right-4 top-3 h-20 w-24 opacity-45"
          viewBox="0 0 100 80"
          fill="none"
        >
          <path
            d="M15 68C32 30 62 12 88 12c-2 28-18 52-52 56-8 1-15 0-21 0z"
            fill="#6ee7b7"
          />
          <path d="M18 65C40 44 62 28 84 15" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        <svg
          className="animate-float-slow absolute left-4 bottom-6 h-14 w-16 opacity-35"
          style={{ animationDelay: '1.5s' }}
          viewBox="0 0 80 70"
          fill="none"
        >
          <path d="M10 15c26 0 48 16 56 44-24 2-46-12-56-44z" fill="#99f6e4" />
        </svg>
      </div>
    );
  }

  // lucky: 暖陽招財可愛風
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
      <div className="absolute -right-6 -top-6 h-36 w-36 rounded-full bg-amber-200/40 blur-2xl" />
      <div className="absolute -bottom-10 -left-6 h-36 w-36 rounded-full bg-orange-200/30 blur-2xl" />
      {/* 角落超可愛簡約招財貓小插畫 */}
      <svg
        className="animate-float-slow absolute right-4 top-2 h-20 w-20 opacity-45"
        viewBox="0 0 96 96"
        fill="none"
      >
        <path d="M24 38L18 16l18 12M72 38l6-22-18 12" fill="#fed7aa" stroke="#f59e0b" strokeWidth="2.5" strokeLinejoin="round" />
        <ellipse cx="48" cy="52" rx="28" ry="24" fill="#fffbeb" stroke="#f59e0b" strokeWidth="2.5" />
        <circle cx="38" cy="49" r="3" fill="#78350f" />
        <circle cx="58" cy="49" r="3" fill="#78350f" />
        <path d="M44 56c2 2.5 6 2.5 8 0" stroke="#b45309" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="48" cy="73" r="6" fill="#fbbf24" stroke="#d97706" strokeWidth="2" />
      </svg>
      {/* 柔和金幣小星點 */}
      <svg
        className="animate-twinkle absolute left-6 bottom-8 h-9 w-9 opacity-45"
        viewBox="0 0 40 40"
        fill="none"
      >
        <path d="M20 4l4 12 12 4-12 4-4 12-4-12-12-4 12-4 4-12z" fill="#fbbf24" />
      </svg>
    </div>
  );
}
