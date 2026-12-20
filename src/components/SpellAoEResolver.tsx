"use client";

import React, { useState } from "react";
import { Crosshair, Flame, Sparkles, Trash2 } from "lucide-react";
import {
  clearLocalAoETemplate,
  computeFinalDamage,
  DamageModifier,
  detectTokensInAoE,
  spawnFloatingDamageLabel,
  spawnLocalAoETemplate,
} from "@/lib/aoeSync";
import { JB2A_SPELLS, SpellVfxEntry } from "@/lib/jb2aIndex";
import { playSpellSound } from "@/lib/sfx";
import { applyDamageWithTempHp } from "@/lib/tokenSync";
import { TokenVitals } from "@/lib/types";

interface TargetRow {
  vitals: TokenVitals;
  saveRoll: number;
  saved: boolean;
  modifier: DamageModifier;
}

interface SpellAoEResolverProps {
  defaultSaveDc: number;
  partyVitals: TokenVitals[];
  transport: "owlbear" | "local";
  onApplyTokenVitals: (next: TokenVitals) => void;
  onTriggerVfxRoll?: (spell: SpellVfxEntry, totalDamage: number) => void;
}

const AOE_SPELLS = JB2A_SPELLS.filter((s) => s.aoeShape !== "single" || s.saveAbility);

export default function SpellAoEResolver({
  defaultSaveDc,
  partyVitals,
  transport,
  onApplyTokenVitals,
  onTriggerVfxRoll,
}: SpellAoEResolverProps) {
  const [selectedId, setSelectedId] = useState<string>("fireball");
  const [saveDc, setSaveDc] = useState<number>(defaultSaveDc || 15);
  const [rawDamage, setRawDamage] = useState<number>(28);
  const [halfOnSave, setHalfOnSave] = useState<boolean>(true);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [statusMsg, setStatusMsg] = useState<string>("");

  const spell = AOE_SPELLS.find((s) => s.id === selectedId) ?? AOE_SPELLS[0];

  const handlePlaceTemplate = async () => {
    await clearLocalAoETemplate(templateId);
    if (transport === "owlbear") {
      const placed = await spawnLocalAoETemplate(spell);
      if (placed) {
        setTemplateId(placed.itemId);
        const found = await detectTokensInAoE(placed.center, placed.radiusPx);
        const list = found.length > 0 ? found : partyVitals;
        setTargets(
          list.map((v) => {
            const roll = Math.floor(Math.random() * 20) + 1;
            return {
              vitals: v,
              saveRoll: roll,
              saved: roll >= saveDc,
              modifier: "none",
            };
          })
        );
        setStatusMsg(
          found.length > 0
            ? `Detected ${found.length} token(s) inside ${spell.aoeFeet} ft ${spell.aoeShape}`
            : `Local ${spell.aoeFeet} ft template placed (showing tracked tokens)`
        );
        return;
      }
    }

    // Local fallback when outside Owlbear Rodeo
    const fallbackList = partyVitals.length > 0 ? partyVitals : [];
    setTargets(
      fallbackList.map((v) => {
        const roll = Math.floor(Math.random() * 20) + 1;
        return {
          vitals: v,
          saveRoll: roll,
          saved: roll >= saveDc,
          modifier: "none",
        };
      })
    );
    setStatusMsg(`Loaded ${fallbackList.length} target(s) for ${spell.name} (DC ${saveDc})`);
  };

  const handleApplyAll = async () => {
    playSpellSound();
    for (const row of targets) {
      const dmg = computeFinalDamage(rawDamage, row.saved, halfOnSave, row.modifier);
      if (dmg > 0) {
        const { next: nextV } = applyDamageWithTempHp(row.vitals, dmg);
        onApplyTokenVitals(nextV);
        if (transport === "owlbear") {
          await spawnFloatingDamageLabel(row.vitals.tokenId, dmg, false);
        }
      }
    }
    onTriggerVfxRoll?.(spell, rawDamage);
    await clearLocalAoETemplate(templateId);
    setTemplateId(null);
    setStatusMsg(`Applied ${spell.name} damage to ${targets.length} target(s)!`);
  };

  return (
    <div
      className="rounded-lg p-3 space-y-2.5"
      style={{ background: "#14181C", border: "1px solid #323A44", color: "#F0EAE0" }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Sparkles className="w-3.5 h-3.5" style={{ color: "#C8A25A" }} />
          <span>AoE Spell & Save DC Resolver</span>
        </div>
        {templateId && (
          <button
            type="button"
            onClick={() => {
              void clearLocalAoETemplate(templateId);
              setTemplateId(null);
            }}
            className="text-[11px] flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer"
            style={{ color: "#F87171", background: "rgba(201,59,59,0.16)" }}
          >
            <Trash2 className="w-3 h-3" />
            Clear AoE
          </button>
        )}
      </div>

      {/* Spell, DC & Damage Row */}
      <div className="grid grid-cols-12 gap-1.5 text-xs">
        <select
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="col-span-6 rounded px-2 py-1.5 font-semibold"
          style={{ background: "#1E242B", border: "1px solid #323A44", color: "#F0EAE0" }}
        >
          {AOE_SPELLS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.aoeFeet}ft {s.aoeShape})
            </option>
          ))}
        </select>
        <label className="col-span-3 flex items-center gap-1 rounded px-2 py-1" style={{ background: "#1E242B", border: "1px solid #323A44" }}>
          <span className="text-[10px] font-bold" style={{ color: "#9CA5B0" }}>DC</span>
          <input
            type="number"
            value={saveDc}
            onChange={(e) => setSaveDc(Number(e.target.value) || 10)}
            className="w-full bg-transparent text-right font-bold tabular-nums outline-none"
          />
        </label>
        <label className="col-span-3 flex items-center gap-1 rounded px-2 py-1" style={{ background: "#1E242B", border: "1px solid #323A44" }}>
          <span className="text-[10px] font-bold" style={{ color: "#9CA5B0" }}>DMG</span>
          <input
            type="number"
            value={rawDamage}
            onChange={(e) => setRawDamage(Math.max(0, Number(e.target.value) || 0))}
            className="w-full bg-transparent text-right font-bold tabular-nums outline-none"
          />
        </label>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer" style={{ color: "#9CA5B0" }}>
          <input
            type="checkbox"
            checked={halfOnSave}
            onChange={(e) => setHalfOnSave(e.target.checked)}
            className="accent-[#C8A25A]"
          />
          Half damage on {spell.saveAbility ?? "DEX"} save
        </label>
        <button
          type="button"
          onClick={() => void handlePlaceTemplate()}
          className="inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-bold cursor-pointer"
          style={{ background: "#1E242B", border: "1px solid #C8A25A", color: "#E6C880" }}
        >
          <Crosshair className="w-3.5 h-3.5" />
          Target AoE
        </button>
      </div>

      {statusMsg && (
        <div className="text-[11px]" style={{ color: "#9CA5B0" }}>
          {statusMsg}
        </div>
      )}

      {/* Resolution Table */}
      {targets.length > 0 && (
        <div className="space-y-1.5 pt-1" style={{ borderTop: "1px solid #323A44" }}>
          {targets.map((row, idx) => {
            const finalDmg = computeFinalDamage(rawDamage, row.saved, halfOnSave, row.modifier);
            return (
              <div
                key={row.vitals.tokenId}
                className="flex items-center justify-between gap-1.5 rounded px-2 py-1.5 text-xs tabular-nums"
                style={{ background: "#1E242B", border: "1px solid #323A44" }}
              >
                <span className="font-semibold truncate max-w-[96px]">{row.vitals.name}</span>
                <button
                  type="button"
                  onClick={() =>
                    setTargets((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, saved: !r.saved } : r))
                    )
                  }
                  className="px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer"
                  style={{
                    background: row.saved ? "rgba(60,163,112,0.2)" : "rgba(201,59,59,0.2)",
                    color: row.saved ? "#3CA370" : "#F87171",
                  }}
                >
                  {row.saved ? `SAVE (${row.saveRoll})` : `FAIL (${row.saveRoll})`}
                </button>
                <select
                  value={row.modifier}
                  onChange={(e) =>
                    setTargets((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, modifier: e.target.value as DamageModifier } : r
                      )
                    )
                  }
                  className="rounded px-1 py-0.5 text-[10px]"
                  style={{ background: "#14181C", border: "1px solid #323A44", color: "#F0EAE0" }}
                >
                  <option value="none">Normal</option>
                  <option value="resist">Resist ½</option>
                  <option value="immune">Immune</option>
                  <option value="vulnerable">Vuln ×2</option>
                </select>
                <span className="font-bold text-right min-w-[34px]" style={{ color: finalDmg > 0 ? "#F87171" : "#9CA5B0" }}>
                  -{finalDmg}
                </span>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => void handleApplyAll()}
            className="w-full flex items-center justify-center gap-1.5 rounded py-2 text-xs font-bold uppercase tracking-wider cursor-pointer"
            style={{ background: "#C8A25A", color: "#14181C" }}
          >
            <Flame className="w-3.5 h-3.5" />
            Apply Damage + VFX
          </button>
        </div>
      )}
    </div>
  );
}
