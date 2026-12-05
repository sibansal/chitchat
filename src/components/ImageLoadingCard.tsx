import React, { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { chatsApi } from '../api/client';

export const ImageLoadingCard: React.FC = () => {
  const [progress, setProgress] = useState(8);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [liveSupported, setLiveSupported] = useState(false);
  const [isGrpc, setIsGrpc] = useState(false);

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
        if (typeof res.isGrpc === 'boolean') {
          setIsGrpc(res.isGrpc);
        }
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
        // Keep single compact ring when live preview is unavailable.
      }
    }, 450);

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
      <div className="w-56 sm:w-64 rounded-lg rounded-tl-none bg-[#202c33] p-1 shadow-sm relative wa-tail-in">
        <div className="relative rounded-md overflow-hidden bg-[#111b21] aspect-[4/3]">
          <img
            src={previewUrl}
            alt="Sending photo"
            className="w-full h-full object-cover transition-all duration-300"
            style={{ filter: `blur(${blurPx}px)`, transform: 'scale(1.04)' }}
          />
          {isGrpc ? (
            /* For gRPC live preview: only a centered semi-transparent circular loader */
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-12 h-12 rounded-full bg-[#0b141a]/40 backdrop-blur-[2px] flex items-center justify-center">
                <svg className="w-10 h-10 -rotate-90" viewBox="0 0 36 36">
                  <circle
                    cx="18"
                    cy="18"
                    r={radius}
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.22)"
                    strokeWidth="2.5"
                  />
                  <circle
                    cx="18"
                    cy="18"
                    r={radius}
                    fill="none"
                    stroke="rgba(0, 168, 132, 0.8)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                    className="transition-all duration-300"
                  />
                </svg>
              </div>
            </div>
          ) : (
            /* For non-gRPC HTTP preview: progress bar pinned to top of live blurred preview */
            <div className="absolute inset-x-0 top-0 p-2 bg-gradient-to-b from-[#0b141a]/90 via-[#0b141a]/65 to-transparent">
              <div className="flex items-center justify-between text-[11px] text-[#e9edef] mb-1">
                <span className="font-medium">Sending photo...</span>
                <span className="font-mono text-[10px] text-[#aebac1]">{progress}%</span>
              </div>
              <div className="h-1 w-full bg-[#2a3942] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#00a884] rounded-full transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-56 sm:w-64 rounded-lg rounded-tl-none bg-[#202c33] px-3 py-2.5 shadow-sm relative wa-tail-in border border-[#2a3942]/60">
      <div className="flex items-center gap-3">
        {/* Single compact WhatsApp-style circular progress ring synced with Image API */}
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
          <Camera className="w-3.5 h-3.5 text-[#00a884] absolute" />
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
