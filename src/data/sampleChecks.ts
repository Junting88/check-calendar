import type { CheckRecord } from '../types';

function addDays(base: Date, offset: number): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getSampleChecks(): CheckRecord[] {
  const now = new Date();
  const isoNow = now.toISOString();

  return [
    {
      id: 'sample-1',
      type: 'payable',
      amount: 45000,
      checkNumber: 'BA8821041',
      bankCode: '007',
      bankName: '第一商業銀行 忠孝分行',
      payee: '宏達五金材料行',
      dueDate: addDays(now, -5),
      isRemitted: false,
      note: '對方尚未提示兌現，待累積金額後一併補匯甲存',
      createdAt: isoNow,
      updatedAt: isoNow
    },
    {
      id: 'sample-2',
      type: 'payable',
      amount: 68000,
      checkNumber: 'BA8821042',
      bankCode: '007',
      bankName: '第一商業銀行 忠孝分行',
      payee: '永誠物流股份有限公司',
      dueDate: addDays(now, -2),
      isRemitted: false,
      note: '甲存尚有餘額，暫不單獨匯款',
      createdAt: isoNow,
      updatedAt: isoNow
    },
    {
      id: 'sample-3',
      type: 'receivable',
      amount: 215000,
      checkNumber: 'CA3094128',
      bankCode: '808',
      bankName: '玉山商業銀行 營業部',
      payee: '昇陽建設有限公司',
      dueDate: addDays(now, 0),
      isRemitted: true,
      remittedDate: addDays(now, 0),
      note: '工程尾款票，今日已入帳',
      createdAt: isoNow,
      updatedAt: isoNow
    },
    {
      id: 'sample-4',
      type: 'payable',
      amount: 120000,
      checkNumber: 'BA8821048',
      bankCode: '008',
      bankName: '華南商業銀行 民生分行',
      payee: '盛豐鋼鐵股份有限公司',
      dueDate: addDays(now, 3),
      isRemitted: false,
      note: '12月份進料款',
      createdAt: isoNow,
      updatedAt: isoNow
    },
    {
      id: 'sample-5',
      type: 'receivable',
      amount: 185000,
      checkNumber: 'FA7720195',
      bankCode: '822',
      bankName: '中國信託商業銀行 敦南分行',
      payee: '大通貿易股份有限公司',
      dueDate: addDays(now, 6),
      isRemitted: false,
      note: '貨款期票',
      createdAt: isoNow,
      updatedAt: isoNow
    },
    {
      id: 'sample-6',
      type: 'payable',
      amount: 82500,
      checkNumber: 'BA8821055',
      bankCode: '007',
      bankName: '第一商業銀行 忠孝分行',
      payee: '長榮包裝材料行',
      dueDate: addDays(now, 12),
      isRemitted: false,
      createdAt: isoNow,
      updatedAt: isoNow
    },
    {
      id: 'sample-7',
      type: 'receivable',
      amount: 340000,
      checkNumber: 'GA5518023',
      bankCode: '013',
      bankName: '國泰世華商業銀行 松山分行',
      payee: '群益精密工業',
      dueDate: addDays(now, 19),
      isRemitted: false,
      note: '季度貨款支票',
      createdAt: isoNow,
      updatedAt: isoNow
    }
  ];
}
