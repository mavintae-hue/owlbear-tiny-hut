"use client";

import React, { useState } from "react";
import {
  Edit2,
  Flame,
  Plus,
  Sparkles,
  Swords,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  DAMAGE_TYPE_META,
  DAMAGE_TYPES_LIST,
  DIE_SIDES_LIST,
} from "@/lib/constants";
import { formatSigned, getDamageLabel } from "@/lib/diceEngine";
import {
  ActionPreset,
  CombatBuffs,
  CritRule,
  DamageDiceGroup,
  DamageType,
  DieSides,
  HitMode,
} from "@/lib/types";

interface PresetsPanelProps {
  presets: ActionPreset[];
  critRule: CritRule;
  globalHitMode: HitMode;
  buffs: CombatBuffs;
  onToggleBuff: (key: keyof CombatBuffs) => void;
  onRollHit: (preset: ActionPreset, mode: HitMode) => void;
  onRollDamage: (preset: ActionPreset, isCrit: boolean, castLevel?: number) => void;
  onRollCombo: (preset: ActionPreset, mode: HitMode, castLevel?: number) => void;
  onSavePreset: (preset: ActionPreset) => void;
  onDeletePreset: (id: string) => void;
}

function createEmptyGroup(sides: DieSides = 8, damageType: DamageType = "slashing"): DamageDiceGroup {
  return {
    id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    count: 1,
    sides,
    damageType,
  };
}

function createBlankPreset(): ActionPreset {
  return {
    id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: "",
    range: "5 ft.",
    hasHit: true,
    hitBonus: 5,
    groups: [createEmptyGroup(8, "slashing")],
    flatModifier: 3,
    notes: "",
  };
}

const BUFF_CHIPS: { key: keyof CombatBuffs; label: string; hint: string }[] = [
  { key: "bless", label: "Bless +1d4", hint: "Adds +1d4 to Hit & Saving Throws" },
  { key: "guidance", label: "Guidance +1d4", hint: "Adds +1d4 to Ability & Skill Checks" },
  { key: "huntersMark", label: "Mark/Hex +1d6", hint: "Adds +1d6 damage to weapon attacks" },
  { key: "rage", label: "Rage +2", hint: "Adds +2 flat damage to weapon attacks" },
  { key: "inspiration", label: "Inspiration", hint: "Track Heroic Inspiration" },
];

export default function PresetsPanel({
  presets,
  critRule,
  globalHitMode,
  buffs,
  onToggleBuff,
  onRollHit,
  onRollDamage,
  onRollCombo,
  onSavePreset,
  onDeletePreset,
}: PresetsPanelProps) {
  const [editing, setEditing] = useState<ActionPreset | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [castLevels, setCastLevels] = useState<Record<string, number>>({});

  const openNew = () => {
    setIsNew(true);
    setEditing(createBlankPreset());
  };

  const openEdit = (preset: ActionPreset) => {
    setIsNew(false);
    setEditing({
      ...preset,
      groups: preset.groups.map((g) => ({ ...g })),
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    const safeGroups =
      editing.groups.length > 0 ? editing.groups : [createEmptyGroup(6, "slashing")];
    onSavePreset({
      ...editing,
      name: editing.name.trim(),
      range: editing.range.trim() || "5 ft.",
      notes: editing.notes.trim(),
      groups: safeGroups,
      upcastDiceCount: editing.spellLevel ? (editing.upcastDiceCount ?? 1) : undefined,
      upcastDieSides: editing.spellLevel
        ? (editing.upcastDieSides ?? safeGroups[0].sides)
        : undefined,
    });
    setEditing(null);
  };

  const updateGroup = (id: string, patch: Partial<DamageDiceGroup>) => {
    if (!editing) return;
    setEditing({
      ...editing,
      groups: editing.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    });
  };

  const addGroup = (sides: DieSides = 6) => {
    if (!editing) return;
    setEditing({
      ...editing,
      groups: [...editing.groups, createEmptyGroup(sides, "fire")],
    });
  };

  const removeGroup = (id: string) => {
    if (!editing || editing.groups.length <= 1) return;
    setEditing({
      ...editing,
      groups: editing.groups.filter((g) => g.id !== id),
    });
  };

  return (
    <section aria-label="Action Presets" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-[#F2EFE9]">
            Action Presets
          </h2>
          <p className="text-[11px] text-[#939CAE]">
            Mixed-dice attacks &amp; spells · Crit:{" "}
            <span className="text-[#E8A838]">
              {critRule === "crunchy" ? "Crunchy (Max+Roll)" : "5e Double Dice"}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1 rounded-lg bg-[#E8A838] px-2.5 py-1.5 text-xs font-bold text-[#0F1117] transition-colors hover:bg-[#F3B94F]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New preset</span>
        </button>
      </div>

      {/* D&D Beyond-style Combat Buff Toggles */}
      <div className="flex flex-wrap items-center gap-1.5">
        {BUFF_CHIPS.map((b) => {
          const active = buffs[b.key];
          return (
            <button
              key={b.key}
              type="button"
              title={b.hint}
              onClick={() => onToggleBuff(b.key)}
              className={[
                "rounded-full border px-2.5 py-1 text-[10.5px] font-bold transition-colors",
                active
                  ? "border-[#E8A838] bg-[#E8A838]/20 text-[#FACC15]"
                  : "border-[#283042] bg-[#171B24] text-[#939CAE] hover:border-[#3A4660] hover:text-[#F2EFE9]",
              ].join(" ")}
            >
              {b.label}
            </button>
          );
        })}
      </div>

      {/* Inline Editor Drawer */}
      {editing && (
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-3 rounded-xl border border-[#E8A838]/60 bg-[#171B24] p-3.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-[#E8A838]">
              {isNew ? "Create Multi-Dice Preset" : `Edit "${editing.name}"`}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="text-[#939CAE] hover:text-[#F2EFE9]"
              aria-label="Close preset editor"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="text"
              required
              maxLength={48}
              placeholder="Action name (e.g. Flame Tongue)"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              className="rounded-md border border-[#283042] bg-[#0F1117] px-2.5 py-1.5 text-xs text-[#F2EFE9] focus:border-[#E8A838] focus:outline-none sm:col-span-2"
            />
            <input
              type="text"
              maxLength={24}
              placeholder="Range (5 ft.)"
              value={editing.range}
              onChange={(e) => setEditing({ ...editing, range: e.target.value })}
              className="rounded-md border border-[#283042] bg-[#0F1117] px-2.5 py-1.5 text-xs text-[#F2EFE9] focus:border-[#E8A838] focus:outline-none"
            />
          </div>

          {/* Attack Roll Toggle + Hit Bonus + Flat Modifier */}
          <div className="grid grid-cols-3 gap-2">
            <label className="flex items-center gap-1.5 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1.5 text-[11px] text-[#F2EFE9]">
              <input
                type="checkbox"
                checked={editing.hasHit}
                onChange={(e) => setEditing({ ...editing, hasHit: e.target.checked })}
                className="accent-[#E8A838]"
              />
              <span>Attack Roll</span>
            </label>

            <label className="flex items-center justify-between gap-1 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1.5 text-[11px] text-[#939CAE]">
              <span>Hit</span>
              <input
                type="number"
                disabled={!editing.hasHit}
                value={editing.hitBonus}
                onChange={(e) =>
                  setEditing({ ...editing, hitBonus: parseInt(e.target.value, 10) || 0 })
                }
                className="w-12 bg-transparent text-right font-bold tabular-nums text-[#F2EFE9] focus:outline-none disabled:opacity-40"
              />
            </label>

            <label className="flex items-center justify-between gap-1 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1.5 text-[11px] text-[#939CAE]">
              <span>Flat Mod</span>
              <input
                type="number"
                value={editing.flatModifier}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    flatModifier: parseInt(e.target.value, 10) || 0,
                  })
                }
                className="w-12 bg-transparent text-right font-bold tabular-nums text-[#F2EFE9] focus:outline-none"
              />
            </label>
          </div>

          {/* Optional Spell Upcast config */}
          <div className="grid grid-cols-3 gap-2">
            <label className="flex items-center justify-between gap-1 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-[11px] text-[#939CAE]">
              <span>Spell Lv</span>
              <input
                type="number"
                min={0}
                max={9}
                placeholder="—"
                value={editing.spellLevel ?? ""}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  const valid = v >= 1 && v <= 9 ? v : undefined;
                  setEditing({
                    ...editing,
                    spellLevel: valid,
                    upcastDiceCount: valid ? (editing.upcastDiceCount ?? 1) : undefined,
                    upcastDieSides: valid
                      ? (editing.upcastDieSides ?? editing.groups[0]?.sides ?? 6)
                      : undefined,
                  });
                }}
                className="w-10 bg-transparent text-right font-bold tabular-nums text-[#C4B5FD] focus:outline-none"
              />
            </label>
            <label className="flex items-center justify-between gap-1 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-[11px] text-[#939CAE]">
              <span>+Dice/Lv</span>
              <input
                type="number"
                min={0}
                max={6}
                disabled={!editing.spellLevel}
                value={editing.upcastDiceCount ?? 1}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    upcastDiceCount: Math.max(0, parseInt(e.target.value, 10) || 0),
                  })
                }
                className="w-10 bg-transparent text-right font-bold tabular-nums text-[#F2EFE9] focus:outline-none disabled:opacity-40"
              />
            </label>
            <select
              disabled={!editing.spellLevel}
              value={editing.upcastDieSides ?? 6}
              onChange={(e) =>
                setEditing({
                  ...editing,
                  upcastDieSides: Number(e.target.value) as DieSides,
                })
              }
              aria-label="Upcast die size"
              className="rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-xs font-bold text-[#E8A838] disabled:opacity-40"
            >
              {DIE_SIDES_LIST.map((s) => (
                <option key={s} value={s}>
                  {`d${s}/lvl`}
                </option>
              ))}
            </select>
          </div>

          {/* Multi-Dice Damage Groups */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#939CAE]">
                Damage dice groups
              </span>
              <div className="flex flex-wrap gap-1">
                {([4, 6, 8, 10, 12] as DieSides[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => addGroup(s)}
                    className="rounded border border-[#283042] bg-[#0F1117] px-1.5 py-0.5 text-[10px] font-semibold text-[#E8A838] hover:border-[#E8A838]"
                  >
                    {`+d${s}`}
                  </button>
                ))}
              </div>
            </div>

            {editing.groups.map((grp) => (
              <div
                key={grp.id}
                className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#283042] bg-[#0F1117] p-2"
              >
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={grp.count}
                  onChange={(e) =>
                    updateGroup(grp.id, {
                      count: Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 1)),
                    })
                  }
                  aria-label="Dice count"
                  className="w-11 rounded border border-[#283042] bg-[#171B24] px-1.5 py-1 text-center text-xs font-bold tabular-nums text-[#F2EFE9]"
                />
                <select
                  value={grp.sides}
                  onChange={(e) =>
                    updateGroup(grp.id, { sides: Number(e.target.value) as DieSides })
                  }
                  aria-label="Die type"
                  className="rounded border border-[#283042] bg-[#171B24] px-1.5 py-1 text-xs font-bold text-[#E8A838]"
                >
                  {DIE_SIDES_LIST.map((s) => (
                    <option key={s} value={s}>
                      {`d${s}`}
                    </option>
                  ))}
                </select>

                <select
                  value={grp.damageType}
                  onChange={(e) =>
                    updateGroup(grp.id, { damageType: e.target.value as DamageType })
                  }
                  aria-label="Damage type"
                  className="min-w-[100px] flex-1 rounded border border-[#283042] bg-[#171B24] px-2 py-1 text-xs text-[#F2EFE9]"
                >
                  {DAMAGE_TYPES_LIST.map((dt) => (
                    <option key={dt} value={dt}>
                      {DAMAGE_TYPE_META[dt].label}
                    </option>
                  ))}
                </select>

                {grp.damageType === "custom" && (
                  <input
                    type="text"
                    maxLength={18}
                    placeholder="Tag"
                    value={grp.customLabel ?? ""}
                    onChange={(e) => updateGroup(grp.id, { customLabel: e.target.value })}
                    className="w-20 rounded border border-[#283042] bg-[#171B24] px-1.5 py-1 text-xs text-[#F2EFE9]"
                  />
                )}

                {editing.groups.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeGroup(grp.id)}
                    aria-label="Remove dice group"
                    className="rounded p-1 text-[#939CAE] hover:text-[#E0533C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <input
            type="text"
            maxLength={90}
            placeholder="Notes (e.g. DC 15 DEX half, Versatile, Reach)"
            value={editing.notes}
            onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
            className="rounded-md border border-[#283042] bg-[#0F1117] px-2.5 py-1.5 text-xs text-[#F2EFE9] focus:border-[#E8A838] focus:outline-none"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-md border border-[#283042] px-3 py-1.5 text-xs text-[#939CAE] hover:text-[#F2EFE9]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-[#E8A838] px-3.5 py-1.5 text-xs font-bold text-[#0F1117] hover:bg-[#F3B94F]"
            >
              Save preset
            </button>
          </div>
        </form>
      )}

      {/* Preset Cards List */}
      {presets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#283042] bg-[#171B24]/60 p-6 text-center text-xs text-[#939CAE]">
          No presets yet. Create a multi-dice attack or import a D&amp;D Beyond PDF in the Sheet tab.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {presets.map((preset) => {
            const activeCastLevel = preset.spellLevel
              ? castLevels[preset.id] ?? preset.spellLevel
              : undefined;
            const extraLevels =
              preset.spellLevel && activeCastLevel
                ? Math.max(0, activeCastLevel - preset.spellLevel)
                : 0;

            return (
              <article
                key={preset.id}
                className="flex flex-col gap-2.5 rounded-xl border border-[#283042] bg-[#171B24] p-3 transition-colors hover:border-[#3A4660]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Swords className="h-3.5 w-3.5 shrink-0 text-[#E8A838]" />
                      <h3 className="truncate text-sm font-bold text-[#F2EFE9]">
                        {preset.name}
                      </h3>
                      {preset.spellLevel && (
                        <span className="rounded bg-[#8B6CE8]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#C4B5FD]">
                          Lv {activeCastLevel}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#939CAE]">
                      {preset.range}
                      {preset.notes ? ` · ${preset.notes}` : ""}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(preset)}
                      aria-label={`Edit ${preset.name}`}
                      className="rounded p-1 text-[#939CAE] hover:bg-[#202634] hover:text-[#F2EFE9]"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePreset(preset.id)}
                      aria-label={`Delete ${preset.name}`}
                      className="rounded p-1 text-[#939CAE] hover:bg-[#202634] hover:text-[#E0533C]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Upcast level selector pills (for spells) */}
                {preset.spellLevel && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-semibold text-[#939CAE]">Cast at:</span>
                    {Array.from(
                      { length: Math.min(5, 10 - preset.spellLevel) },
                      (_, idx) => (preset.spellLevel as number) + idx
                    ).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() =>
                          setCastLevels((prev) => ({ ...prev, [preset.id]: lvl }))
                        }
                        className={[
                          "rounded px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors",
                          activeCastLevel === lvl
                            ? "bg-[#8B6CE8] text-white"
                            : "border border-[#283042] bg-[#0F1117] text-[#939CAE] hover:text-[#F2EFE9]",
                        ].join(" ")}
                      >
                        Lv {lvl}
                      </button>
                    ))}
                  </div>
                )}

                {/* Damage-type dice pills preview */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                  {preset.groups.map((grp, idx) => {
                    const meta = DAMAGE_TYPE_META[grp.damageType];
                    const bonusDice =
                      idx === 0 &&
                      extraLevels > 0 &&
                      preset.upcastDiceCount &&
                      (preset.upcastDieSides ?? grp.sides) === grp.sides
                        ? extraLevels * preset.upcastDiceCount
                        : 0;
                    return (
                      <span
                        key={grp.id}
                        className="rounded-md px-2 py-0.5 font-semibold"
                        style={{ backgroundColor: meta.bg, color: meta.color }}
                      >
                        {`${grp.count + bonusDice}d${grp.sides} ${getDamageLabel(grp)}`}
                      </span>
                    );
                  })}
                  {preset.flatModifier !== 0 && (
                    <span className="rounded-md bg-white/8 px-2 py-0.5 font-semibold text-[#F2EFE9]">
                      {formatSigned(preset.flatModifier)}
                    </span>
                  )}
                </div>

                {/* Action roll bar: Hit (N / Adv / Dis) | Dmg | Crit | Roll All */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#283042]/80 pt-2">
                  {preset.hasHit && (
                    <div className="inline-flex overflow-hidden rounded-lg border border-[#283042] bg-[#0F1117]">
                      <button
                        type="button"
                        onClick={() => onRollHit(preset, globalHitMode)}
                        className="px-2.5 py-1.5 text-xs font-bold tabular-nums text-[#F2EFE9] transition-colors hover:bg-[#202634] hover:text-[#E8A838]"
                      >
                        Hit {formatSigned(preset.hitBonus)}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRollHit(preset, "adv")}
                        title="Roll Hit with Advantage"
                        className="border-l border-[#283042] px-2 py-1.5 text-[11px] font-bold text-[#4ADE80] transition-colors hover:bg-[#4ADE80]/15"
                      >
                        Adv
                      </button>
                      <button
                        type="button"
                        onClick={() => onRollHit(preset, "disadv")}
                        title="Roll Hit with Disadvantage"
                        className="border-l border-[#283042] px-2 py-1.5 text-[11px] font-bold text-[#F87171] transition-colors hover:bg-[#F87171]/15"
                      >
                        Dis
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onRollDamage(preset, false, activeCastLevel)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#283042] bg-[#0F1117] px-2.5 py-1.5 text-xs font-bold text-[#F2EFE9] transition-colors hover:border-[#E8A838]/70 hover:text-[#E8A838]"
                  >
                    <Flame className="h-3.5 w-3.5 text-[#FB923C]" />
                    <span>Dmg</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRollDamage(preset, true, activeCastLevel)}
                    title={
                      critRule === "crunchy"
                        ? "Crunchy Crit (Max base + Roll)"
                        : "Critical Hit (Double all dice)"
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E0533C]/50 bg-[#E0533C]/15 px-2.5 py-1.5 text-xs font-bold text-[#FCA5A5] transition-colors hover:bg-[#E0533C]/30"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Crit</span>
                  </button>

                  {preset.hasHit && (
                    <button
                      type="button"
                      onClick={() => onRollCombo(preset, globalHitMode, activeCastLevel)}
                      title="Roll Hit + Damage together (auto-crits on Nat 20)"
                      className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#E8A838] px-2.5 py-1.5 text-xs font-bold text-[#0F1117] transition-colors hover:bg-[#F3B94F]"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      <span>Roll All</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
