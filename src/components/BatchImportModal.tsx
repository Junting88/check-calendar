import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Camera,
  CheckCheck,
  Images,
  Layers,
  Loader2,
  Sparkles,
  Trash2,
  WifiOff,
  X,
  ZoomIn
} from 'lucide-react';
import type { AppSettings, CheckRecord, CheckType } from '../types';
import { TAIWAN_BANKS, findBankByCode } from '../data/taiwanBanks';
import { compressCheckPhoto } from '../utils/image';
import { formatRocDate } from '../utils/format';
import { recognizeChecksInPhotoWithGemini } from '../services/geminiOcr';
import { formatNetworkError, isDeviceOnline } from '../services/syncEngine';
import {
  findDuplicateInExisting,
  isSameCheckNumber,
  normalizeCheckNumber
} from '../utils/checkValidation';
import { PhotoViewerModal } from './PhotoViewerModal';

interface QueuedPhoto {
  id: string;
  dataUrl: string;
  fileName: string;
  status: 'queued' | 'processing' | 'done' | 'error';
  detectedCount?: number;
  errorText?: string;
}

interface BatchDraftItem {
  draftId: string;
  sourcePhotoUrl: string;
  type: CheckType;
  amountStr: string;
  checkNumber: string;
  bankCode: string;
  bankName: string;
  payee: string;
  dueDate: string;
  issueDate?: string;
  note: string;
  warning?: string;
  isStub?: boolean;
}

interface BatchImportModalProps {
  isOnline: boolean;
  existingChecks: CheckRecord[];
  settings: AppSettings;
  onSaveBulk: (records: CheckRecord[]) => Promise<void>;
  onSwitchToSingle: () => void;
  onClose: () => void;
}

export function BatchImportModal({
  isOnline,
  existingChecks,
  settings,
  onSaveBulk,
  onSwitchToSingle,
  onClose
}: BatchImportModalProps) {
  const albumMultiRef = useRef<HTMLInputElement>(null);
  const cameraSnapRef = useRef<HTMLInputElement>(null);

  const [defaultType, setDefaultType] = useState<CheckType>('payable');
  const [defaultBankCode, setDefaultBankCode] = useState<string>('');
  const [defaultBankName, setDefaultBankName] = useState<string>('');

  const [photos, setPhotos] = useState<QueuedPhoto[]>([]);
  const [drafts, setDrafts] = useState<BatchDraftItem[]>([]);
  const [running, setRunning] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string } | null>(null);

  // 即時嚴格比對每一筆的「系統重複」與「批次內重複」＋「同批相同金額防幻覺提醒」
  const draftDiagnostics = useMemo(() => {
    const dupMap = new Map<string, string>(); // draftId -> 禁止寫入原因
    const amountCounts = new Map<string, number>();

    for (const d of drafts) {
      const amt = d.amountStr.trim();
      if (amt && Number(amt) > 0) {
        amountCounts.set(amt, (amountCounts.get(amt) ?? 0) + 1);
      }
    }

    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      if (!normalizeCheckNumber(d.checkNumber)) continue;

      // 1. 與系統內既有支票（含存根純數字 vs 正本字軌）比對
      const existingDup = findDuplicateInExisting(d.checkNumber, existingChecks);
      if (existingDup) {
        dupMap.set(
          d.draftId,
          `與系統既有支票重複（票號 ${existingDup.checkNumber}｜${existingDup.bankName}｜到期 ${existingDup.dueDate}｜$${existingDup.amount.toLocaleString('zh-TW')}），禁止重複寫入！`
        );
        continue;
      }

      // 2. 與本批前面幾張自我重複比對（例如存根跟支票分開拍了兩張、或同張票重複選了兩次）
      for (let j = 0; j < i; j++) {
        if (isSameCheckNumber(drafts[j].checkNumber, d.checkNumber)) {
          dupMap.set(
            d.draftId,
            `與本批第 ${j + 1} 筆票號相同（${drafts[j].checkNumber}），疑似重複拍攝同張支票或存根，禁止重複寫入！`
          );
          break;
        }
      }
    }

    const sameAmountAlerts = new Set<string>();
    for (const d of drafts) {
      const amt = d.amountStr.trim();
      if (amt && (amountCounts.get(amt) ?? 0) >= 2) {
        sameAmountAlerts.add(d.draftId);
      }
    }

    return {
      dupMap,
      duplicateCount: dupMap.size,
      sameAmountAlerts
    };
  }, [drafts, existingChecks]);

  async function handleAddFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg('');
    const added: QueuedPhoto[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      try {
        const compressed = await compressCheckPhoto(
          f,
          settings.photoMaxWidth || 1600,
          settings.photoQuality || 0.78
        );
        added.push({
          id: `ph_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: compressed.dataUrl,
          fileName: f.name || `支票照片_${i + 1}`,
          status: 'queued'
        });
      } catch {
        // 略過無效圖檔
      }
    }

    if (added.length > 0) {
      setPhotos((prev) => [...prev, ...added]);
    }
  }

  function handleDefaultBankSelect(code: string) {
    setDefaultBankCode(code);
    const found = findBankByCode(code);
    if (found) setDefaultBankName(found.name);
  }

  async function handleStartBatchOcr() {
    if (photos.length === 0) return;
    if (!isDeviceOnline()) {
      setErrorMsg('目前無網路訊號，無法進行批次 AI 辨識。請待有訊號後再按開始辨識。');
      return;
    }
    if (!settings.geminiApiKey.trim()) {
      setErrorMsg('尚未設定 Gemini API Key，請先到「雲端與設定」填入 API Key。');
      return;
    }

    setRunning(true);
    setErrorMsg('');

    const targets = photos.filter((p) => p.status === 'queued' || p.status === 'error');
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      setProgressText(
        `正在逐張獨立 AI 辨識第 ${i + 1} / ${targets.length} 張（防金額幻覺＋自動合併未撕開支票與存根）...`
      );
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === target.id ? { ...p, status: 'processing', errorText: undefined } : p
        )
      );

      try {
        const results = await recognizeChecksInPhotoWithGemini(
          target.dataUrl,
          settings.geminiApiKey
        );

        const newDrafts: BatchDraftItem[] = results.map((r, idx) => {
          const warnParts: string[] = [];
          if (r.dueDateMissingWarning) warnParts.push(r.dueDateMissingWarning);
          if (r.amountMismatchWarning) warnParts.push(r.amountMismatchWarning);
          const resolvedBankName = r.bankName || defaultBankName.trim();
          const resolvedBankCode = r.bankCode || defaultBankCode;

          return {
            draftId: `dr_${Date.now()}_${i}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
            sourcePhotoUrl: target.dataUrl,
            type: r.isStub ? 'payable' : defaultType,
            amountStr: r.amount ? String(r.amount) : '',
            checkNumber: r.checkNumber ?? '',
            bankCode: resolvedBankCode,
            bankName: resolvedBankName,
            payee: r.payee ?? '',
            dueDate: r.dueDate ?? '',
            issueDate: r.issueDate,
            note: r.issueDate ? `開票日：${r.issueDate}` : '',
            warning: warnParts.length > 0 ? warnParts.join(' ') : undefined,
            isStub: r.isStub
          };
        });

        setDrafts((prev) => [...prev, ...newDrafts]);
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === target.id
              ? { ...p, status: 'done', detectedCount: results.length }
              : p
          )
        );
      } catch (err) {
        const msg = formatNetworkError(err);
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === target.id ? { ...p, status: 'error', errorText: msg } : p
          )
        );
      }
    }

    setRunning(false);
    setProgressText('');
  }

  function updateDraft(draftId: string, patch: Partial<BatchDraftItem>) {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        const next = { ...d, ...patch };
        if (patch.dueDate && next.warning?.includes('應到日期')) {
          next.warning = undefined;
        }
        return next;
      })
    );
  }

  function removeDraft(draftId: string) {
    setDrafts((prev) => prev.filter((d) => d.draftId !== draftId));
  }

  function removeAllDuplicates() {
    setDrafts((prev) => prev.filter((d) => !draftDiagnostics.dupMap.has(d.draftId)));
    setErrorMsg('');
  }

  async function handleSaveAll() {
    if (drafts.length === 0) return;

    // 硬性防呆 1：只要有任何重複票號，絕對不允許寫入！
    if (draftDiagnostics.duplicateCount > 0) {
      setErrorMsg(
        `禁止寫入：清單中有 ${draftDiagnostics.duplicateCount} 筆支票號碼重複（已標記紅框）。請先按「一鍵移除全部重複項」或修正票號後再匯入！`
      );
      return;
    }

    // 硬性防呆 2：缺應到日期、金額、銀行不得寫入
    const invalidIdx = drafts.findIndex(
      (d) => !d.dueDate || !Number(d.amountStr) || Number(d.amountStr) <= 0 || !d.bankName.trim()
    );
    if (invalidIdx !== -1) {
      const bad = drafts[invalidIdx];
      const missing: string[] = [];
      if (!bad.dueDate) missing.push('應到日期');
      if (!Number(bad.amountStr) || Number(bad.amountStr) <= 0) missing.push('金額');
      if (!bad.bankName.trim()) missing.push('銀行名稱');
      setErrorMsg(`第 ${invalidIdx + 1} 筆支票尚未補齊：${missing.join('、')}，請填妥後再一鍵匯入！`);
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const now = new Date().toISOString();
      const records: CheckRecord[] = drafts.map((d, idx) => ({
        id: `chk_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        type: d.type,
        amount: Math.round(Number(d.amountStr)),
        checkNumber: d.checkNumber.trim().toUpperCase(),
        bankCode: d.bankCode.trim() || undefined,
        bankName: d.bankName.trim(),
        payee: d.payee.trim(),
        dueDate: d.dueDate,
        isRemitted: false,
        note: d.note.trim() || undefined,
        photoDataUrl: d.sourcePhotoUrl,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now
      }));

      await onSaveBulk(records);
    } finally {
      setSaving(false);
    }
  }

  const queuedCount = photos.filter((p) => p.status === 'queued' || p.status === 'error').length;
  const hasDuplicates = draftDiagnostics.duplicateCount > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/65 backdrop-blur-[2px] sm:items-center sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        {/* 頂部標題 */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-[#1e3a5f]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">批次多張拍照／存根匯入</h2>
              <p className="text-[11px] text-slate-500">
                支援「元月＝1月」、未撕開支票＋存根自動合併、重複票號嚴格禁止寫入
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 模式切換膠囊 */}
        <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2">
          <button
            type="button"
            onClick={onSwitchToSingle}
            className="rounded-lg px-3 py-1 text-xs font-medium text-slate-500 hover:bg-white hover:text-slate-800"
          >
            單張拍照／手動
          </button>
          <span className="rounded-lg bg-[#1e3a5f] px-3 py-1 text-xs font-bold text-white shadow-2xs">
            📚 批次多張匯入
          </span>
        </div>

        {/* 主滾動區 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!isOnline && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>目前無網路訊號：批次 AI 辨識需要網路連線，請待訊號恢復後使用。</span>
            </div>
          )}

          {/* 預設批次條件 */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-slate-700">
              這批支票／存根的預設欄位（拍同一本存根時填一次銀行即可自動套用全部）
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={defaultType}
                onChange={(e) => setDefaultType(e.target.value as CheckType)}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="payable">預設：應付支票（存根／開票）</option>
                <option value="receivable">預設：應收支票（收進來的票）</option>
              </select>

              <select
                value={defaultBankCode}
                onChange={(e) => handleDefaultBankSelect(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                <option value="">-- 預設銀行代碼（選填） --</option>
                {TAIWAN_BANKS.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.code} {b.name}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={defaultBankName}
                onChange={(e) => setDefaultBankName(e.target.value)}
                placeholder="預設銀行名稱（存根無印銀行時自動補上）"
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
              />
            </div>
          </div>

          {/* 多選相簿 / 連拍加入佇列 */}
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
            <input
              ref={albumMultiRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                handleAddFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={cameraSnapRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                handleAddFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={running}
                onClick={() => albumMultiRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a5f] px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#162d4b] disabled:opacity-40"
              >
                <Images className="h-4 w-4" />
                從相簿一次多選照片
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => cameraSnapRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Camera className="h-4 w-4 text-emerald-600" />
                連拍一張加入佇列
              </button>
            </div>

            {photos.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {photos.map((p) => (
                    <div
                      key={p.id}
                      className="relative h-20 w-20 overflow-hidden rounded-xl border border-slate-200 bg-slate-900"
                    >
                      <img src={p.dataUrl} alt={p.fileName} className="h-full w-full object-cover" />
                      <div className="absolute inset-x-0 bottom-0 bg-slate-900/75 px-1 py-0.5 text-center text-[10px] font-bold text-white">
                        {p.status === 'queued' && '待辨識'}
                        {p.status === 'processing' && '辨識中...'}
                        {p.status === 'done' && `✓ ${p.detectedCount ?? 1} 筆`}
                        {p.status === 'error' && '⚠ 失敗'}
                      </div>
                      {!running && p.status !== 'done' && (
                        <button
                          type="button"
                          onClick={() => setPhotos((prev) => prev.filter((x) => x.id !== p.id))}
                          className="absolute right-0.5 top-0.5 rounded-full bg-slate-900/70 p-0.5 text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {queuedCount > 0 && (
                  <button
                    type="button"
                    disabled={running || !isOnline}
                    onClick={handleStartBatchOcr}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-40"
                  >
                    {running ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {progressText || '正在辨識中...'}
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        開始 AI 批次辨識（{queuedCount} 張照片）
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 嚴格重複阻擋橫幅 */}
          {hasDuplicates && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-rose-400 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900">
              <div className="flex items-center gap-2">
                <Ban className="h-4 w-4 shrink-0 text-rose-600" />
                <span>
                  偵測到 <strong>{draftDiagnostics.duplicateCount} 筆</strong> 重複支票號碼，已禁止寫入！
                </span>
              </div>
              <button
                type="button"
                onClick={removeAllDuplicates}
                className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-bold text-white hover:bg-rose-700"
              >
                一鍵移除全部重複項
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* 辨識結果可編修核對清單 */}
          {drafts.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  辨識清單（共 {drafts.length} 張｜點左方縮圖可放大原圖核對金額）
                </span>
              </div>

              {drafts.map((d, index) => {
                const dupReason = draftDiagnostics.dupMap.get(d.draftId);
                const sameAmountAlert = draftDiagnostics.sameAmountAlerts.has(d.draftId);

                return (
                  <div
                    key={d.draftId}
                    className={`rounded-2xl border p-3 space-y-2.5 ${
                      dupReason
                        ? 'border-2 border-rose-400 bg-rose-50/50'
                        : !d.dueDate || d.warning || sameAmountAlert
                          ? 'border-amber-300 bg-amber-50/40'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhoto({
                              url: d.sourcePhotoUrl,
                              title: `第 ${index + 1} 筆原圖核對｜票號 ${d.checkNumber || '未填'}`
                            })
                          }
                          className="group relative h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-slate-300 bg-slate-900"
                          title="點擊放大檢視原圖核對金額與日期"
                        >
                          <img
                            src={d.sourcePhotoUrl}
                            alt="縮圖"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-slate-900/35 text-white opacity-80 group-hover:opacity-100">
                            <ZoomIn className="h-4 w-4" />
                          </span>
                        </button>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-800">
                            <span>第 {index + 1} 筆</span>
                            {d.isStub && (
                              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-700">
                                支票存根
                              </span>
                            )}
                            {dupReason && (
                              <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] text-white">
                                🚫 票號重複・禁止寫入
                              </span>
                            )}
                          </div>
                          {d.issueDate && (
                            <div className="text-[10px] text-slate-400">
                              偵測到開票日：{d.issueDate}（不會當成到期日）
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeDraft(d.draftId)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="移除此筆"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {dupReason && (
                      <div className="flex items-start gap-1.5 rounded-lg bg-rose-100 px-2.5 py-1.5 text-[11px] font-semibold text-rose-900">
                        <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                        <span>{dupReason}</span>
                      </div>
                    )}

                    {sameAmountAlert && !dupReason && (
                      <div className="flex items-start gap-1.5 rounded-lg bg-amber-100/80 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>
                          同批出現相同金額（${Number(d.amountStr).toLocaleString('zh-TW')}），請點左方縮圖放大確認原圖金額無誤！
                        </span>
                      </div>
                    )}

                    {d.warning && (
                      <div className="flex items-start gap-1.5 rounded-lg bg-amber-100/80 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>{d.warning}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <select
                        value={d.type}
                        onChange={(e) =>
                          updateDraft(d.draftId, { type: e.target.value as CheckType })
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800"
                      >
                        <option value="payable">應付支票</option>
                        <option value="receivable">應收支票</option>
                      </select>

                      <input
                        type="number"
                        inputMode="numeric"
                        value={d.amountStr}
                        onChange={(e) => updateDraft(d.draftId, { amountStr: e.target.value })}
                        placeholder="金額 *"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold tabular-nums text-slate-900"
                      />

                      <div className="col-span-2 sm:col-span-1">
                        <input
                          type="date"
                          value={d.dueDate}
                          onChange={(e) => updateDraft(d.draftId, { dueDate: e.target.value })}
                          className={`w-full rounded-lg border px-2 py-1.5 text-xs font-semibold ${
                            !d.dueDate
                              ? 'border-amber-500 bg-amber-50 text-amber-900'
                              : 'border-slate-300 bg-white text-slate-900'
                          }`}
                        />
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {d.dueDate ? `應到：${formatRocDate(d.dueDate)}` : '⚠ 請填寫應到日期 *'}
                        </div>
                      </div>

                      <input
                        type="text"
                        value={d.checkNumber}
                        onChange={(e) => updateDraft(d.draftId, { checkNumber: e.target.value })}
                        placeholder="支票號碼"
                        className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs uppercase ${
                          dupReason
                            ? 'border-rose-500 bg-rose-50 text-rose-900'
                            : 'border-slate-300 bg-white text-slate-900'
                        }`}
                      />

                      <input
                        type="text"
                        value={d.bankName}
                        onChange={(e) => updateDraft(d.draftId, { bankName: e.target.value })}
                        placeholder="銀行名稱 *"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />

                      <input
                        type="text"
                        value={d.payee}
                        onChange={(e) => updateDraft(d.draftId, { payee: e.target.value })}
                        placeholder="收款人／對象"
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部操作列 */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={drafts.length === 0 || running || saving || hasDuplicates}
            onClick={handleSaveAll}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a5f] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#162d4b] disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <CheckCheck className="h-4 w-4" />
            {hasDuplicates
              ? '請先移除重複票號'
              : saving
                ? '匯入中...'
                : `一鍵全部匯入（${drafts.length} 張）`}
          </button>
        </div>
      </div>

      {/* 點縮圖放大檢視原圖 */}
      {previewPhoto && (
        <PhotoViewerModal
          photoUrl={previewPhoto.url}
          title={previewPhoto.title}
          onClose={() => setPreviewPhoto(null)}
        />
      )}
    </div>
  );
}
