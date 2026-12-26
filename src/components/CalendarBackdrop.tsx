export type CalendarThemeId =
  | 'sky'
  | 'sakura'
  | 'mint'
  | 'lucky'
  | 'ocean'
  | 'starry'
  | 'berry'
  | 'panda'
  | 'plain'
  | 'custom';

export interface CalendarThemeMeta {
  id: Exclude<CalendarThemeId, 'custom'>;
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
    cellClass: 'bg-white/80 backdrop-blur-[2px] border-sky-100/90 hover:border-sky-300',
    accentRing: 'border-sky-600 bg-sky-50/95 ring-2 ring-sky-300/80'
  },
  {
    id: 'sakura',
    label: '粉櫻柔霧',
    emoji: '🌸',
    cardClass: 'bg-gradient-to-br from-rose-50/95 via-white to-pink-50/90 border-pink-200/80',
    cellClass: 'bg-white/82 backdrop-blur-[2px] border-pink-100/90 hover:border-pink-300',
    accentRing: 'border-rose-500 bg-rose-50/95 ring-2 ring-rose-300/80'
  },
  {
    id: 'mint',
    label: '晨露青苔',
    emoji: '🌿',
    cardClass: 'bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/85 border-emerald-200/80',
    cellClass: 'bg-white/82 backdrop-blur-[2px] border-emerald-100/90 hover:border-emerald-300',
    accentRing: 'border-emerald-600 bg-emerald-50/95 ring-2 ring-emerald-300/80'
  },
  {
    id: 'lucky',
    label: '暖陽招財',
    emoji: '🐱',
    cardClass: 'bg-gradient-to-br from-amber-50/95 via-[#fffdf7] to-orange-50/85 border-amber-200/80',
    cellClass: 'bg-white/82 backdrop-blur-[2px] border-amber-100/90 hover:border-amber-300',
    accentRing: 'border-amber-500 bg-amber-50/95 ring-2 ring-amber-300/80'
  },
  {
    id: 'ocean',
    label: '蔚藍海洋',
    emoji: '🌊',
    cardClass: 'bg-gradient-to-br from-cyan-50 via-sky-50/70 to-blue-100/75 border-cyan-200/85',
    cellClass: 'bg-white/80 backdrop-blur-[2px] border-cyan-100/90 hover:border-cyan-300',
    accentRing: 'border-cyan-600 bg-cyan-50/95 ring-2 ring-cyan-300/80'
  },
  {
    id: 'starry',
    label: '星空夜語',
    emoji: '🌙',
    cardClass: 'bg-gradient-to-br from-indigo-50/95 via-violet-50/75 to-purple-100/70 border-indigo-200/85',
    cellClass: 'bg-white/82 backdrop-blur-[2px] border-indigo-100/90 hover:border-indigo-300',
    accentRing: 'border-indigo-600 bg-indigo-50/95 ring-2 ring-indigo-300/80'
  },
  {
    id: 'berry',
    label: '莓果奶昔',
    emoji: '🍓',
    cardClass: 'bg-gradient-to-br from-pink-50/95 via-orange-50/55 to-rose-100/70 border-rose-200/85',
    cellClass: 'bg-white/82 backdrop-blur-[2px] border-rose-100/90 hover:border-rose-300',
    accentRing: 'border-pink-600 bg-pink-50/95 ring-2 ring-pink-300/80'
  },
  {
    id: 'panda',
    label: '療癒竹林',
    emoji: '🐼',
    cardClass: 'bg-gradient-to-br from-lime-50/90 via-[#fcfff8] to-emerald-50/85 border-lime-200/85',
    cellClass: 'bg-white/82 backdrop-blur-[2px] border-lime-100/90 hover:border-lime-300',
    accentRing: 'border-lime-600 bg-lime-50/95 ring-2 ring-lime-300/80'
  },
  {
    id: 'plain',
    label: '極簡純白',
    emoji: '⬜',
    cardClass: 'bg-white border-slate-200/80',
    cellClass: 'bg-white border-slate-100 hover:border-slate-300',
    accentRing: 'border-[#1e3a5f] bg-blue-50/60 ring-2 ring-[#1e3a5f]/25'
  }
];

export const CUSTOM_THEME_META = {
  id: 'custom' as const,
  label: '我的照片',
  emoji: '🖼️',
  cardClass: 'bg-slate-100 border-slate-200/90',
  cellClass: 'bg-white/78 backdrop-blur-[3px] border-white/70 hover:border-blue-300',
  accentRing: 'border-[#1e3a5f] bg-white/95 ring-2 ring-blue-300/90'
};

export function getCalendarTheme(id: CalendarThemeId) {
  if (id === 'custom') return CUSTOM_THEME_META;
  return CALENDAR_THEMES.find((t) => t.id === id) ?? CALENDAR_THEMES[0];
}

interface CalendarBackdropProps {
  theme: CalendarThemeId;
  customBgUrl?: string | null;
  customBgOverlay?: number; // 0.15 ~ 0.75（白色柔霧遮罩，越低照片越鮮明）
}

/**
 * 純離線 SVG 可愛／舒爽月曆背景插畫 ＋ 自訂相簿照片背景
 */
export function CalendarBackdrop({
  theme,
  customBgUrl,
  customBgOverlay = 0.32
}: CalendarBackdropProps) {
  if (theme === 'custom' && customBgUrl) {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <img
          src={customBgUrl}
          alt="自訂月曆背景"
          className="h-full w-full object-cover"
        />
        <div
          className="absolute inset-0 transition-opacity duration-200"
          style={{ backgroundColor: `rgba(255, 255, 255, ${customBgOverlay})` }}
        />
      </div>
    );
  }

  if (theme === 'plain') return null;

  if (theme === 'sky') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-amber-200/40 blur-xl" />
        <svg className="animate-float-slow absolute right-4 top-2 h-22 w-40 opacity-65" viewBox="0 0 180 90" fill="none">
          <circle cx="148" cy="24" r="14" fill="#fde047" opacity="0.9" />
          <path
            d="M38 66h96c14 0 25-10 25-23 0-12-9-21-21-22-4-12-16-20-30-20-16 0-29 11-32 26-2-.5-4-.8-6-.8-14 0-25 10-25 22.8 0 10 8 17-7 17z"
            fill="#bae6fd"
          />
        </svg>
        <svg
          className="animate-wave-sway absolute -left-4 bottom-5 h-16 w-36 opacity-50"
          viewBox="0 0 160 80"
          fill="none"
        >
          <path
            d="M24 60h102c12 0 21-8 21-19 0-10-8-18-18-19-4-10-14-17-26-17-14 0-25 9-28 22-11 0-20 8-20 18 0 8-10 15-31 15z"
            fill="#93c5fd"
          />
        </svg>
        <svg className="animate-twinkle absolute left-10 top-14 h-7 w-7 opacity-60" viewBox="0 0 40 40" fill="none">
          <path d="M20 4l3 13 13 3-13 3-3 13-3-13-13-3 13-3 3-13z" fill="#38bdf8" />
        </svg>
      </div>
    );
  }

  if (theme === 'sakura') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -left-10 -top-10 h-36 w-36 rounded-full bg-pink-200/40 blur-2xl" />
        <div className="absolute -bottom-10 -right-8 h-40 w-40 rounded-full bg-rose-200/35 blur-2xl" />
        <svg className="animate-float-slow absolute right-4 top-3 h-18 w-18 opacity-60" viewBox="0 0 64 64" fill="none">
          <path
            d="M32 8c5 9 5 17 0 24-5-7-5-15 0-24zM56 32c-9 5-17 5-24 0 7-5 15-5 24 0zM32 56c-5-9-5-17 0-24 5 7 5 15 0 24zM8 32c9-5 17-5 24 0-7 5-15 5-24 0z"
            fill="#f9a8d4"
          />
          <circle cx="32" cy="32" r="5" fill="#fb7185" />
        </svg>
        <svg className="animate-twinkle absolute left-8 top-12 h-8 w-8 opacity-55" viewBox="0 0 40 40" fill="none">
          <path d="M20 5c8 5 10 15 4 22-6 5-15 1-15-7 0-7 5-11 11-15z" fill="#f472b6" />
        </svg>
        <svg
          className="animate-float-slow absolute left-6 bottom-6 h-12 w-12 opacity-50"
          style={{ animationDelay: '1.8s' }}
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
        <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-teal-200/35 blur-2xl" />
        <div className="absolute -bottom-10 -left-8 h-36 w-36 rounded-full bg-emerald-200/35 blur-2xl" />
        <svg className="animate-float-slow absolute right-4 top-2 h-22 w-26 opacity-55" viewBox="0 0 100 80" fill="none">
          <path d="M15 68C32 30 62 12 88 12c-2 28-18 52-52 56-8 1-15 0-21 0z" fill="#6ee7b7" />
          <path d="M18 65C40 44 62 28 84 15" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="38" cy="30" r="4" fill="#a7f3d0" />
        </svg>
        <svg
          className="animate-wave-sway absolute left-4 bottom-5 h-16 w-18 opacity-45"
          viewBox="0 0 80 70"
          fill="none"
        >
          <path d="M10 15c26 0 48 16 56 44-24 2-46-12-56-44z" fill="#5eead4" />
        </svg>
      </div>
    );
  }

  if (theme === 'lucky') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -right-6 -top-6 h-36 w-36 rounded-full bg-amber-200/45 blur-2xl" />
        <div className="absolute -bottom-10 -left-6 h-36 w-36 rounded-full bg-orange-200/35 blur-2xl" />
        <svg className="animate-float-slow absolute right-3 top-2 h-22 w-22 opacity-55" viewBox="0 0 96 96" fill="none">
          <path d="M24 38L18 16l18 12M72 38l6-22-18 12" fill="#fed7aa" stroke="#f59e0b" strokeWidth="2.5" strokeLinejoin="round" />
          <ellipse cx="48" cy="52" rx="28" ry="24" fill="#fffbeb" stroke="#f59e0b" strokeWidth="2.5" />
          <circle cx="38" cy="49" r="3" fill="#78350f" />
          <circle cx="58" cy="49" r="3" fill="#78350f" />
          <circle cx="31" cy="55" r="3.5" fill="#fca5a5" opacity="0.7" />
          <circle cx="65" cy="55" r="3.5" fill="#fca5a5" opacity="0.7" />
          <path d="M44 56c2 2.5 6 2.5 8 0" stroke="#b45309" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="48" cy="73" r="6" fill="#fbbf24" stroke="#d97706" strokeWidth="2" />
        </svg>
        <svg className="animate-twinkle absolute left-6 bottom-8 h-10 w-10 opacity-55" viewBox="0 0 40 40" fill="none">
          <path d="M20 4l4 12 12 4-12 4-4 12-4-12-12-4 12-4 4-12z" fill="#fbbf24" />
        </svg>
      </div>
    );
  }

  if (theme === 'ocean') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -right-8 top-4 h-32 w-32 rounded-full bg-cyan-200/45 blur-2xl" />
        {/* 動態小波浪 */}
        <svg className="animate-wave-sway absolute -bottom-2 -left-4 h-24 w-[115%] opacity-45" viewBox="0 0 400 80" fill="none" preserveAspectRatio="none">
          <path d="M0 40 Q50 15 100 40 T200 40 T300 40 T400 40 L400 80 L0 80 Z" fill="#67e8f9" />
          <path d="M0 55 Q60 32 120 55 T240 55 T360 55 T420 55 L420 80 L0 80 Z" fill="#38bdf8" opacity="0.65" />
        </svg>
        {/* 漂浮泡泡 */}
        <svg className="animate-float-slow absolute right-6 top-4 h-20 w-20 opacity-60" viewBox="0 0 80 80" fill="none">
          <circle cx="52" cy="24" r="10" stroke="#06b6d4" strokeWidth="2.5" fill="#ecfeff" />
          <circle cx="28" cy="48" r="7" stroke="#0ea5e9" strokeWidth="2" fill="#e0f2fe" />
          <circle cx="58" cy="54" r="5" fill="#7dd3fc" />
        </svg>
      </div>
    );
  }

  if (theme === 'starry') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -right-8 -top-8 h-40 w-40 rounded-full bg-indigo-200/45 blur-2xl" />
        <div className="absolute -bottom-8 -left-8 h-36 w-36 rounded-full bg-purple-200/40 blur-2xl" />
        {/* 微笑彎彎月 */}
        <svg className="animate-float-slow absolute right-5 top-3 h-20 w-20 opacity-65" viewBox="0 0 80 80" fill="none">
          <path
            d="M52 14a26 26 0 1 0 14 48 22 22 0 1 1-14-48z"
            fill="#fcd34d"
            stroke="#f59e0b"
            strokeWidth="2"
          />
        </svg>
        {/* 閃爍小星星 */}
        <svg className="animate-twinkle absolute left-8 top-12 h-9 w-9 opacity-60" viewBox="0 0 40 40" fill="none">
          <path d="M20 4l4 12 12 4-12 4-4 12-4-12-12-4 12-4 4-12z" fill="#818cf8" />
        </svg>
        <svg
          className="animate-twinkle absolute right-14 bottom-10 h-7 w-7 opacity-55"
          style={{ animationDelay: '1.1s' }}
          viewBox="0 0 40 40"
          fill="none"
        >
          <path d="M20 4l4 12 12 4-12 4-4 12-4-12-12-4 12-4 4-12z" fill="#c084fc" />
        </svg>
      </div>
    );
  }

  if (theme === 'berry') {
    return (
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-rose-200/45 blur-2xl" />
        <div className="absolute -bottom-8 -left-6 h-36 w-36 rounded-full bg-orange-200/35 blur-2xl" />
        {/* 可愛手繪草莓 */}
        <svg className="animate-float-slow absolute right-5 top-3 h-20 w-20 opacity-55" viewBox="0 0 80 80" fill="none">
          <path d="M26 24c6-8 22-8 28 0" fill="#4ade80" />
          <path d="M40 16l6 10H34l6-10z" fill="#22c55e" />
          <path
            d="M22 30c0-6 8-8 18-8s18 2 18 8c0 16-10 34-18 34S22 46 22 30z"
            fill="#fb7185"
          />
          <circle cx="33" cy="36" r="1.8" fill="#fef08a" />
          <circle cx="46" cy="38" r="1.8" fill="#fef08a" />
          <circle cx="39" cy="48" r="1.8" fill="#fef08a" />
          <circle cx="45" cy="52" r="1.8" fill="#fef08a" />
        </svg>
        <svg className="animate-twinkle absolute left-6 bottom-8 h-9 w-9 opacity-50" viewBox="0 0 40 40" fill="none">
          <path d="M20 34C10 26 6 20 6 14a7 7 0 0 1 14-2 7 7 0 0 1 14 2c0 6-4 12-14 20z" fill="#fda4af" />
        </svg>
      </div>
    );
  }

  // panda: 療癒竹林小熊貓
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
      <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-lime-200/45 blur-2xl" />
      <div className="absolute -bottom-8 -left-8 h-36 w-36 rounded-full bg-emerald-200/35 blur-2xl" />
      {/* 角落探頭可愛小熊貓 */}
      <svg className="animate-float-slow absolute right-4 top-2 h-22 w-22 opacity-55" viewBox="0 0 96 96" fill="none">
        <circle cx="26" cy="28" r="10" fill="#334155" />
        <circle cx="70" cy="28" r="10" fill="#334155" />
        <ellipse cx="48" cy="52" rx="28" ry="24" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2.5" />
        <ellipse cx="37" cy="48" rx="7" ry="9" transform="rotate(-15 37 48)" fill="#334155" />
        <ellipse cx="59" cy="48" rx="7" ry="9" transform="rotate(15 59 48)" fill="#334155" />
        <circle cx="38" cy="46" r="2.2" fill="#ffffff" />
        <circle cx="58" cy="46" r="2.2" fill="#ffffff" />
        <ellipse cx="48" cy="56" rx="4" ry="2.8" fill="#334155" />
        <circle cx="29" cy="57" r="4" fill="#fda4af" opacity="0.65" />
        <circle cx="67" cy="57" r="4" fill="#fda4af" opacity="0.65" />
      </svg>
      {/* 竹葉 */}
      <svg className="animate-wave-sway absolute left-4 bottom-5 h-16 w-20 opacity-45" viewBox="0 0 80 70" fill="none">
        <path d="M12 60C28 34 50 18 72 16c-4 22-20 40-44 44h-16z" fill="#86efac" />
      </svg>
    </div>
  );
}
