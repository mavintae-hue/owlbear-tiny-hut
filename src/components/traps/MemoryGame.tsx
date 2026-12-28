"use client";

import React, { useEffect, useRef, useState } from "react";
import { computeMemoryLength } from "@/lib/trapSync";

interface MemoryGameProps {
  dc: number;
  skillBonus: number;
  onResolve: (success: boolean) => void;
}

const RUNES = ["ᚠ", "ᚢ", "ᚦ", "ᚨ", "ᚱ", "ᚲ", "ᚷ", "ᚹ", "ᚺ"];

export default function MemoryGame({ dc, skillBonus, onResolve }: MemoryGameProps) {
  const length = computeMemoryLength(dc, skillBonus);
  const [sequence] = useState<number[]>(() =>
    Array.from({ length }, () => Math.floor(Math.random() * 9))
  );
  const [showing, setShowing] = useState<boolean>(true);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [inputStep, setInputStep] = useState<number>(0);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current) clearTimeout(pressTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const stepMs = length >= 7 ? 360 : 480;
    const gapMs = 150;
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];

    sequence.forEach((cell, i) => {
      timers.push(
        setTimeout(() => {
          if (!cancelled) setActiveIdx(cell);
        }, 350 + i * (stepMs + gapMs))
      );
      timers.push(
        setTimeout(() => {
          if (!cancelled) setActiveIdx(null);
        }, 350 + i * (stepMs + gapMs) + stepMs)
      );
    });

    timers.push(
      setTimeout(() => {
        if (!cancelled) {
          setActiveIdx(null);
          setShowing(false);
        }
      }, 450 + sequence.length * (stepMs + gapMs))
    );

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [length, sequence]);

  const handlePress = (cell: number) => {
    if (showing) return;
    if (cell === sequence[inputStep]) {
      const nextStep = inputStep + 1;
      setInputStep(nextStep);
      setActiveIdx(cell);
      if (pressTimerRef.current) clearTimeout(pressTimerRef.current);
      pressTimerRef.current = setTimeout(() => setActiveIdx((c) => (c === cell ? null : c)), 140);
      if (nextStep >= sequence.length) {
        onResolve(true);
      }
    } else {
      onResolve(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between text-[11px] font-bold tabular-nums text-[#D8C5A0]">
        <span>{showing ? "Memorize sequence…" : "Repeat the runes!"}</span>
        <span>
          {inputStep} / {sequence.length}
        </span>
      </div>

      <div className="mx-auto grid max-w-[230px] grid-cols-3 gap-1.5">
        {RUNES.map((rune, i) => {
          const isLit = activeIdx === i;
          return (
            <button
              key={i}
              type="button"
              disabled={showing}
              onClick={() => handlePress(i)}
              className={[
                "flex h-14 cursor-pointer flex-col items-center justify-center rounded-[2px] border-2 font-display text-xl font-bold transition-colors disabled:cursor-default",
                isLit
                  ? "border-[#F9F7F2] bg-[#D9A441] text-[#1A1816]"
                  : "border-[#B89F6B]/60 bg-[#2C2825] text-[#D8C5A0] hover:border-[#D9A441] hover:bg-[#5C161D]",
              ].join(" ")}
            >
              <span>{rune}</span>
              <span className="text-[8.5px] font-bold tabular-nums opacity-70">{i + 1}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
