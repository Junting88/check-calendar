import { Building2, CheckCircle2, Circle, Edit3, ExternalLink, Image as ImageIcon, Trash2, User } from 'lucide-react';
import type { CheckRecord } from '../types';
import { formatCurrency, formatRocDate, getTodayISO } from '../utils/format';

interface CheckCardProps {
  check: CheckRecord;
  onToggleRemitted: (check: CheckRecord) => void;
  onEdit: (check: CheckRecord) => void;
  onDelete: (check: CheckRecord) => void;
  onViewPhoto: (photoUrl: string, title: string) => void;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
}

export function CheckCard({
  check,
  onToggleRemitted,
  onEdit,
  onDelete,
  onViewPhoto,
  selectable = false,
  selected = false,
  onToggleSelect
}: CheckCardProps) {
  const today = getTodayISO();
  const isPastDueUnremitted = !check.isRemitted && check.dueDate < today;
  const isReceivable = check.type === 'receivable';

  return (
    <div
      className={`group relative rounded-2xl border bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all ${
        selected
          ? 'border-blue-500 ring-2 ring-blue-100 bg-blue-50/20'
          : 'border-slate-200/80 hover:border-slate-300'
      }`}
    >
      <div className="flex items-start gap-3">
        {selectable && onToggleSelect && (
          <button
            type="button"
            onClick={() => onToggleSelect(check.id)}
            className="mt-1 shrink-0 text-slate-400 hover:text-blue-600 focus:outline-none"
            aria-label={selected ? '取消勾選' : '勾選此支票'}
          >
            {selected ? (
              <CheckCircle2 className="h-6 w-6 fill-blue-600 text-white" />
            ) : (
              <Circle className="h-6 w-6 text-slate-300" />
            )}
          </button>
        )}

        <div className="min-w-0 flex-1">
          {/* 頂部標籤列：票據類型、狀態、到期日 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  isReceivable
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80'
                    : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80'
                }`}
              >
                {isReceivable ? '應收' : '應付'}
              </span>

              {/* 狀態標籤：對已過期未匯款採用溫和低干擾標籤，絕不用刺眼紅警報 */}
              {check.isRemitted ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  {isReceivable ? '已入帳／匯款' : '已匯款'}
                </span>
              ) : isPastDueUnremitted ? (
                <span className="inline-flex items-center rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-600 ring-1 ring-stone-200">
                  已到期・待匯款
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-blue-50/80 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                  未匯款
                </span>
              )}

              {check.archivedYear && (
                <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700">
                  {check.archivedYear}歸檔
                </span>
              )}
            </div>

            <div className="text-right">
              <div
                className={`text-lg font-bold tracking-tight tabular-nums ${
                  check.isRemitted
                    ? 'text-slate-500'
                    : isReceivable
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                }`}
              >
                {formatCurrency(check.amount)}
              </div>
            </div>
          </div>

          {/* 收款人與銀行明細 */}
          <div className="mt-2.5 space-y-1 text-sm">
            <div className="flex items-center gap-1.5 font-medium text-slate-800">
              <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate">{check.payee || '未填寫收款人／對象'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {check.bankCode ? `[${check.bankCode}] ` : ''}
                {check.bankName || '未填寫銀行'}
              </span>
              <span className="font-mono text-slate-600">
                票號：{check.checkNumber || '—'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
              <span>
                到票日：<strong className="font-medium text-slate-700 tabular-nums">{check.dueDate}</strong>
                <span className="ml-1 text-slate-400">({formatRocDate(check.dueDate)})</span>
              </span>
              {check.isRemitted && check.remittedDate && (
                <span className="text-emerald-700">匯款日：{check.remittedDate}</span>
              )}
            </div>
          </div>

          {(check.note || check.remitBatchNote) && (
            <div className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
              {check.remitBatchNote && (
                <div className="font-medium text-blue-700">匯款備註：{check.remitBatchNote}</div>
              )}
              {check.note && <div>{check.note}</div>}
            </div>
          )}

          {/* 底部動作列 */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
            <div className="flex items-center gap-2">
              {check.photoDataUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    onViewPhoto(
                      check.photoDataUrl!,
                      `${check.bankName}｜票號 ${check.checkNumber}｜${formatCurrency(check.amount)}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-blue-600" />
                  查看支票照片
                </button>
              ) : check.driveFileUrl ? (
                <a
                  href={check.driveFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  雲端原圖
                </a>
              ) : (
                <span className="text-[11px] text-slate-400">無附照片</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {!selectable && (
                <button
                  type="button"
                  onClick={() => onToggleRemitted(check)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    check.isRemitted
                      ? 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  {check.isRemitted ? '改回未匯款' : '標記已匯款'}
                </button>
              )}
              <button
                type="button"
                onClick={() => onEdit(check)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="編輯支票"
              >
                <Edit3 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onDelete(check)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                title="刪除支票"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
