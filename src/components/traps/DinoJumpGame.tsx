"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface DinoJumpGameProps {
  dc: number;
  skillBonus: number;
  onResolve: (success: boolean) => void;
}

export default function DinoJumpGame({ dc, skillBonus, onResolve }: DinoJumpGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resolvedRef = useRef(false);
  const jumpRef = useRef(false);
  const onResolveRef = useRef(onResolve);

  useEffect(() => {
    onResolveRef.current = onResolve;
  }, [onResolve]);
  const targetSec = Math.max(5, Math.min(12, 6 + Math.round((dc - 10) / 3) - Math.floor(Math.max(0, skillBonus) / 4)));
  const [timeLeft, setTimeLeft] = useState(targetSec);

  const triggerJump = useCallback(() => {
    jumpRef.current = true;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
        e.preventDefault();
        triggerJump();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [triggerJump]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 420;
    const H = 140;
    const groundY = 112;
    const speed = 195 + Math.max(0, dc - 10) * 14 - Math.max(0, skillBonus) * 6;
    const clampedSpeed = Math.max(150, Math.min(340, speed));

    let playerY = 0;
    let vy = 0;
    const playerX = 56;
    const playerW = 22;
    const playerH = 26;

    const obstacles: { x: number; w: number; h: number }[] = [{ x: W + 60, w: 18, h: 24 }];
    let spawnTimer = 0.9;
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

      if (jumpRef.current && playerY === 0) {
        vy = 390;
      }
      jumpRef.current = false;

      vy -= 1250 * dt;
      playerY = Math.max(0, playerY + vy * dt);
      if (playerY === 0) vy = 0;

      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        const h = 20 + Math.random() * 14;
        obstacles.push({ x: W + 20, w: 16 + Math.random() * 8, h });
        spawnTimer = Math.max(0.68, 1.35 - Math.max(0, dc - 10) * 0.04) + Math.random() * 0.35;
      }

      for (const ob of obstacles) {
        ob.x -= clampedSpeed * dt;
        const pTop = groundY - playerY - playerH;
        const pBot = groundY - playerY;
        const hitX = playerX + playerW - 4 > ob.x && playerX + 4 < ob.x + ob.w;
        const hitY = pBot > groundY - ob.h + 4 && pTop < groundY;
        if (hitX && hitY) {
          resolvedRef.current = true;
          onResolveRef.current(false);
          return;
        }
      }
      while (obstacles.length && obstacles[0].x + obstacles[0].w < -20) {
        obstacles.shift();
      }

      // Draw
      ctx.fillStyle = "#1A1816";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#5C161D";
      ctx.fillRect(0, groundY, W, 3);
      ctx.fillStyle = "#2C2825";
      ctx.fillRect(0, groundY + 3, W, H - groundY);

      // Player
      ctx.fillStyle = "#D9A441";
      ctx.fillRect(playerX, groundY - playerY - playerH, playerW, playerH);
      ctx.fillStyle = "#1A1816";
      ctx.fillRect(playerX + 14, groundY - playerY - playerH + 5, 4, 4);

      // Spikes
      ctx.fillStyle = "#C82828";
      for (const ob of obstacles) {
        ctx.beginPath();
        ctx.moveTo(ob.x, groundY);
        ctx.lineTo(ob.x + ob.w / 2, groundY - ob.h);
        ctx.lineTo(ob.x + ob.w, groundY);
        ctx.closePath();
        ctx.fill();
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dc, skillBonus, targetSec]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-bold tabular-nums text-[#D8C5A0]">
        <span>Survive the spike hall</span>
        <span className="text-[#D9A441]">{timeLeft}s</span>
      </div>
      <canvas
        ref={canvasRef}
        width={420}
        height={140}
        onClick={triggerJump}
        className="w-full cursor-pointer rounded-[2px] border-2 border-[#B89F6B] bg-[#1A1816]"
      />
      <button
        type="button"
        onClick={triggerJump}
        className="w-full cursor-pointer rounded-[2px] border border-[#D9A441] bg-[#2C2825] py-1.5 text-xs font-bold uppercase tracking-wider text-[#F9F7F2] hover:bg-[#5C161D]"
      >
        Jump [Space / Tap]
      </button>
    </div>
  );
}
