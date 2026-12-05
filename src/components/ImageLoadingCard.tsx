import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { chatsApi } from '../api/client';

interface ImageLoadingCardProps {
  prompt: string;
  configId?: string;
}

export const ImageLoadingCard: React.FC<ImageLoadingCardProps> = ({ prompt, configId }) => {
  const [progress, setProgress] = useState(8);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [liveSupported, setLiveSupported] = useState(false);

  useEffect(() => {
    let active = true;

    const fallbackTimer = window.setInterval(() => {
      setProgress((prev) => {
        if (liveSupported) return prev;
        const next = prev + (94 - prev) * 0.08;
        return Math.min(94, Math.round(next));
      });
    }, 400);

    const pollTimer = window.setInterval(async () => {
      try {
        const res = await chatsApi.getImageProgress(configId);
        if (!active) return;
        if (res.supported) {
          setLiveSupported(true);
          if (res.progress > 0) {
            setProgress(Math.max(4, Math.min(98, res.progress)));
          }
          if (res.previewDataUrl) {
            setPreviewUrl(res.previewDataUrl);
          }
        }
      } catch {
        // Keep simple GIF fallback when progress endpoint is unsupported.
      }
    }, 750);

    return () => {
      active = false;
      window.clearInterval(fallbackTimer);
      window.clearInterval(pollTimer);
    };
  }, [configId, liveSupported]);

  // Smoothly reduce blur as real progress approaches 100%.
  const blurPx = previewUrl ? Math.max(2, Math.round(14 - (progress / 100) * 12)) : 0;

  return (
    <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-800 p-3 shadow-lg">
      <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800 aspect-[16/10] flex items-center justify-center">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="Generating preview"
            className="w-full h-full object-cover transition-all duration-300"
            style={{ filter: `blur(${blurPx}px)`, transform: 'scale(1.04)' }}
          />
        ) : (
          <img
            src="/loading-image.gif"
            alt="Loading image"
            className="w-40 h-24 object-contain"
          />
        )}

        <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent">
          <div className="flex items-center justify-between text-[11px] text-slate-200 mb-1.5">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ImageIcon className="w-3.5 h-3.5 text-fuchsia-400" />
              {previewUrl ? 'Live preview' : 'Creating image...'}
            </span>
            <span className="font-mono text-slate-300">{progress}%</span>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mt-2 text-[11px] text-slate-400 truncate">Prompt: {prompt}</div>
    </div>
  );
};
