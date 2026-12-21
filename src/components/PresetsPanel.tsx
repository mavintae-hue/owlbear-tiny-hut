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
import InspirationIcon from "./InspirationIcon";
import {
  DAMAGE_TYPE_META,
  DAMAGE_TYPES_LIST,
  DIE_SIDES_LIST,
} from "@/lib/constants";
import { formatSigned, getDamageLabel } from "@/lib/diceEngine";
import {
  ActionCategory,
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
  onToggleBuff: (key: "bless" | "guidance" | "huntersMark" | "rage" | "inspiration") => void;
  onSetRageBonus: (bonus: 1 | 2 | 3 | 4) => void;
  onRollHit: (preset: ActionPreset, mode: HitMode) => void;
  onRollDamage: (preset: ActionPreset, isCrit: boolean, castLevel?: number) => void;
  onRollCombo: (preset: ActionPreset, mode: HitMode, castLevel?: number) => void;
  onSavePreset: (preset: ActionPreset) => void;
  onDeletePreset: (id: string) => void;
}

function createEmptyGroup(
  sides: DieSides = 8,
  damageType: DamageType = "slashing"
): DamageDiceGroup {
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
    category: "action",
    range: "5 ft.",
    hasHit: true,
    hitBonus: 5,
    groups: [createEmptyGroup(8, "slashing")],
    flatModifier: 3,
    notes: "",
  };
}

const SIMPLE_BUFF_CHIPS: {
  key: "bless" | "guidance" | "huntersMark";
  label: string;
  hint: string;
}[] = [
  { key: "bless", label: "Bless +1d4", hint: "Adds +1d4 to Hit & Saving Throws" },
  { key: "guidance", label: "Guidance +1d4", hint: "Adds +1d4 to Ability & Skill Checks" },
  { key: "huntersMark", label: "Mark/Hex +1d6", hint: "Adds +1d6 damage to weapon attacks" },
];

const CATEGORY_TABS: { id: "all" | ActionCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "action", label: "Action" },
  { id: "bonus", label: "Bonus" },
  { id: "spell", label: "Spell" },
  { id: "reaction", label: "Reaction" },
];

const CATEGORY_BADGE: Record<ActionCategory, { label: string; cls: string }> = {
  action: {
    label: "Action",
    cls: "border-[#D9A441]/40 bg-[#D9A441]/14 text-[#F3CA6B]",
  },
  bonus: {
    label: "Bonus",
    cls: "border-[#FB923C]/45 bg-[#FB923C]/16 text-[#FDBA74]",
  },
  spell: {
    label: "Spell",
    cls: "border-[#9E1B1B]/70 bg-[#2A1416] text-[#F5ECD7]",
  },
  reaction: {
    label: "Reaction",
    cls: "border-[#D9A441]/55 bg-[#261E1A] text-[#D9A441]",
  },
};

export default function PresetsPanel({
  presets,
  critRule,
  globalHitMode,
  buffs,
  onToggleBuff,
  onSetRageBonus,
  onRollHit,
  onRollDamage,
  onRollCombo,
  onSavePreset,
  onDeletePreset,
}: PresetsPanelProps) {
  const [editing, setEditing] = useState<ActionPreset | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<"all" | ActionCategory>("all");
  const [castLevels, setCastLevels] = useState<Record<string, number>>({});

  const openNew = () => {
    setIsNew(true);
    setEditing(createBlankPreset());
  };

  const openEdit = (preset: ActionPreset) => {
    setIsNew(false);
    setEditing({
      ...preset,
      category: preset.category ?? (preset.spellLevel ? "spell" : "action"),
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
      category: editing.category ?? (editing.spellLevel ? "spell" : "action"),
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

  const filteredPresets =
    categoryFilter === "all"
      ? presets
      : presets.filter(
          (p) => (p.category ?? (p.spellLevel ? "spell" : "action")) === categoryFilter
        );

  return (
    <section aria-label="Action Presets" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold tracking-wide text-[#F5ECD7]">
            Combat Actions &amp; Spells
          </h2>
          <p className="text-[11px] text-[#B5A48B]">
            Mixed-dice presets · Crit:{" "}
            <span className="font-semibold text-[#D9A441]">
              {critRule === "crunchy" ? "Crunchy (Max+Roll)" : "5e Double Dice"}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1 rounded-lg border border-[#D9A441]/60 bg-gradient-to-b from-[#B91C1C] to-[#8C1414] px-2.5 py-1.5 text-xs font-bold text-[#F5ECD7] shadow-sm transition-colors hover:from-[#C82828] hover:to-[#9E1B1B]"
        >
          <Plus className="h-3.5 w-3.5 text-[#D9A441]" />
          <span>New preset</span>
        </button>
      </div>
      <div className="dnd-rule" />

      {/* D&D Beyond-style Category Filter Bar */}
      <div className="flex flex-wrap items-center gap-1">
        {CATEGORY_TABS.map((cat) => {
          const count =
            cat.id === "all"
              ? presets.length
              : presets.filter(
                  (p) => (p.category ?? (p.spellLevel ? "spell" : "action")) === cat.id
                ).length;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={[
                "rounded-[2px] border px-2 py-1 text-[11px] font-bold tabular-nums transition-colors",
                categoryFilter === cat.id
                  ? "border-[#D9A441] bg-[#9E1B1B]/45 text-[#F5ECD7]"
                  : "border-[#3E2F25] bg-[#1C1614] text-[#B5A48B] hover:border-[#6B523E] hover:text-[#F5ECD7]",
              ].join(" ")}
            >
              {cat.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Combat Buff Toggles + Rage (+1/+2/+3/+4) + Ornate Heroic Inspiration */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SIMPLE_BUFF_CHIPS.map((b) => {
          const active = buffs[b.key];
          return (
            <button
              key={b.key}
              type="button"
              title={b.hint}
              onClick={() => onToggleBuff(b.key)}
              className={[
                "rounded-[2px] border px-2.5 py-0.5 text-[10.5px] font-bold transition-colors",
                active
                  ? "border-[#D9A441] bg-[#D9A441]/22 text-[#D9A441]"
                  : "border-[#3E2F25] bg-[#1C1614] text-[#B5A48B] hover:border-[#6B523E] hover:text-[#F5ECD7]",
              ].join(" ")}
            >
              {b.label}
            </button>
          );
        })}

        {/* Rage Toggle + Selectable +1 / +2 / +3 / +4 Bonus */}
        <div
          className={[
            "inline-flex items-center overflow-hidden rounded-[2px] border transition-colors",
            buffs.rage
              ? "border-[#9E1B1B] bg-[#9E1B1B]/35"
              : "border-[#3E2F25] bg-[#1C1614]",
          ].join(" ")}
        >
          <button
            type="button"
            title="Toggle Barbarian Rage damage bonus"
            onClick={() => onToggleBuff("rage")}
            className={[
              "px-2.5 py-0.5 text-[10.5px] font-bold",
              buffs.rage ? "text-[#FCA5A5]" : "text-[#B5A48B] hover:text-[#F5ECD7]",
            ].join(" ")}
          >
            {`Rage +${buffs.rageBonus}`}
          </button>
          <div className="flex items-center border-l border-[#3E2F25]/80">
            {([1, 2, 3, 4] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                aria-label={`Set Rage bonus to +${lvl}`}
                onClick={() => onSetRageBonus(lvl)}
                className={[
                  "px-1.5 py-0.5 text-[10px] font-black tabular-nums transition-colors",
                  buffs.rageBonus === lvl && buffs.rage
                    ? "bg-[#C82828] text-white"
                    : buffs.rageBonus === lvl
                    ? "text-[#D9A441]"
                    : "text-[#B5A48B] hover:text-[#F5ECD7]",
                ].join(" ")}
              >
                {`+${lvl}`}
              </button>
            ))}
          </div>
        </div>

        {/* Ornate Heroic Inspiration Emblem */}
        <button
          type="button"
          title={
            buffs.inspiration
              ? "Heroic Inspiration Active (click to spend)"
              : "Grant Heroic Inspiration"
          }
          onClick={() => onToggleBuff("inspiration")}
          className={[
            "inline-flex items-center gap-1.5 rounded-[2px] border px-2.5 py-0.5 text-[10.5px] font-bold transition-all",
            buffs.inspiration
              ? "border-[#D9A441] bg-gradient-to-r from-[#D9A441]/25 to-[#9E1B1B]/25 text-[#F5ECD7] shadow-sm"
              : "border-[#3E2F25] bg-[#1C1614] text-[#B5A48B] hover:border-[#D9A441]/60 hover:text-[#F5ECD7]",
          ].join(" ")}
        >
          <InspirationIcon active={buffs.inspiration} className="h-4 w-4" />
          <span>Inspiration</span>
        </button>
      </div>

      {/* Inline Editor Drawer */}
      {editing && (
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-3 rounded-[2px] border border-[#D9A441]/60 bg-[#1C1614] p-3.5 shadow-lg"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xs font-bold tracking-wide text-[#D9A441]">
              {isNew ? "Forge Multi-Dice Preset" : `Edit "${editing.name}"`}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="text-[#B5A48B] hover:text-[#F5ECD7]"
              aria-label="Close preset editor"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <input
              type="text"
              required
              maxLength={48}
              placeholder="Action name (e.g. Flame Tongue)"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              className="rounded-md border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs text-[#F5ECD7] focus:border-[#D9A441] focus:outline-none sm:col-span-2"
            />
            <select
              value={editing.category ?? "action"}
              onChange={(e) =>
                setEditing({ ...editing, category: e.target.value as ActionCategory })
              }
              aria-label="Action category"
              className="rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1.5 text-xs font-semibold text-[#D9A441]"
            >
              <option value="action">Action</option>
              <option value="bonus">Bonus Action</option>
              <option value="spell">Spell</option>
              <option value="reaction">Reaction</option>
            </select>
            <input
              type="text"
              maxLength={24}
              placeholder="Range (5 ft.)"
              value={editing.range}
              onChange={(e) => setEditing({ ...editing, range: e.target.value })}
              className="rounded-md border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs text-[#F5ECD7] focus:border-[#D9A441] focus:outline-none"
            />
          </div>

          {/* Attack Roll Toggle + Hit Bonus + Flat Modifier */}
          <div className="grid grid-cols-3 gap-2">
            <label className="flex items-center gap-1.5 rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1.5 text-[11px] text-[#F5ECD7]">
              <input
                type="checkbox"
                checked={editing.hasHit}
                onChange={(e) => setEditing({ ...editing, hasHit: e.target.checked })}
                className="accent-[#D9A441]"
              />
              <span>Attack Roll</span>
            </label>

            <label className="flex items-center justify-between gap-1 rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1.5 text-[11px] text-[#B5A48B] focus-within:border-[#D9A441]">
              <span>Hit</span>
              <input
                type="number"
                disabled={!editing.hasHit}
                value={editing.hitBonus}
                onChange={(e) =>
                  setEditing({ ...editing, hitBonus: parseInt(e.target.value, 10) || 0 })
                }
                className="w-12 bg-transparent text-right font-bold tabular-nums text-[#F5ECD7] focus:outline-none disabled:opacity-40"
              />
            </label>

            <label className="flex items-center justify-between gap-1 rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1.5 text-[11px] text-[#B5A48B] focus-within:border-[#D9A441]">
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
                className="w-12 bg-transparent text-right font-bold tabular-nums text-[#F5ECD7] focus:outline-none"
              />
            </label>
          </div>

          {/* Optional Spell Upcast config */}
          <div className="grid grid-cols-3 gap-2">
            <label className="flex items-center justify-between gap-1 rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[11px] text-[#B5A48B] focus-within:border-[#D9A441]">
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
                    category: valid ? "spell" : editing.category,
                    spellLevel: valid,
                    upcastDiceCount: valid ? (editing.upcastDiceCount ?? 1) : undefined,
                    upcastDieSides: valid
                      ? (editing.upcastDieSides ?? editing.groups[0]?.sides ?? 6)
                      : undefined,
                  });
                }}
                className="w-10 bg-transparent text-right font-bold tabular-nums text-[#DDD6FE] focus:outline-none"
              />
            </label>
            <label className="flex items-center justify-between gap-1 rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[11px] text-[#B5A48B] focus-within:border-[#D9A441]">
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
                className="w-10 bg-transparent text-right font-bold tabular-nums text-[#F5ECD7] focus:outline-none disabled:opacity-40"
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
              className="rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-xs font-bold text-[#D9A441] disabled:opacity-40"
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
              <span className="text-[11px] font-semibold text-[#B5A48B]">
                Damage dice groups
              </span>
              <div className="flex flex-wrap gap-1">
                {([4, 6, 8, 10, 12] as DieSides[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => addGroup(s)}
                    className="rounded border border-[#3E2F25] bg-[#120E0D] px-1.5 py-0.5 text-[10px] font-semibold text-[#D9A441] hover:border-[#D9A441]"
                  >
                    {`+d${s}`}
                  </button>
                ))}
              </div>
            </div>

            {editing.groups.map((grp) => (
              <div
                key={grp.id}
                className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#3E2F25] bg-[#120E0D] p-2"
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
                  className="w-11 rounded border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1 text-center text-xs font-bold tabular-nums text-[#F5ECD7]"
                />
                <select
                  value={grp.sides}
                  onChange={(e) =>
                    updateGroup(grp.id, { sides: Number(e.target.value) as DieSides })
                  }
                  aria-label="Die type"
                  className="rounded border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1 text-xs font-bold text-[#D9A441]"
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
                  className="min-w-[100px] flex-1 rounded border border-[#3E2F25] bg-[#1C1614] px-2 py-1 text-xs text-[#F5ECD7]"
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
                    className="w-20 rounded border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1 text-xs text-[#F5ECD7]"
                  />
                )}

                {editing.groups.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeGroup(grp.id)}
                    aria-label="Remove dice group"
                    className="rounded p-1 text-[#B5A48B] hover:text-[#C82828]"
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
            className="rounded-md border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs text-[#F5ECD7] focus:border-[#D9A441] focus:outline-none"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-md border border-[#3E2F25] px-3 py-1.5 text-xs text-[#B5A48B] hover:text-[#F5ECD7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-[#D9A441] px-3.5 py-1.5 text-xs font-bold text-[#120E0D] hover:bg-[#E7B657]"
            >
              Save preset
            </button>
          </div>
        </form>
      )}

      {/* Preset Cards List */}
      {filteredPresets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#3E2F25] bg-[#1C1614]/70 p-6 text-center text-xs text-[#B5A48B]">
          No presets in this category yet. Click &ldquo;New preset&rdquo; or import your D&amp;D Beyond PDF in the Sheet tab.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filteredPresets.map((preset) => {
            const cat: ActionCategory =
              preset.category ?? (preset.spellLevel ? "spell" : "action");
            const badge = CATEGORY_BADGE[cat];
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
                className="flex flex-col gap-2.5 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-3 shadow-sm transition-colors hover:border-[#6B523E]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Swords className="h-3.5 w-3.5 shrink-0 text-[#D9A441]" />
                      <h3 className="truncate text-sm font-bold text-[#F5ECD7]">
                        {preset.name}
                      </h3>
                      <span
                        className={[
                          "rounded border px-1.5 py-0.5 text-[9.5px] font-bold",
                          badge.cls,
                        ].join(" ")}
                      >
                        {badge.label}
                      </span>
                      {preset.spellLevel && (
                        <span className="rounded-[2px] border border-[#D9A441]/45 bg-[#261E1A] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#D9A441]">
                          Lv {activeCastLevel}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] tabular-nums text-[#B5A48B]">
                      {preset.range}
                      {preset.notes ? ` · ${preset.notes}` : ""}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(preset)}
                      aria-label={`Edit ${preset.name}`}
                      className="rounded p-1 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#F5ECD7]"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePreset(preset.id)}
                      aria-label={`Delete ${preset.name}`}
                      className="rounded p-1 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#C82828]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Upcast level selector pills */}
                {preset.spellLevel && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-semibold text-[#B5A48B]">Cast at:</span>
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
                          "rounded-[2px] px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors",
                          activeCastLevel === lvl
                            ? "border border-[#D9A441] bg-[#9E1B1B]/65 text-[#F5ECD7]"
                            : "border border-[#3E2F25] bg-[#120E0D] text-[#B5A48B] hover:text-[#F5ECD7]",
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
                        className="rounded-[2px] px-2 py-0.5 font-semibold"
                        style={{ backgroundColor: meta.bg, color: meta.color }}
                      >
                        {`${grp.count + bonusDice}d${grp.sides} ${getDamageLabel(grp)}`}
                      </span>
                    );
                  })}
                  {preset.flatModifier !== 0 && (
                    <span className="rounded-[2px] bg-white/8 px-2 py-0.5 font-semibold text-[#F5ECD7]">
                      {formatSigned(preset.flatModifier)}
                    </span>
                  )}
                </div>

                {/* Action roll bar */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#3E2F25]/80 pt-2">
                  {preset.hasHit && (
                    <div className="inline-flex overflow-hidden rounded-[2px] border border-[#3E2F25] bg-[#120E0D]">
                      <button
                        type="button"
                        onClick={() => onRollHit(preset, globalHitMode)}
                        className="px-2.5 py-1.5 text-xs font-bold tabular-nums text-[#F5ECD7] transition-colors hover:bg-[#261E1A] hover:text-[#D9A441]"
                      >
                        Hit {formatSigned(preset.hitBonus)}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRollHit(preset, "adv")}
                        title="Roll Hit with Advantage"
                        className="border-l border-[#3E2F25] px-2 py-1.5 text-[11px] font-bold text-[#B8D4AD] transition-colors hover:bg-[#2C3E2A]/60"
                      >
                        Adv
                      </button>
                      <button
                        type="button"
                        onClick={() => onRollHit(preset, "disadv")}
                        title="Roll Hit with Disadvantage"
                        className="border-l border-[#3E2F25] px-2 py-1.5 text-[11px] font-bold text-[#FCA5A5] transition-colors hover:bg-[#9E1B1B]/30"
                      >
                        Dis
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onRollDamage(preset, false, activeCastLevel)}
                    className="inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs font-bold text-[#F5ECD7] transition-colors hover:border-[#D9A441]/70 hover:text-[#D9A441]"
                  >
                    <Flame className="h-3.5 w-3.5 text-[#D9A441]" />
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
                    className="inline-flex items-center gap-1 rounded-[2px] border border-[#9E1B1B]/80 bg-[#9E1B1B]/28 px-2.5 py-1.5 text-xs font-bold text-[#FCA5A5] transition-colors hover:bg-[#9E1B1B]/45"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Crit</span>
                  </button>

                  {preset.hasHit && (
                    <button
                      type="button"
                      onClick={() => onRollCombo(preset, globalHitMode, activeCastLevel)}
                      title="Roll Hit + Damage together (auto-crits on Nat 20)"
                      className="ml-auto inline-flex items-center gap-1 rounded-[2px] border border-[#D9A441] bg-[#D9A441] px-2.5 py-1.5 text-xs font-bold text-[#120E0D] transition-colors hover:bg-[#E7B657]"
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
