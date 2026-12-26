import { ExternalLink, Loader2, RefreshCw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useState } from 'react';

interface PhotoViewerModalProps {
  photoUrl?: string;
  title: string;
  loading?: boolean;
  errorMsg?: string;
  externalUrl?: string;
  onRetry?: () => void;
  onClose: () => void;
}

export function PhotoViewerModal({
  photoUrl,
  title,
  loading = false,
  errorMsg,
  externalUrl,
  onRetry,
  onClose
}: PhotoViewerModalProps) {
  const [zoom, setZoom] = useState(1);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="truncate text-sm font-medium text-slate-200">{title}</div>
        <div className="flex items-center gap-1.5">
          {photoUrl && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                className="rounded-lg bg-white/10 p-2 hover:bg-white/20"
                title="縮小"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="min-w-11 text-center text-xs tabular-nums text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="rounded-lg bg-white/10 p-2 hover:bg-white/20"
                title="放大"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded-lg bg-white/15 p-2 hover:bg-white/25"
            title="關閉"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
        className="flex flex-1 items-center justify-center overflow-auto p-4"
        onClick={(e) => e.stopPropagation()}
      >
        {loading ? (
          <div className="flex flex-col items-center gap-3 text-slate-200">
            <Loader2 className="h-9 w-9 animate-spin text-blue-400" />
            <p className="text-sm font-medium">正在從 Google 雲端硬碟載入原圖（並自動快取至本機）...</p>
          </div>
        ) : errorMsg ? (
          <div className="max-w-sm rounded-2xl bg-slate-900 p-5 text-center text-slate-200 ring-1 ring-white/10 space-y-3">
            <p className="text-xs leading-relaxed text-amber-300">{errorMsg}</p>
            <div className="flex flex-wrap justify-center gap-2">
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  重新載入原圖
                </button>
              )}
              {externalUrl && (
                <a
                  href={externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/20"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  改用外部瀏覽器開
                </a>
              )}
            </div>
          </div>
        ) : photoUrl ? (
          <img
            src={photoUrl}
            alt={title}
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
            className="max-h-full max-w-full rounded-lg shadow-2xl transition-transform duration-150"
          />
        ) : null}
      </div>
    </div>
  );
}
