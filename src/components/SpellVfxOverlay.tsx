"use client";

import React, { useEffect, useRef, useState } from "react";
import { getJb2aUrl, SpellVfxEntry } from "@/lib/jb2aIndex";

interface SpellVfxOverlayProps {
  spell: SpellVfxEntry | null;
  playKey: string;
  angleDeg?: number;
}

/**
 * Guaranteed Spell VFX Overlay:
 * 1) Always plays a crisp, zero-dependency procedural Canvas burst matching spell shape & angleDeg
 *    (sphere shockwave, directional cone sweep, crackling line, cube shatter, or buff rune ring).
 * 2) Opportunistically layers JB2A .webm ONLY if it buffers within 300ms (prevents late double-flash).
 * Attribution: JB2A (CC BY-NC-SA 4.0)
 */
export default function SpellVfxOverlay({
  spell,
  playKey,
  angleDeg = 0,
}: SpellVfxOverlayProps) {
  const [videoState, setVideoState] = useState<"loading" | "ready" | "failed">("loading");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!spell || !spell.path) return;
    const timer = setTimeout(() => {
      setVideoState((cur) => (cur === "loading" ? "failed" : cur));
    }, 300);
    return () => clearTimeout(timer);
  }, [spell, playKey]);

  // Procedural Canvas VFX (always runs immediately at 60fps, respects prefers-reduced-motion)
  useEffect(() => {
    if (!spell) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = w / 2;
    const cy = h / 2;
    const rad = (angleDeg * Math.PI) / 180;
    const color = spell.accentColor || "#D9A441";
    const maxR = Math.min(w, h) * 0.34;
    const duration = 1250;
    const start = performance.now();

    const particles = Array.from({ length: 28 }, (_, i) => {
      const ang = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.25;
      const spd = 0.55 + Math.random() * 0.65;
      const size = 2.5 + Math.random() * 4.5;
      return { ang, spd, size };
    });

    let raf = 0;
    let clearTimer: ReturnType<typeof setTimeout> | null = null;

    const draw = (now: number) => {
      const t = reduceMotion ? 0.45 : Math.min(1, (now - start) / duration);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const alpha = reduceMotion ? 0.6 : Math.max(0, 1 - Math.pow(t, 1.55));

      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.globalAlpha = alpha;

      if (spell.aoeShape === "cone") {
        // Directional flame/frost fan sweep rotated around (cx, cy)
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rad);
        const originX = -maxR * 0.45;
        const fanLen = maxR * 1.45 * easeOut;
        const grad = ctx.createRadialGradient(originX, 0, 8, originX, 0, fanLen);
        grad.addColorStop(0, "#FFFFFF");
        grad.addColorStop(0.28, color);
        grad.addColorStop(1, "transparent");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(originX, 0);
        ctx.arc(originX, 0, fanLen, -0.46, 0.46);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#F9F7F2";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      } else if (spell.aoeShape === "line") {
        // Crackling energy beam rotated around (cx, cy)
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rad);
        const beamLen = Math.min(w, h) * 0.85 * easeOut;
        const x0 = -Math.min(w, h) * 0.42;
        ctx.strokeStyle = color;
        ctx.lineWidth = 14 * (1 - t * 0.5);
        ctx.shadowColor = color;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(x0, 0);
        const segs = 14;
        for (let i = 1; i <= segs; i++) {
          const px = x0 + (beamLen * i) / segs;
          const jitter = i === segs ? 0 : Math.sin(now * 0.04 + i * 2.1) * 18;
          ctx.lineTo(px, jitter);
        }
        ctx.stroke();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      } else if (spell.aoeShape === "cube") {
        // Expanding thunder/force square shockwave
        const side = maxR * 1.55 * easeOut;
        ctx.strokeStyle = color;
        ctx.lineWidth = 6 * (1 - t * 0.6);
        ctx.shadowColor = color;
        ctx.shadowBlur = 20;
        ctx.strokeRect(cx - side / 2, cy - side / 2, side, side);
        ctx.fillStyle = `${color}28`;
        ctx.fillRect(cx - side / 2, cy - side / 2, side, side);
      } else {
        // Sphere shockwave + rune circle + spark burst
        const r = maxR * easeOut;
        const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, Math.max(10, r));
        grad.addColorStop(0, `${color}99`);
        grad.addColorStop(0.55, `${color}40`);
        grad.addColorStop(1, "transparent");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = color;
        ctx.lineWidth = 5 * (1 - t * 0.65);
        ctx.shadowColor = color;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "#F9F7F2";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Sharp directional spark shards
      ctx.shadowBlur = 8;
      ctx.fillStyle = "#F9F7F2";
      for (const p of particles) {
        const dist = maxR * 1.15 * easeOut * p.spd;
        const px = cx + Math.cos(p.ang) * dist;
        const py = cy + Math.sin(p.ang) * dist;
        const sz = p.size * (1 - t * 0.55);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(p.ang);
        ctx.fillRect(-sz, -sz * 0.35, sz * 2, sz * 0.7);
        ctx.restore();
      }

      ctx.restore();

      if (!reduceMotion && t < 1) {
        raf = requestAnimationFrame(draw);
      } else if (reduceMotion) {
        clearTimer = setTimeout(() => ctx.clearRect(0, 0, w, h), 900);
      }
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [spell, playKey, angleDeg]);

  if (!spell) return null;

  return (
    <div
      key={playKey}
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center overflow-hidden"
    >
      <canvas ref={canvasRef} className="fixed inset-0 h-full w-full" />
      {spell.path && videoState !== "failed" && (
        <video
          src={getJb2aUrl(spell)}
          autoPlay
          muted
          playsInline
          onCanPlay={() => setVideoState("ready")}
          onError={() => setVideoState("failed")}
          style={
            spell.aoeShape === "cone" || spell.aoeShape === "line"
              ? { transform: `rotate(${angleDeg}deg)` }
              : undefined
          }
          className={[
            "relative max-h-[72vh] max-w-[72vw] object-contain drop-shadow-2xl transition-opacity duration-200",
            videoState === "ready" ? "opacity-90" : "opacity-0",
          ].join(" ")}
        />
      )}
    </div>
  );
}
