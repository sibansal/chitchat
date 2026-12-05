import React, { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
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
        // Keep compact animated ring when live preview is unavailable.
      }
    }, 750);

    return () => {
      active = false;
      window.clearInterval(fallbackTimer);
      window.clearInterval(pollTimer);
    };
  }, [liveSupported]);

  const blurPx = previewUrl ? Math.max(2, Math.round(14 - (progress / 100) * 12)) : 0;
  const radius = 15;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (progress / 100) * circumference;

  if (previewUrl) {
    return (
      <div className="w-52 sm:w-56 rounded-lg rounded-tl-none bg-[#202c33] p-1 shadow-sm relative wa-tail-in">
        <div className="relative rounded-md overflow-hidden bg-[#111b21] aspect-[4/3]">
          <img
            src={previewUrl}
            alt="Sending photo"
            className="w-full h-full object-cover transition-all duration-300"
            style={{ filter: `blur(${blurPx}px)`, transform: 'scale(1.04)' }}
          />
          <div className="absolute inset-0 flex items-center justify-center bg-[#0b141a]/30">
            <div className="relative w-11 h-11 rounded-full bg-[#0b141a]/80 flex items-center justify-center shadow">
              <svg className="w-11 h-11 -rotate-90" viewBox="0 0 36 36">
                <circle
                  cx="18"
                  cy="18"
                  r={radius}
                  fill="none"
                  stroke="#2a3942"
                  strokeWidth="2.5"
                />
                <circle
                  cx="18"
                  cy="18"
                  r={radius}
                  fill="none"
                  stroke="#00a884"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-300"
                />
              </svg>
              <span className="absolute text-[10px] font-mono font-semibold text-[#e9edef]">
                {progress}%
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-56 sm:w-64 rounded-lg rounded-tl-none bg-[#202c33] px-3 py-2.5 shadow-sm relative wa-tail-in border border-[#2a3942]/60">
      <div className="flex items-center gap-3">
        {/* Compact WhatsApp-style circular loader ring */}
        <div className="relative w-9 h-9 shrink-0 flex items-center justify-center">
          <svg className="w-9 h-9 -rotate-90" viewBox="0 0 36 36">
            <circle
              cx="18"
              cy="18"
              r={radius}
              fill="none"
              stroke="#2a3942"
              strokeWidth="2.5"
            />
            <circle
              cx="18"
              cy="18"
              r={radius}
              fill="none"
              stroke="#00a884"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-300"
            />
          </svg>
          <svg
            className="absolute inset-0 w-9 h-9 animate-spin text-[#00a884]/45"
            viewBox="0 0 36 36"
          >
            <circle
              cx="18"
              cy="18"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="16 80"
            />
          </svg>
          <Camera className="w-3.5 h-3.5 text-[#00a884] relative z-10" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs text-[#e9edef] mb-1.5">
            <span className="font-medium truncate">Sending photo...</span>
            <span className="font-mono text-[10px] text-[#8696a0] shrink-0">{progress}%</span>
          </div>
          <div className="h-1 w-full bg-[#111b21] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#00a884] rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
