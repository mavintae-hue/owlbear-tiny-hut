"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface ButtonMashGameProps {
  dc: number;
  skillBonus: number;
  onResolve: (success: boolean) => void;
}

export default function ButtonMashGame({ dc, skillBonus, onResolve }: ButtonMashGameProps) {
  const durationSec = 5.5;
  const gainPerTap = Math.max(4.5, Math.min(11, 8.2 - (dc - 12) * 0.45 + skillBonus * 0.35));
  const decayPerSec = Math.max(9, Math.min(26, 14 + (dc - 12) * 1.4));

  const [timeLeft, setTimeLeft] = useState(durationSec);
  const progressRef = useRef(20);
  const barElRef = useRef<HTMLDivElement | null>(null);
  const pctElRef = useRef<HTMLSpanElement | null>(null);
  const resolvedRef = useRef(false);
  const onResolveRef = useRef(onResolve);

  useEffect(() => {
    onResolveRef.current = onResolve;
  }, [onResolve]);

  const syncBarDom = useCallback((val: number) => {
    progressRef.current = val;
    if (barElRef.current) {
      barElRef.current.style.width = `${val}%`;
      barElRef.current.style.background =
        val >= 75
          ? "linear-gradient(90deg, #2D5E2E 0%, #34A853 100%)"
          : "linear-gradient(90deg, #9E1B1B 0%, #D9A441 100%)";
    }
    if (pctElRef.current) {
      pctElRef.current.textContent = `${Math.round(val)}%`;
    }
  }, []);

  const push = useCallback(() => {
    if (resolvedRef.current) return;
    const next = Math.min(100, progressRef.current + gainPerTap);
    syncBarDom(next);
    if (next >= 100) {
      resolvedRef.current = true;
      onResolveRef.current(true);
    }
  }, [gainPerTap, syncBarDom]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        push();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [push]);

  useEffect(() => {
    syncBarDom(progressRef.current);
    let last = performance.now();
    let elapsed = 0;
    let lastShownTenths = Math.round(durationSec * 10);
    let raf = 0;

    const tick = (now: number) => {
      if (resolvedRef.current) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;

      const rem = Math.max(0, durationSec - elapsed);
      const tenths = Math.round(rem * 10);
      if (tenths !== lastShownTenths) {
        lastShownTenths = tenths;
        setTimeLeft(rem);
      }
      if (rem <= 0) {
        resolvedRef.current = true;
        onResolveRef.current(false);
        return;
      }

      syncBarDom(Math.max(0, progressRef.current - decayPerSec * dt));
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [decayPerSec, syncBarDom]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[11px] font-bold tabular-nums text-[#D8C5A0]">
        <span>Pry the trap open!</span>
        <span className="text-[#FCA5A5]">{timeLeft.toFixed(1)}s</span>
      </div>

      <div className="relative h-8 w-full overflow-hidden rounded-[2px] border-2 border-[#B89F6B] bg-[#1A1816]">
        <div
          ref={barElRef}
          className="h-full will-change-[width]"
          style={{
            width: "20%",
            background: "linear-gradient(90deg, #9E1B1B 0%, #D9A441 100%)",
          }}
        />
        <span
          ref={pctElRef}
          className="absolute inset-0 flex items-center justify-center text-xs font-black tabular-nums text-[#F9F7F2] drop-shadow"
        >
          20%
        </span>
      </div>

      <button
        type="button"
        onClick={push}
        className="w-full cursor-pointer rounded-[2px] border-2 border-[#D9A441] bg-[#9E1B1B] py-3 font-display text-sm font-black uppercase tracking-widest text-[#F9F7F2] active:scale-[0.98] hover:bg-[#B91C1C]"
      >
        SPAM [SPACE] / CLICK!
      </button>
    </div>
  );
}
