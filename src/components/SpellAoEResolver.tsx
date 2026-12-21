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
  rawD20: number;
  saveBonus: number;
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

const KNOWN_DAMAGE_TYPES = [
  "fire",
  "cold",
  "frost",
  "lightning",
  "thunder",
  "acid",
  "poison",
  "necrotic",
  "radiant",
  "psychic",
  "force",
];

function inferSpellDamageType(spell: SpellVfxEntry): string | undefined {
  const haystack = `${spell.name} ${spell.keywords.join(" ")}`.toLowerCase();
  const match = KNOWN_DAMAGE_TYPES.find((t) => haystack.includes(t));
  if (match === "frost") return "cold";
  return match;
}

function inferDamageModifier(
  vitals: TokenVitals,
  damageType?: string
): DamageModifier {
  if (!damageType) return "none";
  const norm = damageType.toLowerCase();
  const has = (list?: string[]) =>
    Boolean(list?.some((entry) => entry.toLowerCase().includes(norm)));
  if (has(vitals.immunities)) return "immune";
  if (has(vitals.vulnerabilities)) return "vulnerable";
  if (has(vitals.resistances)) return "resist";
  return "none";
}

function getSaveBonusFallback(vitals: TokenVitals): number {
  if (typeof vitals.initBonus === "number") return vitals.initBonus;
  return 0;
}

export default function SpellAoEResolver({
  defaultSaveDc,
  partyVitals,
  transport,
  onApplyTokenVitals,
  onTriggerVfxRoll,
}: SpellAoEResolverProps) {
  const [selectedId, setSelectedId] = useState<string>("fireball");
  const [saveDcOverride, setSaveDcOverride] = useState<number | null>(null);
  const [rawDamage, setRawDamage] = useState<number>(28);
  const [halfOnSave, setHalfOnSave] = useState<boolean>(true);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [statusMsg, setStatusMsg] = useState<string>("");

  const saveDc = saveDcOverride ?? (defaultSaveDc || 15);

  const spell = AOE_SPELLS.find((s) => s.id === selectedId) ?? AOE_SPELLS[0];

  const rollTargetRow = (v: TokenVitals): TargetRow => {
    const d20 = Math.floor(Math.random() * 20) + 1;
    const bonus = spell.saveAbility === "DEX" ? getSaveBonusFallback(v) : 0;
    const total = d20 + bonus;
    const inferred = inferDamageModifier(v, inferSpellDamageType(spell));
    return {
      vitals: v,
      rawD20: d20,
      saveBonus: bonus,
      saveRoll: total,
      saved: total >= saveDc,
      modifier: inferred,
    };
  };

  const handlePlaceTemplate = async () => {
    await clearLocalAoETemplate(templateId);
    if (transport === "owlbear") {
      const placed = await spawnLocalAoETemplate(spell);
      if (placed) {
        setTemplateId(placed.itemId);
        const found = await detectTokensInAoE(
          placed.center,
          placed.radiusPx,
          placed.shape,
          placed.widthPx
        );
        const list = found.length > 0 ? found : partyVitals;
        setTargets(list.map(rollTargetRow));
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
    setTargets(fallbackList.map(rollTargetRow));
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
    <div className="space-y-2.5 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-3 text-[#F5ECD7]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Sparkles className="h-3.5 w-3.5 text-[#D9A441]" />
          <span>AoE Spell &amp; Save DC Resolver</span>
        </div>
        {templateId && (
          <button
            type="button"
            onClick={() => {
              void clearLocalAoETemplate(templateId);
              setTemplateId(null);
            }}
            className="flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#9E1B1B]/60 bg-[#9E1B1B]/25 px-2 py-0.5 text-[11px] font-semibold text-[#FCA5A5] hover:bg-[#9E1B1B]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
          >
            <Trash2 className="h-3 w-3" />
            Clear AoE
          </button>
        )}
      </div>

      {/* Spell selector (full width for 440px popover) + DC & Damage row */}
      <div className="space-y-1.5 text-xs">
        <select
          aria-label="Select AoE spell"
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="w-full rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 font-semibold text-[#F5ECD7] focus:border-[#D9A441] focus:outline-none"
        >
          {AOE_SPELLS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.aoeFeet}ft {s.aoeShape})
            </option>
          ))}
        </select>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex items-center justify-between gap-2 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 focus-within:border-[#D9A441]">
            <span className="text-[11px] font-bold text-[#B5A48B]">Save DC</span>
            <input
              type="number"
              value={saveDc}
              onChange={(e) => setSaveDcOverride(Number(e.target.value) || 10)}
              className="w-14 bg-transparent text-right font-bold tabular-nums text-[#F5ECD7] focus:outline-none"
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 focus-within:border-[#D9A441]">
            <span className="text-[11px] font-bold text-[#B5A48B]">Damage</span>
            <input
              type="number"
              value={rawDamage}
              onChange={(e) => setRawDamage(Math.max(0, Number(e.target.value) || 0))}
              className="w-16 bg-transparent text-right font-bold tabular-nums text-[#F5ECD7] focus:outline-none"
            />
          </label>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#B5A48B]">
          <input
            type="checkbox"
            checked={halfOnSave}
            onChange={(e) => setHalfOnSave(e.target.checked)}
            className="accent-[#D9A441]"
          />
          Half damage on {spell.saveAbility ?? "DEX"} save
        </label>
        <button
          type="button"
          onClick={() => void handlePlaceTemplate()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[2px] border border-[#D9A441] bg-[#261E1A] px-2.5 py-1 text-xs font-bold text-[#D9A441] hover:bg-[#D9A441]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
        >
          <Crosshair className="h-3.5 w-3.5" />
          Target AoE
        </button>
      </div>

      {statusMsg && (
        <div className="text-[11px] text-[#B5A48B]">{statusMsg}</div>
      )}

      {/* Resolution Table */}
      {targets.length > 0 && (
        <div className="space-y-1.5 border-t border-[#3E2F25] pt-2">
          {targets.map((row, idx) => {
            const finalDmg = computeFinalDamage(rawDamage, row.saved, halfOnSave, row.modifier);
            return (
              <div
                key={row.vitals.tokenId}
                className="flex items-center justify-between gap-1.5 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1.5 text-xs tabular-nums"
              >
                <span className="min-w-0 flex-1 truncate font-semibold text-[#F5ECD7]">
                  {row.vitals.name}
                </span>
                <input
                  type="number"
                  min={-10}
                  max={20}
                  value={row.saveBonus}
                  onChange={(e) => {
                    const nextBonus = parseInt(e.target.value, 10) || 0;
                    setTargets((prev) =>
                      prev.map((r, i) => {
                        if (i !== idx) return r;
                        const nextTotal = r.rawD20 + nextBonus;
                        return {
                          ...r,
                          saveBonus: nextBonus,
                          saveRoll: nextTotal,
                          saved: nextTotal >= saveDc,
                        };
                      })
                    );
                  }}
                  title={`${spell.saveAbility ?? "Save"} bonus for ${row.vitals.name}`}
                  aria-label={`${row.vitals.name} save bonus`}
                  className="w-10 shrink-0 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-1 py-0.5 text-center text-[11px] font-bold tabular-nums text-[#D9A441] focus:border-[#D9A441] focus:outline-none"
                />
                <button
                  type="button"
                  aria-pressed={row.saved}
                  onClick={() =>
                    setTargets((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, saved: !r.saved } : r))
                    )
                  }
                  className={[
                    "shrink-0 cursor-pointer rounded-[2px] border px-1.5 py-0.5 text-[11px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]",
                    row.saved
                      ? "border-[#5D7A52]/70 bg-[#2C3E2A]/60 text-[#B8D4AD]"
                      : "border-[#9E1B1B]/80 bg-[#9E1B1B]/30 text-[#FCA5A5]",
                  ].join(" ")}
                >
                  {row.saved ? `SAVE (${row.saveRoll})` : `FAIL (${row.saveRoll})`}
                </button>
                <select
                  aria-label={`Damage modifier for ${row.vitals.name}`}
                  value={row.modifier}
                  onChange={(e) =>
                    setTargets((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, modifier: e.target.value as DamageModifier } : r
                      )
                    )
                  }
                  className="shrink-0 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-1.5 py-0.5 text-[11px] text-[#F5ECD7] focus:border-[#D9A441] focus:outline-none"
                >
                  <option value="none">Normal</option>
                  <option value="resist">Resist ½</option>
                  <option value="immune">Immune</option>
                  <option value="vulnerable">Vuln ×2</option>
                </select>
                <span
                  className={[
                    "min-w-[34px] shrink-0 text-right font-bold",
                    finalDmg > 0 ? "text-[#FCA5A5]" : "text-[#B5A48B]",
                  ].join(" ")}
                >
                  -{finalDmg}
                </span>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => void handleApplyAll()}
            className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-[#D9A441] bg-[#D9A441] py-2 text-xs font-bold uppercase tracking-wider text-[#120E0D] hover:bg-[#E7B657] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5ECD7]"
          >
            <Flame className="h-3.5 w-3.5" />
            {onTriggerVfxRoll ? "Apply Damage + VFX" : "Apply Damage"}
          </button>
        </div>
      )}
    </div>
  );
}
