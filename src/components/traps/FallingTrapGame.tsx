"use client";

import React, { useEffect, useRef, useState } from "react";

interface FallingTrapGameProps {
  dc: number;
  skillBonus: number;
  onResolve: (success: boolean) => void;
}

export default function FallingTrapGame({ dc, skillBonus, onResolve }: FallingTrapGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resolvedRef = useRef(false);
  const moveDirRef = useRef<number>(0);
  const onResolveRef = useRef(onResolve);

  useEffect(() => {
    onResolveRef.current = onResolve;
  }, [onResolve]);
  const targetSec = Math.max(5, Math.min(11, 6 + Math.round((dc - 10) / 3) - Math.floor(Math.max(0, skillBonus) / 4)));
  const [timeLeft, setTimeLeft] = useState(targetSec);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        e.preventDefault();
        moveDirRef.current = -1;
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        e.preventDefault();
        moveDirRef.current = 1;
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (
        e.key === "ArrowLeft" ||
        e.key === "a" ||
        e.key === "A" ||
        e.key === "ArrowRight" ||
        e.key === "d" ||
        e.key === "D"
      ) {
        moveDirRef.current = 0;
      }
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 420;
    const H = 156;
    let px = W / 2 - 13;
    const pw = 26;
    const ph = 18;
    const py = H - ph - 10;

    const fallSpeed = 135 + Math.max(0, dc - 10) * 14 - Math.max(0, skillBonus) * 5;
    const clampedFall = Math.max(105, Math.min(265, fallSpeed));
    const spawnInterval = Math.max(0.24, 0.56 - Math.max(0, dc - 10) * 0.025 + Math.max(0, skillBonus) * 0.015);

    const drops: { x: number; y: number; size: number }[] = [];
    let spawnTimer = 0.25;
    let elapsed = 0;
    let lastShown = targetSec;
    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      if (resolvedRef.current) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;

      const rem = Math.max(0, Math.ceil(targetSec - elapsed));
      if (rem !== lastShown) {
        lastShown = rem;
        setTimeLeft(rem);
      }
      if (elapsed >= targetSec) {
        resolvedRef.current = true;
        onResolveRef.current(true);
        return;
      }

      px = Math.max(4, Math.min(W - pw - 4, px + moveDirRef.current * 260 * dt));

      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        const size = 14 + Math.random() * 10;
        drops.push({ x: Math.random() * (W - size), y: -size, size });
        spawnTimer = spawnInterval;
      }

      for (const d of drops) {
        d.y += clampedFall * dt;
        const hitX = px + pw - 3 > d.x && px + 3 < d.x + d.size;
        const hitY = py + ph - 3 > d.y && py + 3 < d.y + d.size;
        if (hitX && hitY) {
          resolvedRef.current = true;
          onResolveRef.current(false);
          return;
        }
      }
      while (drops.length && drops[0].y > H + 20) drops.shift();

      ctx.fillStyle = "#1A1816";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#2C2825";
      ctx.fillRect(0, H - 8, W, 8);

      // Player
      ctx.fillStyle = "#D9A441";
      ctx.fillRect(px, py, pw, ph);

      // Falling rubble/darts
      ctx.fillStyle = "#C82828";
      for (const d of drops) {
        ctx.fillRect(d.x, d.y, d.size, d.size);
        ctx.strokeStyle = "#F9F7F2";
        ctx.lineWidth = 1;
        ctx.strokeRect(d.x, d.y, d.size, d.size);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dc, skillBonus, targetSec]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-bold tabular-nums text-[#D8C5A0]">
        <span>Dodge falling rubble</span>
        <span className="text-[#D9A441]">{timeLeft}s</span>
      </div>
      <canvas
        ref={canvasRef}
        width={420}
        height={156}
        className="w-full rounded-[2px] border-2 border-[#B89F6B] bg-[#1A1816]"
      />
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onPointerDown={() => { moveDirRef.current = -1; }}
          onPointerUp={() => { moveDirRef.current = 0; }}
          onPointerLeave={() => { moveDirRef.current = 0; }}
          className="cursor-pointer rounded-[2px] border border-[#B89F6B] bg-[#2C2825] py-1.5 text-xs font-bold uppercase text-[#F9F7F2] active:bg-[#5C161D]"
        >
          ← Left [A]
        </button>
        <button
          type="button"
          onPointerDown={() => { moveDirRef.current = 1; }}
          onPointerUp={() => { moveDirRef.current = 0; }}
          onPointerLeave={() => { moveDirRef.current = 0; }}
          className="cursor-pointer rounded-[2px] border border-[#B89F6B] bg-[#2C2825] py-1.5 text-xs font-bold uppercase text-[#F9F7F2] active:bg-[#5C161D]"
        >
          Right [D] →
        </button>
      </div>
    </div>
  );
}
