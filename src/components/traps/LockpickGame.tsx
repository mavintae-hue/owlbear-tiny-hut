"use client";

import React, { useCallback, useEffect, useState } from "react";
import { KeyRound } from "lucide-react";

import { computeSweetSpotWidthPct } from "@/lib/trapSync";

interface LockpickGameProps {
  dc: number;
  skillBonus: number;
  onResolve: (success: boolean) => void;
}

export default function LockpickGame({ dc, skillBonus, onResolve }: LockpickGameProps) {
  const sweetWidth = computeSweetSpotWidthPct(dc, skillBonus);
  const [targetAngle] = useState(() => 18 + Math.random() * 144);
  const [pickAngle, setPickAngle] = useState(90);
  const [picksLeft, setPicksLeft] = useState(() => Math.max(2, Math.min(5, 3 + Math.floor(Math.max(0, skillBonus) / 3))));
  const [turnProgress, setTurnProgress] = useState(0);
  const [feedback, setFeedback] = useState("Find the sweet spot & test the cylinder");

  const testCylinder = useCallback(() => {
    const dist = Math.abs(pickAngle - targetAngle);
    const half = sweetWidth / 2;
    if (dist <= half) {
      setTurnProgress(100);
      setFeedback("CLICK — Lock disarmed!");
      onResolve(true);
      return;
    }
    const closeness = Math.max(0, 1 - dist / 90);
    setTurnProgress(Math.round(closeness * 78));
    const next = Math.max(0, picksLeft - 1);
    setPicksLeft(next);
    if (next <= 0) {
      setFeedback("SNAP — Pick broke!");
      onResolve(false);
    } else {
      setFeedback(
        closeness > 0.65
          ? "Very close! Adjust slightly..."
          : closeness > 0.35
          ? "Warm — cylinder budged."
          : "Stiff! Try another angle."
      );
    }
  }, [onResolve, pickAngle, picksLeft, sweetWidth, targetAngle]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        e.preventDefault();
        setPickAngle((a) => Math.max(0, a - 6));
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        e.preventDefault();
        setPickAngle((a) => Math.min(180, a + 6));
      } else if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        testCylinder();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [testCylinder]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[11px] font-bold tabular-nums text-[#D8C5A0]">
        <span className="inline-flex items-center gap-1">
          <KeyRound className="h-3.5 w-3.5 text-[#D9A441]" />
          Angle {Math.round(pickAngle)}°
        </span>
        <span className="text-[#FCA5A5]">Picks: {picksLeft}</span>
      </div>

      {/* Brass Keyhole Dial */}
      <div className="relative mx-auto flex h-32 w-full items-center justify-center overflow-hidden rounded-[2px] border-2 border-[#B89F6B] bg-[#1A1816]">
        <div
          className="relative h-24 w-24 rounded-full border-4 border-[#5E5243] bg-[#0F0E0D] transition-transform duration-150"
          style={{ transform: `rotate(${(turnProgress / 100) * 90}deg)` }}
        >
          {/* Keyway Slot */}
          <div className="absolute left-1/2 top-1/2 h-10 w-2 -translate-x-1/2 -translate-y-1/2 bg-[#2C2825]" />
          {/* Pick Needle */}
          <div
            className="absolute bottom-1/2 left-1/2 h-12 w-1 origin-bottom bg-[#D9A441]"
            style={{
              transform: `translateX(-50%) rotate(${pickAngle - 90}deg)`,
            }}
          />
        </div>
        <div className="absolute bottom-1.5 inset-x-0 text-center text-[10.5px] font-semibold text-[#D8C5A0]">
          {feedback}
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={180}
        value={pickAngle}
        onChange={(e) => setPickAngle(Number(e.target.value))}
        aria-label="Lockpick angle"
        className="w-full accent-[#D9A441]"
      />

      <button
        type="button"
        onClick={testCylinder}
        className="w-full cursor-pointer rounded-[2px] border border-[#D9A441] bg-[#9E1B1B] py-2 font-display text-xs font-bold uppercase tracking-widest text-[#F9F7F2] hover:bg-[#B91C1C]"
      >
        Turn Cylinder [Space]
      </button>
    </div>
  );
}
