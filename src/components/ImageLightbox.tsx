import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, UserCheck, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ImageLightboxProps {
  src: string;
  alt?: string;
  onSetAsDp?: () => void;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  src,
  alt = 'Photo',
  onSetAsDp,
  onClose,
}) => {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [dpSavedNotice, setDpSavedNotice] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === '+' || e.key === '=') setScale((s) => Math.min(4, Number((s + 0.5).toFixed(2))));
      if (e.key === '-') setScale((s) => Math.max(1, Number((s - 0.5).toFixed(2))));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (scale === 1) {
      setOffset({ x: 0, y: 0 });
    }
  }, [scale]);

  function zoomIn() {
    setScale((s) => Math.min(4, Number((s + 0.5).toFixed(2))));
  }

  function zoomOut() {
    setScale((s) => Math.max(1, Number((s - 0.5).toFixed(2))));
  }

  function resetZoom() {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (scale <= 1) return;
    setDragging(true);
    setDragStart({ x: e.clientX - offset.x, y: e.clientY - offset.y });
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging || scale <= 1) return;
    setOffset({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
  }

  function handlePointerUp() {
    setDragging(false);
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    e.preventDefault();
    if (e.deltaY < 0) zoomIn();
    else zoomOut();
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0b141a]/95 backdrop-blur-md flex flex-col"
      onClick={onClose}
    >
      <div
        className="px-4 py-3 flex items-center justify-between gap-2 bg-[#111b21] border-b border-[#2a3942] z-10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={zoomOut}
            disabled={scale <= 1}
            className="p-2 rounded-full bg-[#202c33] hover:bg-[#2a3942] text-[#e9edef] disabled:opacity-40"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="px-2.5 py-1 rounded-lg bg-[#202c33] border border-[#2a3942] text-xs font-mono text-[#e9edef] min-w-14 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            disabled={scale >= 4}
            className="p-2 rounded-full bg-[#202c33] hover:bg-[#2a3942] text-[#e9edef] disabled:opacity-40"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          {scale > 1 && (
            <button
              type="button"
              onClick={resetZoom}
              className="p-2 rounded-full bg-[#202c33] hover:bg-[#2a3942] text-[#e9edef]"
              aria-label="Reset zoom"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onSetAsDp && (
            <button
              type="button"
              onClick={() => {
                onSetAsDp();
                setDpSavedNotice(true);
                window.setTimeout(() => setDpSavedNotice(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#00a884] hover:bg-[#029070] text-xs font-semibold text-[#111b21] transition"
            >
              <UserCheck className="w-3.5 h-3.5" />
              {dpSavedNotice ? 'Saved as DP' : 'Use as DP'}
            </button>
          )}
          <a
            href={src}
            download={`photo-${Date.now()}.png`}
            className="p-2 rounded-full bg-[#202c33] hover:bg-[#2a3942] text-[#e9edef]"
            aria-label="Download photo"
          >
            <Download className="w-4 h-4" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-[#202c33] hover:bg-rose-600 text-[#e9edef] transition"
            aria-label="Close photo"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        className="flex-1 overflow-hidden flex items-center justify-center p-4 touch-none select-none"
        onClick={(e) => e.stopPropagation()}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          onClick={() => setScale((s) => (s > 1 ? 1 : 2))}
          className={`max-h-[85dvh] max-w-full rounded-xl object-contain transition-transform duration-150 ${
            scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
          }`}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          }}
        />
      </div>
    </div>
  );
};
