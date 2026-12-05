import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Wand2, Zap } from 'lucide-react';

interface InteractiveImageLoaderProps {
  prompt: string;
}

type VisualMode = 'constellation' | 'prism' | 'grid';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hue: number;
}

interface Ripple {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  hue: number;
}

const SPARK_ACTIONS = [
  { label: 'Stir Stardust', status: 'Swirling latent stardust across the canvas...' },
  { label: 'Focus Lens', status: 'Sharpening light edges and fine textures...' },
  { label: 'Color Surge', status: 'Blending warm highlights and deep shadows...' },
  { label: 'Dream Detail', status: 'Pulling extra details out of the noise...' },
];

export const InteractiveImageLoader: React.FC<InteractiveImageLoaderProps> = ({ prompt }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 240,
    y: 130,
    active: false,
  });
  const ripplesRef = useRef<Ripple[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const modeRef = useRef<VisualMode>('constellation');
  const surgeRef = useRef(0);

  const [visualMode, setVisualMode] = useState<VisualMode>('constellation');
  const [statusLine, setStatusLine] = useState('Move or click inside the canvas while Draw Things renders...');
  const [progress, setProgress] = useState(8);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [interactions, setInteractions] = useState(0);

  useEffect(() => {
    modeRef.current = visualMode;
  }, [visualMode]);

  useEffect(() => {
    const startTime = Date.now();
    const timer = window.setInterval(() => {
      const secs = (Date.now() - startTime) / 1000;
      setElapsedSec(Math.floor(secs));
      setProgress((prev) => {
        const next = prev + (95 - prev) * 0.045;
        return Math.min(95, Number(next.toFixed(1)));
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 520;
    const height = 260;
    canvas.width = width;
    canvas.height = height;

    if (particlesRef.current.length === 0) {
      particlesRef.current = Array.from({ length: 85 }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 1.1,
        vy: (Math.random() - 0.5) * 1.1,
        radius: 1.5 + Math.random() * 2.3,
        hue: 200 + Math.random() * 140,
      }));
    }

    let animId = 0;
    let tick = 0;

    const render = () => {
      tick += 0.03;
      ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
      ctx.fillRect(0, 0, width, height);

      const pointer = pointerRef.current;
      const mode = modeRef.current;
      const particles = particlesRef.current;

      if (surgeRef.current > 0) {
        surgeRef.current *= 0.94;
      }

      if (mode === 'grid') {
        const cols = 18;
        const rows = 9;
        const cellW = width / cols;
        const cellH = height / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cx = c * cellW + cellW / 2;
            const cy = r * cellH + cellH / 2;
            const dx = cx - pointer.x;
            const dy = cy - pointer.y;
            const dist = Math.hypot(dx, dy);
            const boost = pointer.active ? Math.max(0, 1 - dist / 150) : 0;
            const wave = 0.5 + 0.5 * Math.sin(tick * 2 + c * 0.4 + r * 0.4);
            const rad = 2 + wave * 2.5 + boost * 6 + surgeRef.current * 3;
            const hue = (tick * 40 + c * 15 + r * 12) % 360;
            ctx.beginPath();
            ctx.arc(cx, cy, rad, 0, Math.PI * 2);
            ctx.fillStyle = `hsla(${hue}, 85%, ${55 + boost * 25}%, ${0.35 + boost * 0.6})`;
            ctx.fill();
          }
        }
      } else if (mode === 'prism') {
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          const hue = (tick * 35 + i * 48) % 360;
          ctx.strokeStyle = `hsla(${hue}, 90%, 65%, 0.55)`;
          ctx.lineWidth = 2.4;
          for (let x = 0; x <= width; x += 10) {
            const pull = pointer.active
              ? Math.exp(-Math.pow((x - pointer.x) / 90, 2)) * (pointer.y - height / 2) * 0.55
              : 0;
            const y =
              height / 2 +
              Math.sin(x * 0.02 + tick * 1.8 + i * 0.7) * (28 + i * 6 + surgeRef.current * 14) +
              pull;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (pointer.active) {
          const dx = pointer.x - p.x;
          const dy = pointer.y - p.y;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist < 130) {
            const force = (1 - dist / 130) * 0.35;
            p.vx += (dx / dist) * force;
            p.vy += (dy / dist) * force;
          }
        }

        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx * (1 + surgeRef.current);
        p.y += p.vy * (1 + surgeRef.current);

        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;
        p.x = Math.max(0, Math.min(width, p.x));
        p.y = Math.max(0, Math.min(height, p.y));

        if (mode === 'constellation') {
          for (let j = i + 1; j < particles.length; j++) {
            const q = particles[j];
            const dist = Math.hypot(p.x - q.x, p.y - q.y);
            if (dist < 78) {
              ctx.beginPath();
              ctx.moveTo(p.x, p.y);
              ctx.lineTo(q.x, q.y);
              ctx.strokeStyle = `hsla(${p.hue}, 85%, 68%, ${(1 - dist / 78) * 0.42})`;
              ctx.lineWidth = 1;
              ctx.stroke();
            }
          }
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `hsla(${(p.hue + tick * 20) % 360}, 90%, 72%, 0.85)`;
        ctx.fill();
      }

      ripplesRef.current = ripplesRef.current.filter((r) => r.alpha > 0.03);
      for (const r of ripplesRef.current) {
        r.radius += 3.2;
        r.alpha *= 0.94;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `hsla(${r.hue}, 95%, 72%, ${r.alpha})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      animId = window.requestAnimationFrame(render);
    };

    animId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(animId);
  }, []);

  function spawnBurst(x: number, y: number) {
    const hue = Math.floor(Math.random() * 360);
    ripplesRef.current.push({ x, y, radius: 6, alpha: 0.95, hue });
    for (const p of particlesRef.current) {
      const dx = p.x - x;
      const dy = p.y - y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 160) {
        const push = (1 - dist / 160) * 5.2;
        p.vx += (dx / dist) * push;
        p.vy += (dy / dist) * push;
        p.hue = hue;
      }
    }
    surgeRef.current = 1.6;
    setInteractions((n) => n + 1);
    setProgress((prev) => Math.min(96, Number((prev + 1.5).toFixed(1))));
  }

  function updatePointer(clientX: number, clientY: number, canvas: HTMLCanvasElement) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    pointerRef.current = {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
      active: true,
    };
  }

  function handleCanvasMove(e: React.MouseEvent<HTMLCanvasElement>) {
    updatePointer(e.clientX, e.clientY, e.currentTarget);
  }

  function handleCanvasClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = e.currentTarget.width / rect.width;
    const scaleY = e.currentTarget.height / rect.height;
    spawnBurst((e.clientX - rect.left) * scaleX, (e.clientY - rect.top) * scaleY);
  }

  function handleTouchStart(e: React.TouchEvent<HTMLCanvasElement>) {
    const touch = e.touches[0];
    if (!touch) return;
    updatePointer(touch.clientX, touch.clientY, e.currentTarget);
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = e.currentTarget.width / rect.width;
    const scaleY = e.currentTarget.height / rect.height;
    spawnBurst((touch.clientX - rect.left) * scaleX, (touch.clientY - rect.top) * scaleY);
  }

  function handleTouchMove(e: React.TouchEvent<HTMLCanvasElement>) {
    const touch = e.touches[0];
    if (!touch) return;
    updatePointer(touch.clientX, touch.clientY, e.currentTarget);
  }

  function triggerSpark(action: { label: string; status: string }) {
    setStatusLine(action.status);
    spawnBurst(100 + Math.random() * 320, 60 + Math.random() * 140);
  }

  return (
    <div className="rounded-2xl bg-slate-950/90 border border-indigo-500/30 p-3.5 shadow-xl max-w-lg">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
          <Wand2 className="w-4 h-4 animate-pulse text-fuchsia-400" />
          <span>Creating Image via Draw Things</span>
        </div>
        <span className="text-[11px] font-mono text-slate-400">
          {progress}% • {elapsedSec}s
        </span>
      </div>

      <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950">
        <canvas
          ref={canvasRef}
          onMouseMove={handleCanvasMove}
          onMouseLeave={() => {
            pointerRef.current.active = false;
          }}
          onClick={handleCanvasClick}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={() => {
            pointerRef.current.active = false;
          }}
          className="w-full aspect-[2/1] block cursor-crosshair touch-none"
        />
        <div className="absolute top-2 left-2 right-2 flex flex-wrap items-center justify-between gap-1 pointer-events-none">
          <span className="px-2 py-0.5 rounded-md bg-slate-950/75 border border-slate-800 text-[10px] text-slate-300 backdrop-blur">
            Tap or drag ({interactions} sparks)
          </span>
          <div className="flex gap-1 pointer-events-auto">
            {(['constellation', 'prism', 'grid'] as VisualMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setVisualMode(m)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium capitalize border transition ${
                  visualMode === m
                    ? 'bg-indigo-600/80 border-indigo-400 text-white'
                    : 'bg-slate-950/75 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-2.5 h-1.5 w-full bg-slate-900 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-indigo-500 via-fuchsia-500 to-amber-400 transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {SPARK_ACTIONS.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={() => triggerSpark(action)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-indigo-600/20 border border-slate-800 hover:border-indigo-500/50 text-[11px] text-slate-300 hover:text-white transition"
          >
            <Zap className="w-3 h-3 text-amber-400" />
            {action.label}
          </button>
        ))}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1 truncate">
          <Sparkles className="w-3 h-3 text-fuchsia-400 shrink-0" />
          {statusLine}
        </span>
      </div>
      <div className="mt-1 text-[10px] text-slate-500 truncate">Prompt: {prompt}</div>
    </div>
  );
};
