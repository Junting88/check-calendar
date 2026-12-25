import type { CheckRecord } from '../types';
import { formatRocDate } from '../utils/format';

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportChecksToCsv(checks: CheckRecord[], filenamePrefix = '支票明細'): void {
  const headers = [
    '票據類型',
    '到票日期(西元)',
    '到票日期(民國)',
    '金額',
    '支票號碼',
    '銀行代碼',
    '銀行名稱',
    '收款人/對象',
    '匯款狀態',
    '實際匯款日',
    '匯款備註',
    '一般備註',
    '雲端照片連結'
  ];

  const rows = checks
    .slice()
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((c) => [
      c.type === 'receivable' ? '應收票據' : '應付票據',
      c.dueDate,
      formatRocDate(c.dueDate),
      String(c.amount),
      c.checkNumber,
      c.bankCode ?? '',
      c.bankName,
      c.payee,
      c.isRemitted ? '已匯款' : '未匯款',
      c.remittedDate ?? '',
      c.remitBatchNote ?? '',
      c.note ?? '',
      c.driveFileUrl ?? ''
    ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows]
      .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
      .join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  link.href = url;
  link.download = `${filenamePrefix}_${stamp}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
