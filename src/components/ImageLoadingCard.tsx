import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { chatsApi } from '../api/client';

export const ImageLoadingCard: React.FC = () => {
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
        const res = await chatsApi.getImageProgress();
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
        // Keep simple GIF fallback when live preview is unavailable.
      }
    }, 750);

    return () => {
      active = false;
      window.clearInterval(fallbackTimer);
      window.clearInterval(pollTimer);
    };
  }, [liveSupported]);

  const blurPx = previewUrl ? Math.max(2, Math.round(14 - (progress / 100) * 12)) : 0;

  return (
    <div className="w-64 sm:w-72 rounded-xl rounded-tl-none bg-[#202c33] p-1.5 shadow relative wa-tail-in">
      <div className="relative rounded-lg overflow-hidden bg-[#111b21] aspect-[4/3] flex items-center justify-center">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="Sending photo"
            className="w-full h-full object-cover transition-all duration-300"
            style={{ filter: `blur(${blurPx}px)`, transform: 'scale(1.04)' }}
          />
        ) : (
          <img
            src="/loading-image.gif"
            alt="Sending photo"
            className="w-32 h-20 object-contain"
          />
        )}

        <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-[#0b141a]/95 via-[#0b141a]/75 to-transparent">
          <div className="flex items-center justify-between text-[11px] text-[#e9edef] mb-1.5">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ImageIcon className="w-3.5 h-3.5 text-[#00a884]" />
              Sending photo...
            </span>
            <span className="font-mono text-[#aebac1]">{progress}%</span>
          </div>
          <div className="h-1.5 w-full bg-[#2a3942] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#00a884] transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
