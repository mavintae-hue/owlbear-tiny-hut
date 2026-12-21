"use client";

import React, { useState } from "react";
import { BookmarkPlus, Dices, Minus, Play, RotateCcw } from "lucide-react";
import { DIE_SIDES_LIST } from "@/lib/constants";
import { formatSigned } from "@/lib/diceEngine";
import { ActionPreset, DamageDiceGroup, DieSides, HitMode } from "@/lib/types";

interface QuickRollerPanelProps {
  onRollQuick: (
    counts: Partial<Record<DieSides, number>>,
    flatModifier: number,
    d20Mode: HitMode
  ) => void;
  onSavePoolAsPreset: (preset: ActionPreset) => void;
}

export default function QuickRollerPanel({
  onRollQuick,
  onSavePoolAsPreset,
}: QuickRollerPanelProps) {
  const [counts, setCounts] = useState<Partial<Record<DieSides, number>>>({});
  const [flatMod, setFlatMod] = useState<number>(0);
  const [d20Mode, setD20Mode] = useState<HitMode>("normal");
  const [saveName, setSaveName] = useState("");
  const [showSave, setShowSave] = useState(false);

  const adjustDie = (sides: DieSides, delta: number) => {
    setCounts((prev) => {
      const next = Math.max(0, Math.min(20, (prev[sides] ?? 0) + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[sides];
      else copy[sides] = next;
      return copy;
    });
  };

  const activeEntries = DIE_SIDES_LIST.filter((s) => (counts[s] ?? 0) > 0);
  const totalDice = activeEntries.reduce((acc, s) => acc + (counts[s] ?? 0), 0);
  const isPureSingleD20 =
    activeEntries.length === 1 && activeEntries[0] === 20 && counts[20] === 1;

  const handleReset = () => {
    setCounts({});
    setFlatMod(0);
    setD20Mode("normal");
  };

  const handleSaveAsPreset = (e: React.FormEvent) => {
    e.preventDefault();
    if (totalDice === 0 || !saveName.trim()) return;

    const groups: DamageDiceGroup[] = activeEntries.map((s) => ({
      id: `qg-${Date.now()}-${s}`,
      count: counts[s] ?? 1,
      sides: s,
      damageType: "custom",
      customLabel: `d${s}`,
    }));

    onSavePoolAsPreset({
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: saveName.trim(),
      category: "action",
      range: "Custom Pool",
      hasHit: false,
      hitBonus: 0,
      groups,
      flatModifier: flatMod,
      notes: "Saved from Quick Roll",
    });
    setSaveName("");
    setShowSave(false);
  };

  return (
    <section aria-label="Quick Multi-Dice Roller" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-base font-bold tracking-wide text-[#F5ECD7]">
            Quick Mixed Pool
          </h2>
          <p className="text-[11px] text-[#B5A48B]">
            Stack any mix of dice to throw together in one 3D roll.
          </p>
        </div>
        {totalDice > 0 && (
          <button
            type="button"
            onClick={() => setShowSave((v) => !v)}
            className="inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-2 py-1 text-[11px] font-semibold text-[#D9A441] hover:border-[#D9A441]"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>Save preset</span>
          </button>
        )}
      </div>
      <div className="dnd-rule" />

      <div className="grid grid-cols-4 gap-2">
        {DIE_SIDES_LIST.map((sides) => {
          const count = counts[sides] ?? 0;
          return (
            <div
              key={sides}
              className={[
                "relative flex flex-col items-center rounded-[2px] border p-2 transition-colors",
                count > 0
                  ? "border-[#D9A441] bg-[#9E1B1B]/25"
                  : "border-[#3E2F25] bg-[#1C1614] hover:border-[#6B523E]",
              ].join(" ")}
            >
              <button
                type="button"
                onClick={() => adjustDie(sides, 1)}
                className="flex w-full flex-col items-center py-1"
              >
                <span className="text-sm font-black tracking-tight text-[#F5ECD7]">
                  {`d${sides}`}
                </span>
                <span className="text-[10px] text-[#B5A48B]">
                  {count > 0 ? `×${count}` : "Tap +1"}
                </span>
              </button>

              {count > 0 && (
                <button
                  type="button"
                  onClick={() => adjustDie(sides, -1)}
                  aria-label={`Remove one d${sides}`}
                  className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-[2px] bg-[#120E0D] text-[#B5A48B] ring-1 ring-[#3E2F25] hover:text-[#C82828]"
                >
                  <Minus className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          );
        })}

        <div className="flex flex-col items-center justify-center rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-2">
          <span className="text-[10px] font-semibold text-[#B5A48B]">Modifier</span>
          <input
            type="number"
            value={flatMod}
            onChange={(e) => setFlatMod(parseInt(e.target.value, 10) || 0)}
            aria-label="Flat modifier"
            className="mt-0.5 w-full rounded bg-[#120E0D] py-1 text-center text-sm font-bold tabular-nums text-[#D9A441] focus:outline-none"
          />
        </div>
      </div>

      {isPureSingleD20 && (
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ["normal", "Normal"],
              ["adv", "Advantage"],
              ["disadv", "Disadvantage"],
            ] as [HitMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setD20Mode(mode)}
              className={[
                "rounded-[2px] border py-1.5 text-xs font-bold transition-colors",
                d20Mode === mode
                  ? "border-[#D9A441] bg-[#D9A441]/18 text-[#D9A441]"
                  : "border-[#3E2F25] bg-[#1C1614] text-[#B5A48B] hover:text-[#F5ECD7]",
              ].join(" ")}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {showSave && totalDice > 0 && (
        <form onSubmit={handleSaveAsPreset} className="flex gap-2">
          <input
            type="text"
            required
            maxLength={40}
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder="Preset name (e.g. Guiding Bolt)"
            className="min-w-0 flex-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs text-[#F5ECD7] focus:border-[#D9A441] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-[2px] bg-[#D9A441] px-3 py-1.5 text-xs font-bold text-[#120E0D]"
          >
            Save
          </button>
        </form>
      )}

      <div className="flex min-h-[48px] flex-wrap items-center justify-center gap-1.5 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] p-3">
        {totalDice === 0 ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-[#B5A48B]">
            <Dices className="h-4 w-4 text-[#D9A441]/70" />
            Select any combination of dice above
          </span>
        ) : (
          <>
            {activeEntries.map((sides, i) => (
              <React.Fragment key={sides}>
                {i > 0 && <span className="text-xs font-bold text-[#B5A48B]">+</span>}
                <span className="rounded-[2px] bg-[#D9A441]/18 px-2 py-0.5 text-sm font-bold tabular-nums text-[#D9A441]">
                  {`${counts[sides]}d${sides}`}
                </span>
              </React.Fragment>
            ))}
            {flatMod !== 0 && (
              <span className="rounded-[2px] bg-white/10 px-2 py-0.5 text-sm font-bold tabular-nums text-[#F5ECD7]">
                {formatSigned(flatMod)}
              </span>
            )}
          </>
        )}
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center justify-center gap-1.5 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-3.5 py-2.5 text-xs font-bold text-[#B5A48B] hover:text-[#F5ECD7]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset</span>
        </button>
        <button
          type="button"
          disabled={totalDice === 0}
          onClick={() => onRollQuick(counts, flatMod, d20Mode)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[2px] border border-[#D9A441]/60 bg-gradient-to-b from-[#9E1B1B] to-[#6E1212] px-4 py-2.5 text-xs font-black text-[#F5ECD7] transition-colors hover:brightness-110 disabled:opacity-40"
        >
          <Play className="h-3.5 w-3.5 fill-current text-[#D9A441]" />
          <span>
            Roll Pool ({totalDice} {totalDice === 1 ? "die" : "dice"})
          </span>
        </button>
      </div>
    </section>
  );
}
