import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  ImagePlus,
  Loader2,
  RotateCw,
  Sparkles,
  WifiOff,
  X
} from 'lucide-react';
import type { AppSettings, CheckRecord, CheckType, OcrResult } from '../types';
import { TAIWAN_BANKS, findBankByCode } from '../data/taiwanBanks';
import { compressCheckPhoto, rotateDataUrl90 } from '../utils/image';
import { formatBytes, formatRocDate, getTodayISO, parseRocToIsoDate } from '../utils/format';
import { recognizeCheckWithGemini, simulateCheckOcr } from '../services/geminiOcr';
import { formatNetworkError, isDeviceOnline } from '../services/syncEngine';
import { findDuplicateInExisting } from '../utils/checkValidation';

interface CheckFormModalProps {
  initialRecord?: CheckRecord | null;
  defaultDate?: string;
  isOnline: boolean;
  existingChecks: CheckRecord[];
  settings: AppSettings;
  onSave: (record: CheckRecord) => void;
  onSwitchToBatch?: () => void;
  onClose: () => void;
}

export function CheckFormModal({
  initialRecord,
  defaultDate,
  isOnline,
  existingChecks,
  settings,
  onSave,
  onSwitchToBatch,
  onClose
}: CheckFormModalProps) {
  const isEditing = Boolean(initialRecord);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const albumInputRef = useRef<HTMLInputElement>(null);

  const [type, setType] = useState<CheckType>(initialRecord?.type ?? 'payable');
  const [amountStr, setAmountStr] = useState<string>(
    initialRecord ? String(initialRecord.amount) : ''
  );
  const [checkNumber, setCheckNumber] = useState<string>(initialRecord?.checkNumber ?? '');
  const [bankCode, setBankCode] = useState<string>(initialRecord?.bankCode ?? '');
  const [bankName, setBankName] = useState<string>(initialRecord?.bankName ?? '');
  const [payee, setPayee] = useState<string>(initialRecord?.payee ?? '');
  const [dueDate, setDueDate] = useState<string>(
    initialRecord?.dueDate ?? defaultDate ?? getTodayISO()
  );
  const [rocQuickInput, setRocQuickInput] = useState<string>('');
  const [isRemitted, setIsRemitted] = useState<boolean>(initialRecord?.isRemitted ?? false);
  const [remittedDate, setRemittedDate] = useState<string>(
    initialRecord?.remittedDate ?? ''
  );
  const [note, setNote] = useState<string>(initialRecord?.note ?? '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(
    initialRecord?.photoDataUrl
  );

  const [compressionInfo, setCompressionInfo] = useState<string>('');
  const [ocrLoading, setOcrLoading] = useState<boolean>(false);
  const [ocrInfo, setOcrInfo] = useState<OcrResult | null>(null);
  const [multiDetectedCount, setMultiDetectedCount] = useState<number>(1);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // 嚴格重複支票號碼即時檢查（支援存根純數字 vs 正本帶字軌交叉比對，重複一律禁止寫入！）
  const duplicateCheck = findDuplicateInExisting(
    checkNumber,
    existingChecks,
    initialRecord?.id
  );

  async function runAiOcrOnCurrentPhoto(dataUrl: string) {
    if (!isDeviceOnline()) {
      setOcrInfo({
        confidenceNote:
          '目前無網路訊號：支票照片已壓縮並安全保存在本機！你可以直接對照上方原圖手動填入，或待有訊號後再點「編輯 → 重新 AI 辨識」。'
      });
      return;
    }
    if (!settings.geminiApiKey.trim()) {
      setOcrInfo({
        confidenceNote:
          '照片已匯入並置頂方便對照！目前尚未設定 Gemini API Key，你可直接對照上方照片填寫，或點「模擬 AI 辨識體驗」測試自動填表。'
      });
      return;
    }

    setOcrLoading(true);
    setErrorMsg('');
    setMultiDetectedCount(1);
    try {
      const { first, totalDetected } = await recognizeCheckWithGemini(dataUrl, settings.geminiApiKey);
      setMultiDetectedCount(totalDetected);
      applyOcrResult(first);
    } catch (err) {
      setErrorMsg(formatNetworkError(err));
    } finally {
      setOcrLoading(false);
    }
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setErrorMsg('');
    setOcrLoading(true);
    setOcrInfo(null);

    try {
      const compressed = await compressCheckPhoto(
        file,
        settings.photoMaxWidth || 1600,
        settings.photoQuality || 0.78
      );
      setPhotoDataUrl(compressed.dataUrl);
      setCompressionInfo(
        `照片已自動最佳化：${formatBytes(compressed.originalBytes)} → ${formatBytes(compressed.compressedBytes)}（${compressed.width}×${compressed.height}）`
      );
      setOcrLoading(false);
      await runAiOcrOnCurrentPhoto(compressed.dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '處理支票照片時發生錯誤');
      setOcrLoading(false);
    }
  }

  function applyOcrResult(result: OcrResult) {
    setOcrInfo(result);
    if (result.isStub && !isEditing) setType('payable');
    if (result.amount) setAmountStr(String(result.amount));
    if (result.checkNumber) setCheckNumber(result.checkNumber);
    if (result.bankCode) setBankCode(result.bankCode);
    if (result.bankName) setBankName(result.bankName);
    if (result.payee) setPayee(result.payee);
    if (result.dueDate) {
      setDueDate(result.dueDate);
    } else if (!isEditing) {
      // 沒辨識到「應到日期」時清空日期格，絕不默默假填今天造成誤判！
      setDueDate('');
    }
    if (result.issueDate && !note.trim()) {
      setNote(`開票日：${result.issueDate}`);
    }
  }

  async function handleRunSimulateOcr() {
    setOcrLoading(true);
    setErrorMsg('');
    try {
      const result = await simulateCheckOcr();
      applyOcrResult(result);
    } finally {
      setOcrLoading(false);
    }
  }

  function handleBankSelect(code: string) {
    setBankCode(code);
    const found = findBankByCode(code);
    if (found) {
      setBankName(found.name);
    }
  }

  function handleApplyRocDate() {
    const converted = parseRocToIsoDate(rocQuickInput);
    if (!converted) {
      setErrorMsg('民國日期格式無法辨識，請輸入例如 115/12/31 或 115-03-15');
      return;
    }
    setDueDate(converted);
    setRocQuickInput('');
    setErrorMsg('');
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (duplicateCheck) {
      setErrorMsg(
        `禁止重複寫入：支票號碼 ${duplicateCheck.checkNumber} 已存在（${duplicateCheck.bankName}，到期日 ${duplicateCheck.dueDate}，金額 $${duplicateCheck.amount.toLocaleString('zh-TW')}），請勿重複建檔！`
      );
      return;
    }
    const numericAmount = Number(amountStr.replace(/,/g, ''));
    if (!numericAmount || numericAmount <= 0) {
      setErrorMsg('請輸入正確的支票金額');
      return;
    }
    if (!dueDate) {
      setErrorMsg('請選擇到票日期');
      return;
    }
    if (!bankName.trim()) {
      setErrorMsg('請填寫或選擇銀行名稱');
      return;
    }

    const now = new Date().toISOString();
    const record: CheckRecord = {
      id: initialRecord?.id ?? `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type,
      amount: Math.round(numericAmount),
      checkNumber: checkNumber.trim().toUpperCase(),
      bankCode: bankCode.trim() || undefined,
      bankName: bankName.trim(),
      payee: payee.trim(),
      dueDate,
      isRemitted,
      remittedDate: isRemitted ? remittedDate || getTodayISO() : undefined,
      remitBatchNote: initialRecord?.remitBatchNote,
      note: note.trim() || undefined,
      photoDataUrl,
      // 若使用者更換了新照片，清除舊 driveFileId 以便下次同步上傳新照片
      driveFileId:
        photoDataUrl !== initialRecord?.photoDataUrl ? undefined : initialRecord?.driveFileId,
      driveFileUrl:
        photoDataUrl !== initialRecord?.photoDataUrl ? undefined : initialRecord?.driveFileUrl,
      archivedYear: initialRecord?.archivedYear,
      syncStatus: 'pending',
      createdAt: initialRecord?.createdAt ?? now,
      updatedAt: now
    };

    onSave(record);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-[2px] sm:items-center sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        {/* 頂部標題列 */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {isEditing ? '編輯支票資料' : '拍照匯入／新增支票'}
            </h2>
            <p className="text-xs text-slate-500">
              {isOnline
                ? '支援支票正本與支票存根 AI 辨識（自動區分開票日與應到日期）'
                : '離線模式：可照常拍照壓縮並存於本機，待恢復訊號再辨識或同步'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 新增模式時提供一鍵切換「📚 批次多張匯入」 */}
        {!isEditing && onSwitchToBatch && (
          <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2">
            <span className="rounded-lg bg-[#1e3a5f] px-3 py-1 text-xs font-bold text-white shadow-2xs">
              單張拍照／手動
            </span>
            <button
              type="button"
              onClick={onSwitchToBatch}
              className="rounded-lg px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
            >
              📚 批次多張匯入（多張照片／多聯存根）
            </button>
          </div>
        )}

        {/* 內容可滾動區 */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!isOnline && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                目前無網路訊號：拍照與存檔完全正常（資料與照片皆安全存於手機本機），AI 辨識與雲端同步會等恢復訊號後再進行。
              </span>
            </div>
          )}

          {/* 拍照／相簿匯入區塊 */}
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFileSelected(e.target.files?.[0])}
            />
            <input
              ref={albumInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFileSelected(e.target.files?.[0])}
            />

            {photoDataUrl ? (
              <div className="space-y-2.5">
                <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
                  <img
                    src={photoDataUrl}
                    alt="支票原圖對照"
                    className="max-h-52 w-full object-contain"
                  />
                  {ocrLoading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/65 text-white">
                      <Loader2 className="h-7 w-7 animate-spin text-blue-400" />
                      <span className="mt-2 text-xs font-medium">正在壓縮並辨識支票內容...</span>
                    </div>
                  )}
                </div>
                {compressionInfo && (
                  <p className="text-[11px] text-slate-500">{compressionInfo}</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    重拍支票
                  </button>
                  <button
                    type="button"
                    onClick={() => albumInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    更換相簿照片
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!photoDataUrl) return;
                      const rotated = await rotateDataUrl90(photoDataUrl, settings.photoQuality || 0.8);
                      setPhotoDataUrl(rotated);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    旋轉 90°
                  </button>
                  {settings.geminiApiKey.trim() ? (
                    <button
                      type="button"
                      disabled={ocrLoading || !isOnline}
                      onClick={() => runAiOcrOnCurrentPhoto(photoDataUrl)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-40"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {isOnline ? '重新 AI 辨識此照片' : '無訊號（待連線辨識）'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRunSimulateOcr}
                      disabled={ocrLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      模擬 AI 辨識體驗
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center py-2 text-center">
                <div className="flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#1e3a5f] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#162d4b]"
                  >
                    <Camera className="h-4 w-4" />
                    拍張支票照自動匯入
                  </button>
                  <button
                    type="button"
                    onClick={() => albumInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <ImagePlus className="h-4 w-4" />
                    從相簿選擇
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {settings.geminiApiKey.trim()
                    ? isOnline
                      ? '已連結 Gemini AI：拍照後自動辨識金額、票號、銀行、收款人與民國到期日'
                      : '離線狀態下可先拍照留存於本機，待恢復網路後隨時一鍵補辨識'
                    : '未設定 API Key 也可先拍照留存原圖，並於下方核對輸入'}
                </p>
                {!settings.geminiApiKey.trim() && (
                  <button
                    type="button"
                    onClick={handleRunSimulateOcr}
                    disabled={ocrLoading}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    直接模擬拍照辨識填表體驗
                  </button>
                )}
              </div>
            )}
          </div>

          {/* AI 辨識結果、缺應到日期防呆、多張存根提醒 */}
          {multiDetectedCount > 1 && onSwitchToBatch && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              <span>
                偵測到此照片內共有 <strong>{multiDetectedCount} 張</strong> 支票／存根！目前先帶入第 1 張。
              </span>
              <button
                type="button"
                onClick={onSwitchToBatch}
                className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1 font-bold text-white hover:bg-blue-700"
              >
                改用批次匯入
              </button>
            </div>
          )}
          {ocrInfo?.dueDateMissingWarning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>{ocrInfo.dueDateMissingWarning}</div>
            </div>
          )}
          {ocrInfo?.amountMismatchWarning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>{ocrInfo.amountMismatchWarning}</div>
            </div>
          )}
          {ocrInfo?.confidenceNote && !ocrInfo.amountMismatchWarning && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800">
              <div className="font-medium">辨識提示</div>
              <div className="mt-0.5">{ocrInfo.confidenceNote}</div>
              {(ocrInfo.amountChinese || ocrInfo.rawRocDate || ocrInfo.issueDate) && (
                <div className="mt-1 flex flex-wrap gap-x-3 text-blue-700">
                  {ocrInfo.amountChinese && <span>大寫：{ocrInfo.amountChinese}</span>}
                  {ocrInfo.rawRocDate && <span>到期民國日：{ocrInfo.rawRocDate}</span>}
                  {ocrInfo.issueDate && <span>開票日：{ocrInfo.issueDate}</span>}
                </div>
              )}
            </div>
          )}

          {/* 嚴格重複支票防呆警告（禁止寫入！） */}
          {duplicateCheck && (
            <div className="flex items-start gap-2.5 rounded-xl border-2 border-rose-400 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                🚫 <strong>重複支票號碼（已鎖定禁止寫入）</strong>：系統中已有票號{' '}
                <strong className="font-mono">{duplicateCheck.checkNumber}</strong>（
                {duplicateCheck.bankName}，到期日 {duplicateCheck.dueDate}，金額 $
                {duplicateCheck.amount.toLocaleString('zh-TW')}）。請確認是否重複拍到同張支票或存根！
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* 票據類型切換（應收 vs 應付） */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">
              票據類型 *
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setType('payable')}
                className={`rounded-xl border py-2.5 text-sm font-semibold transition-all ${
                  type === 'payable'
                    ? 'border-amber-500 bg-amber-50 text-amber-800 shadow-xs'
                    : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                }`}
              >
                應付支票（我開出去）
              </button>
              <button
                type="button"
                onClick={() => setType('receivable')}
                className={`rounded-xl border py-2.5 text-sm font-semibold transition-all ${
                  type === 'receivable'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800 shadow-xs'
                    : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                }`}
              >
                應收支票（別人開給我）
              </button>
            </div>
          </div>

          {/* 金額與到票日期 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                支票金額（NT$）*
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                required
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="例如：150000"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-bold tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                到票日期（應到日期）*{' '}
                <span className="font-normal text-slate-400">
                  {dueDate ? `(${formatRocDate(dueDate)})` : '(尚未填寫)'}
                </span>
              </label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 ${
                  !dueDate
                    ? 'border-amber-500 bg-amber-50 text-amber-900 focus:border-amber-600 focus:ring-amber-100'
                    : 'border-slate-300 text-slate-900 focus:border-blue-500 focus:ring-blue-100'
                }`}
              />
            </div>
          </div>

          {/* 民國年快轉小工具 */}
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <span className="shrink-0 text-xs text-slate-500">民國日期快轉：</span>
            <input
              type="text"
              value={rocQuickInput}
              onChange={(e) => setRocQuickInput(e.target.value)}
              placeholder="輸入如 115/12/31"
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleApplyRocDate}
              className="shrink-0 rounded-lg bg-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-300"
            >
              套用
            </button>
          </div>

          {/* 支票號碼與銀行 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                支票號碼
              </label>
              <input
                type="text"
                value={checkNumber}
                onChange={(e) => setCheckNumber(e.target.value)}
                placeholder="例如：AA1234567"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm uppercase text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                快速選擇銀行代碼
              </label>
              <select
                value={bankCode}
                onChange={(e) => handleBankSelect(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="">-- 選擇台灣常用銀行 --</option>
                {TAIWAN_BANKS.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.code} {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                哪間銀行（可加註分行）*
              </label>
              <input
                type="text"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="例如：第一商業銀行 忠孝分行"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {type === 'payable' ? '收款人（廠商／對象）' : '付款對象／收款人'}
              </label>
              <input
                type="text"
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                placeholder="輸入公司名稱或姓名"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          {/* 匯款狀態 */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-800">
                  {type === 'payable' ? '已匯款至甲存／已結清' : '已入帳／已匯款'}
                </div>
                <div className="text-xs text-slate-500">
                  若對方尚未領款、打算日後累積一併匯款，請保持關閉即可
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !isRemitted;
                  setIsRemitted(next);
                  if (next && !remittedDate) setRemittedDate(getTodayISO());
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  isRemitted ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    isRemitted ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
            {isRemitted && (
              <div className="mt-3">
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  實際匯款／入帳日期
                </label>
                <input
                  type="date"
                  value={remittedDate}
                  onChange={(e) => setRemittedDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
                />
              </div>
            )}
          </div>

          {/* 備註 */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              備註（選填）
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：工程期款、禁止背書轉讓、貨單號..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </form>

        {/* 底部按鈕列 */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={Boolean(duplicateCheck)}
            onClick={handleSubmit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a5f] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#162d4b] disabled:cursor-not-allowed disabled:bg-rose-300"
          >
            <Check className="h-4 w-4" />
            {duplicateCheck ? '票號重複・禁止寫入' : isEditing ? '儲存修改' : '確認匯入支票'}
          </button>
        </div>
      </div>
    </div>
  );
}
