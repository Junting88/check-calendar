import { X, ZoomIn, ZoomOut } from 'lucide-react';
import { useState } from 'react';

interface PhotoViewerModalProps {
  photoUrl: string;
  title: string;
  onClose: () => void;
}

export function PhotoViewerModal({ photoUrl, title, onClose }: PhotoViewerModalProps) {
  const [zoom, setZoom] = useState(1);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="truncate text-sm font-medium text-slate-200">{title}</div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
            className="rounded-lg bg-white/10 p-2 hover:bg-white/20"
            title="縮小"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-12 text-center text-xs tabular-nums text-slate-300">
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
          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded-lg bg-white/10 p-2 hover:bg-white/20"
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
        <img
          src={photoUrl}
          alt={title}
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          className="max-h-full max-w-full rounded-lg shadow-2xl transition-transform duration-150"
        />
      </div>
    </div>
  );
}
