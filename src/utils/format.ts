export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('zh-TW', {
    style: 'currency',
    currency: 'TWD',
    maximumFractionDigits: 0
  }).format(amount);
}

export function formatShortAmount(amount: number): string {
  if (amount >= 100000000) {
    return `${(amount / 100000000).toFixed(1).replace(/\.0$/, '')}億`;
  }
  if (amount >= 10000) {
    const wan = amount / 10000;
    return `${wan >= 100 ? Math.round(wan) : Number(wan.toFixed(1))}萬`;
  }
  return amount.toLocaleString('zh-TW');
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toRocYear(year: number): number {
  return year - 1911;
}

export function formatRocDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  return `民國 ${y - 1911}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
}

/**
 * 將台灣支票／存根常見的特殊月份寫法（「元月」「正月」「臘月」「壹月」「十二月」等）
 * 與中文數字正規化為阿拉伯數字，方便後續日期解析。
 */
export function normalizeTaiwanDateText(raw: string): string {
  let text = raw.trim();
  // 台灣習慣：元月／正月 = 1 月，臘月 = 12 月
  text = text
    .replace(/元\s*月/g, '1月')
    .replace(/正\s*月/g, '1月')
    .replace(/臘\s*月/g, '12月')
    .replace(/腊\s*月/g, '12月');

  // 處理常見中文月份（例如 十二月、拾壹月、壹月、九月）
  const cnMonthMap: Array<[RegExp, string]> = [
    [/(?:十二|拾貳|拾二)\s*月/g, '12月'],
    [/(?:十一|拾壹|拾一)\s*月/g, '11月'],
    [/(?:十|拾)\s*月/g, '10月'],
    [/(?:九|玖)\s*月/g, '9月'],
    [/(?:八|捌)\s*月/g, '8月'],
    [/(?:七|柒)\s*月/g, '7月'],
    [/(?:六|陸)\s*月/g, '6月'],
    [/(?:五|伍)\s*月/g, '5月'],
    [/(?:四|肆)\s*月/g, '4月'],
    [/(?:三|參)\s*月/g, '3月'],
    [/(?:二|貳)\s*月/g, '2月'],
    [/(?:一|壹)\s*月/g, '1月']
  ];
  for (const [pattern, rep] of cnMonthMap) {
    text = text.replace(pattern, rep);
  }
  return text;
}

/**
 * 將民國日期字串（例如 "115/12/31"、"116年元月9日"、"116.1.9"）轉換為西元 YYYY-MM-DD
 */
export function parseRocToIsoDate(input: string): string | null {
  const trimmed = normalizeTaiwanDateText(input);
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const match = trimmed.match(/(\d{2,4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!match) return null;
  let year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1911) {
    year += 1911;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * 台灣支票存根常簡寫到期日為「月/日」（例如 1/31、元月31日、2.15，未重複寫民國年份）。
 * 依參考開票日（或今日）自動推算正確西元年（若簡寫月日早於開票日，自動順延至隔年）。
 */
export function inferDueDateFromShortMonthDay(
  shortText: string,
  referenceIsoDate?: string
): string | null {
  const normalized = normalizeTaiwanDateText(shortText);
  const full = parseRocToIsoDate(normalized);
  if (full) return full;

  const match = normalized.match(/^(\d{1,2})\s*[/.月\-]\s*(\d{1,2})日?$/);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const ref = referenceIsoDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceIsoDate)
    ? referenceIsoDate
    : getTodayISO();
  const [refY, refM, refD] = ref.split('-').map(Number);

  let targetYear = refY;
  // 若存根到期月/日小於開票月/日（例如 12/26 開票、到期寫元月31日），自動順延到隔年
  if (month < refM || (month === refM && day < refD)) {
    targetYear = refY + 1;
  }

  return `${targetYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * 解析中文大寫金額（例如 "壹拾伍萬捌仟元整"）供防呆比對
 */
export function parseChineseAmount(text?: string): number | null {
  if (!text) return null;
  const cleaned = text.replace(/[新台幣NT$元圓整正\s,，]/g, '');
  if (!cleaned) return null;

  const digitMap: Record<string, number> = {
    零: 0, 〇: 0,
    壹: 1, 一: 1,
    貳: 2, 贰: 2, 二: 2, 兩: 2,
    參: 3, 叁: 3, 三: 3,
    肆: 4, 四: 4,
    伍: 5, 五: 5,
    陸: 6, 陆: 6, 六: 6,
    柒: 7, 七: 7,
    捌: 8, 八: 8,
    玖: 9, 九: 9
  };
  const unitMap: Record<string, number> = {
    拾: 10, 十: 10,
    佰: 100, 百: 100,
    仟: 1000, 千: 1000
  };
  const bigUnitMap: Record<string, number> = {
    萬: 10000, 万: 10000,
    億: 100000000, 亿: 100000000
  };

  let total = 0;
  let section = 0;
  let currentDigit = 0;
  let matchedAny = false;

  for (const ch of cleaned) {
    if (ch in digitMap) {
      currentDigit = digitMap[ch];
      matchedAny = true;
    } else if (ch in unitMap) {
      matchedAny = true;
      const val = currentDigit === 0 && section === 0 ? 1 : currentDigit;
      section += val * unitMap[ch];
      currentDigit = 0;
    } else if (ch in bigUnitMap) {
      matchedAny = true;
      section += currentDigit;
      if (section === 0) section = 1;
      total += section * bigUnitMap[ch];
      section = 0;
      currentDigit = 0;
    }
  }
  total += section + currentDigit;
  return matchedAny && total > 0 ? total : null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getMonthDaysGrid(year: number, monthIndex: number): Array<{ dateISO: string; inCurrentMonth: boolean; day: number }> {
  const firstDayOfMonth = new Date(year, monthIndex, 1);
  const startWeekday = firstDayOfMonth.getDay(); // 0 = Sunday
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIndex, 0).getDate();

  const cells: Array<{ dateISO: string; inCurrentMonth: boolean; day: number }> = [];

  // 前月補位
  for (let i = startWeekday - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(year, monthIndex - 1, d);
    cells.push({
      dateISO: `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      inCurrentMonth: false,
      day: d
    });
  }

  // 本月日期
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      dateISO: `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      inCurrentMonth: true,
      day: d
    });
  }

  // 下月補位（湊滿 35 或 42 格）
  const totalCells = cells.length <= 35 ? 35 : 42;
  let nextDay = 1;
  while (cells.length < totalCells) {
    const nextDate = new Date(year, monthIndex + 1, nextDay);
    cells.push({
      dateISO: `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(nextDay).padStart(2, '0')}`,
      inCurrentMonth: false,
      day: nextDay
    });
    nextDay++;
  }

  return cells;
}
