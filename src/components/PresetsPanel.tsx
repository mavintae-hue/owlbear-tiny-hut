"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Crosshair,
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
  onAimPreset?: (preset: ActionPreset) => void;
  aimedPresetId?: string | null;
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
    cls: "border-[var(--vtt-action)]/60 bg-[var(--vtt-action)]/15 text-[var(--vtt-action)]",
  },
  bonus: {
    label: "Bonus",
    cls: "border-[var(--vtt-bonus)]/60 bg-[var(--vtt-bonus)]/15 text-[var(--vtt-bonus)]",
  },
  spell: {
    label: "Spell",
    cls: "border-[var(--vtt-spell)]/60 bg-[var(--vtt-spell)]/15 text-[var(--vtt-spell)]",
  },
  reaction: {
    label: "Reaction",
    cls: "border-[var(--vtt-reaction)]/60 bg-[var(--vtt-reaction)]/15 text-[var(--vtt-reaction)]",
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
  onAimPreset,
  aimedPresetId,
  onSavePreset,
  onDeletePreset,
}: PresetsPanelProps) {
  const [editing, setEditing] = useState<ActionPreset | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<"all" | ActionCategory>("all");
  const [castLevels, setCastLevels] = useState<Record<string, number>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Focus editor name field and allow Escape to close
  useEffect(() => {
    if (!editing) return;
    nameInputRef.current?.focus();
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        setEditing(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing]);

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
    <section
      aria-label="Action Presets"
      className="fvtt-panel flex flex-col overflow-hidden rounded-[2px] border border-[var(--vtt-brass)]/70 shadow-xl"
    >
      {/* Crimson Header Banner */}
      <header className="fvtt-header-bg flex items-center justify-between gap-2 px-3.5 py-3 text-[var(--vtt-ivory)]">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold tracking-wide text-[var(--vtt-ivory)]">
            Combat Actions &amp; Spells
          </h2>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--vtt-brass-hi)]">
            Crit:{" "}
            <span className="text-[var(--vtt-ivory)]">
              {critRule === "crunchy" ? "Crunchy (Max+Roll)" : "5e Double Dice"}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-slate)]/90 px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--vtt-ivory)] transition-colors hover:bg-[var(--vtt-brass)] hover:text-[var(--vtt-slate)]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New</span>
        </button>
      </header>

      <div className="flex flex-col gap-2.5 p-2.5">
        {/* Category Filter Bar */}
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
                  "cursor-pointer rounded-[2px] border px-2 py-1 text-[10.5px] font-bold uppercase tracking-wide tabular-nums transition-colors",
                  categoryFilter === cat.id
                    ? "border-[var(--vtt-brass)] bg-[var(--fvtt-crimson)] text-[var(--vtt-ivory)]"
                    : "border-[var(--vtt-border)] bg-[var(--vtt-surface)] text-[var(--vtt-muted)] hover:border-[var(--vtt-brass)]/70 hover:text-[var(--vtt-ivory)]",
                ].join(" ")}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Combat Buff Toggles + Rage + Heroic Inspiration */}
        <div className="flex flex-wrap items-center gap-1.5">
          {SIMPLE_BUFF_CHIPS.map((b) => {
            const active = buffs[b.key];
            return (
              <button
                key={b.key}
                type="button"
                aria-pressed={active}
                title={b.hint}
                onClick={() => onToggleBuff(b.key)}
                className={[
                  "cursor-pointer rounded-[2px] border px-2 py-0.5 text-[10.5px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-warn)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--vtt-slate-elev)]",
                  active
                    ? "border-[var(--vtt-good)] bg-[var(--fvtt-forest)] text-[var(--vtt-ivory)]"
                    : "border-[var(--vtt-border)] bg-[var(--vtt-surface)] text-[var(--vtt-muted)] hover:border-[var(--vtt-border-hi)] hover:text-[var(--vtt-ivory)]",
                ].join(" ")}
              >
                {b.label}
              </button>
            );
          })}

          {/* Rage Toggle + Selectable +1/+2/+3/+4 */}
          <div
            className={[
              "inline-flex items-center overflow-hidden rounded-[2px] border transition-colors",
              buffs.rage
                ? "border-[var(--vtt-bad)] bg-[var(--fvtt-crimson)]"
                : "border-[var(--vtt-border)] bg-[var(--vtt-surface)]",
            ].join(" ")}
          >
            <button
              type="button"
              aria-pressed={buffs.rage}
              title="Toggle Barbarian Rage damage bonus"
              onClick={() => onToggleBuff("rage")}
              className={[
                "cursor-pointer px-2 py-0.5 text-[10.5px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--vtt-warn)]",
                buffs.rage ? "text-[var(--vtt-ivory)]" : "text-[var(--vtt-muted)] hover:text-[var(--vtt-ivory)]",
              ].join(" ")}
            >
              {`Rage +${buffs.rageBonus}`}
            </button>
            <div className="flex items-center border-l border-[var(--vtt-border)]/50">
              {([1, 2, 3, 4] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  aria-label={`Set Rage bonus to +${lvl}`}
                  onClick={() => onSetRageBonus(lvl)}
                  className={[
                    "cursor-pointer px-1.5 py-0.5 text-[10px] font-black tabular-nums transition-colors",
                    buffs.rageBonus === lvl && buffs.rage
                      ? "bg-[#C82828] text-white"
                      : buffs.rageBonus === lvl
                      ? "text-[var(--vtt-brass-hi)]"
                      : buffs.rage
                      ? "text-[var(--vtt-brass-hi)] hover:text-white"
                      : "text-[var(--vtt-subtle)] hover:text-[var(--vtt-ivory)]",
                  ].join(" ")}
                >
                  {`+${lvl}`}
                </button>
              ))}
            </div>
          </div>

          {/* Ornate Heroic Inspiration */}
          <button
            type="button"
            aria-pressed={buffs.inspiration}
            title={
              buffs.inspiration
                ? "Heroic Inspiration Active (click to spend)"
                : "Grant Heroic Inspiration"
            }
            onClick={() => onToggleBuff("inspiration")}
            className={[
              "inline-flex cursor-pointer items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[10.5px] font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-warn)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--vtt-slate-elev)]",
              buffs.inspiration
                ? "border-[var(--vtt-brass)]/80 bg-[var(--vtt-surface-alt)] text-[var(--vtt-brass-hi)] shadow-sm"
                : "border-[var(--vtt-border)] bg-[var(--vtt-surface)] text-[var(--vtt-muted)] hover:border-[var(--vtt-border-hi)] hover:text-[var(--vtt-ivory)]",
            ].join(" ")}
          >
            <InspirationIcon active={buffs.inspiration} className="h-3.5 w-3.5" />
            <span>Inspiration</span>
          </button>
        </div>

        {/* Inline Editor Drawer */}
        {editing && (
          <form
            onSubmit={handleSubmit}
            className="fvtt-card flex flex-col gap-2.5 rounded-[2px] border-[var(--vtt-brass)]/70 p-3 shadow-md"
          >
            <div className="flex items-center justify-between border-b border-[var(--vtt-border)] pb-1.5">
              <h3 className="font-display text-xs font-bold tracking-wide text-[var(--vtt-brass-hi)]">
                {isNew ? "Forge Multi-Dice Preset" : `Edit "${editing.name}"`}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="cursor-pointer text-[var(--vtt-muted)] hover:text-[var(--vtt-ivory)]"
                aria-label="Close preset editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input
                ref={nameInputRef}
                type="text"
                required
                maxLength={48}
                placeholder="Action name (e.g. Flame Tongue)"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2.5 py-1.5 text-xs font-medium text-[var(--vtt-ivory)] focus:border-[var(--vtt-brass)] focus:outline-none sm:col-span-2"
              />
              <select
                value={editing.category ?? "action"}
                onChange={(e) =>
                  setEditing({ ...editing, category: e.target.value as ActionCategory })
                }
                aria-label="Action category"
                className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1.5 text-xs font-bold text-[var(--vtt-brass-hi)]"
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
                className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2.5 py-1.5 text-xs text-[var(--vtt-ivory)] focus:border-[var(--vtt-brass)] focus:outline-none"
              />
            </div>

            {/* Attack Roll Toggle + Hit Bonus + Flat Modifier */}
            <div className="grid grid-cols-3 gap-2">
              <label className="flex items-center gap-1.5 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1.5 text-[11px] font-semibold text-[var(--vtt-ivory)]">
                <input
                  type="checkbox"
                  checked={editing.hasHit}
                  onChange={(e) => setEditing({ ...editing, hasHit: e.target.checked })}
                  className="accent-[var(--vtt-brass)]"
                />
                <span>Attack Roll</span>
              </label>

              <label className="flex items-center justify-between gap-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1.5 text-[11px] font-semibold text-[var(--vtt-muted)] focus-within:border-[var(--vtt-brass)]">
                <span>Hit</span>
                <input
                  type="number"
                  disabled={!editing.hasHit}
                  value={editing.hitBonus}
                  onChange={(e) =>
                    setEditing({ ...editing, hitBonus: parseInt(e.target.value, 10) || 0 })
                  }
                  className="w-12 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-ivory)] focus:outline-none disabled:opacity-40"
                />
              </label>

              <label className="flex items-center justify-between gap-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1.5 text-[11px] font-semibold text-[var(--vtt-muted)] focus-within:border-[var(--vtt-brass)]">
                <span>Flat</span>
                <input
                  type="number"
                  value={editing.flatModifier}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      flatModifier: parseInt(e.target.value, 10) || 0,
                    })
                  }
                  className="w-12 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-ivory)] focus:outline-none"
                />
              </label>
            </div>

            {/* Optional Spell Upcast config */}
            <div className="grid grid-cols-3 gap-2">
              <label className="flex items-center justify-between gap-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-[11px] font-semibold text-[var(--vtt-muted)] focus-within:border-[var(--vtt-brass)]">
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
                  className="w-10 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-brass-hi)] focus:outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-[11px] font-semibold text-[var(--vtt-muted)] focus-within:border-[var(--vtt-brass)]">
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
                  className="w-10 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-ivory)] focus:outline-none disabled:opacity-40"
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
                className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-xs font-bold text-[var(--vtt-brass-hi)] disabled:opacity-40"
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
                <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--vtt-muted)]">
                  Damage dice groups
                </span>
                <div className="flex flex-wrap gap-1">
                  {([4, 6, 8, 10, 12] as DieSides[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => addGroup(s)}
                      className="cursor-pointer rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-slate)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--vtt-brass-hi)] hover:bg-[var(--fvtt-crimson)] hover:text-[var(--vtt-ivory)]"
                    >
                      {`+d${s}`}
                    </button>
                  ))}
                </div>
              </div>

              {editing.groups.map((grp) => (
                <div
                  key={grp.id}
                  className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] p-2"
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
                    className="w-11 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-1.5 py-1 text-center text-xs font-bold tabular-nums text-[var(--vtt-ivory)]"
                  />
                  <select
                    value={grp.sides}
                    onChange={(e) =>
                      updateGroup(grp.id, { sides: Number(e.target.value) as DieSides })
                    }
                    aria-label="Die type"
                    className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-1.5 py-1 text-xs font-bold text-[var(--vtt-brass-hi)]"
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
                    className="min-w-[100px] flex-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-2 py-1 text-xs font-medium text-[var(--vtt-ivory)]"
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
                      className="w-20 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-1.5 py-1 text-xs text-[var(--vtt-ivory)]"
                    />
                  )}

                  {editing.groups.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeGroup(grp.id)}
                      aria-label="Remove dice group"
                      className="cursor-pointer rounded-[2px] p-1 text-[var(--vtt-muted)] hover:text-[#fca5a5]"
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
              className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2.5 py-1.5 text-xs text-[var(--vtt-ivory)] focus:border-[var(--vtt-brass)] focus:outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-3 py-1.5 text-xs font-semibold text-[var(--vtt-muted)] hover:text-[var(--vtt-ivory)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cursor-pointer rounded-[2px] bg-[var(--fvtt-crimson)] px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide text-[var(--vtt-ivory)] hover:bg-[var(--fvtt-crimson-bright)]"
              >
                Save preset
              </button>
            </div>
          </form>
        )}

        {/* Preset Cards List */}
        {filteredPresets.length === 0 ? (
          <div className="fvtt-card rounded-[2px] border-dashed border-[var(--vtt-brass)]/70 p-6 text-center text-xs text-[var(--vtt-muted)]">
            No presets in this category yet. Click &ldquo;New&rdquo; or import your D&amp;D Beyond PDF in the Sheet tab.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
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
                  className="fvtt-card flex flex-col gap-2 rounded-[2px] p-2.5 transition-colors hover:border-[var(--vtt-brass)]/70"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] text-[var(--vtt-brass)]">
                        <Swords className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-sm font-bold text-[var(--vtt-ivory)]">
                            {preset.name}
                          </h3>
                          <span
                            className={[
                              "rounded-[2px] border px-1.5 py-0.5 text-[9px] font-bold uppercase",
                              badge.cls,
                            ].join(" ")}
                          >
                            {badge.label}
                          </span>
                          {preset.spellLevel && (
                            <span className="rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums text-[var(--vtt-brass-hi)]">
                              Lv {activeCastLevel}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[10.5px] tabular-nums text-[var(--vtt-muted)]">
                          {preset.range}
                          {preset.notes ? ` · ${preset.notes}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => openEdit(preset)}
                        aria-label={`Edit ${preset.name}`}
                        className="cursor-pointer rounded-[2px] p-1 text-[var(--vtt-muted)] hover:bg-[var(--vtt-slate)] hover:text-[var(--vtt-ivory)]"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      {confirmDeleteId === preset.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeletePreset(preset.id);
                              setConfirmDeleteId(null);
                            }}
                            className="cursor-pointer rounded-[2px] border border-[var(--vtt-bad)] bg-[var(--vtt-bad)] px-1.5 py-0.5 text-[10px] font-bold text-white hover:brightness-110"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--vtt-muted)] hover:text-[var(--vtt-ivory)]"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(preset.id)}
                          aria-label={`Delete ${preset.name}`}
                          className="cursor-pointer rounded-[2px] p-1 text-[var(--vtt-muted)] hover:bg-[var(--vtt-slate)] hover:text-[#fca5a5]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Upcast level selector pills */}
                  {preset.spellLevel && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-bold uppercase text-[var(--vtt-muted)]">
                        Cast at:
                      </span>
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
                            "cursor-pointer rounded-[2px] border px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors",
                            activeCastLevel === lvl
                              ? "border-[var(--vtt-brass)] bg-[var(--fvtt-crimson)] text-[var(--vtt-ivory)]"
                              : "border-[var(--vtt-border)] bg-[var(--vtt-slate)] text-[var(--vtt-muted)] hover:text-[var(--vtt-ivory)]",
                          ].join(" ")}
                        >
                          Lv {lvl}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Damage-type dice pills preview */}
                  <div className="flex flex-wrap items-center gap-1 text-[10.5px] tabular-nums">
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
                          className="rounded-[2px] border border-[var(--vtt-border-hi)]/15 bg-[var(--vtt-surface-alt)] px-2 py-0.5 font-bold"
                          style={{ color: meta.color }}
                        >
                          {`${grp.count + bonusDice}d${grp.sides} ${getDamageLabel(grp)}`}
                        </span>
                      );
                    })}
                    {preset.flatModifier !== 0 && (
                      <span className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-0.5 font-bold text-[var(--vtt-ivory)]">
                        {formatSigned(preset.flatModifier)}
                      </span>
                    )}
                  </div>

                  {/* Action roll bar */}
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--vtt-border)] pt-2">
                    {preset.hasHit && (
                      <div className="inline-flex overflow-hidden rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)]">
                        <button
                          type="button"
                          onClick={() => onRollHit(preset, globalHitMode)}
                          className="cursor-pointer px-2 py-1 text-[11px] font-bold tabular-nums text-[var(--vtt-ivory)] transition-colors hover:bg-[var(--vtt-surface-alt)] hover:text-[var(--vtt-ivory)]"
                        >
                          Hit {formatSigned(preset.hitBonus)}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRollHit(preset, "adv")}
                          title="Roll Hit with Advantage"
                          className="cursor-pointer border-l border-[var(--vtt-border)] px-1.5 py-1 text-[10.5px] font-bold text-[#86efac] transition-colors hover:bg-[var(--fvtt-forest)] hover:text-[var(--vtt-ivory)]"
                        >
                          Adv
                        </button>
                        <button
                          type="button"
                          onClick={() => onRollHit(preset, "disadv")}
                          title="Roll Hit with Disadvantage"
                          className="cursor-pointer border-l border-[var(--vtt-border)] px-1.5 py-1 text-[10.5px] font-bold text-[#fca5a5] transition-colors hover:bg-[var(--fvtt-crimson-bright)] hover:text-[var(--vtt-ivory)]"
                        >
                          Dis
                        </button>
                      </div>
                    )}

                    {onAimPreset && (
                      <button
                        type="button"
                        onClick={() => onAimPreset(preset)}
                        title="Click map to aim circle/target & fire Embers animation on damage roll"
                        className={[
                          "inline-flex cursor-pointer items-center gap-1 rounded-[2px] border px-2 py-1 text-[11px] font-bold transition-colors",
                          aimedPresetId === preset.id
                            ? "border-[var(--obr-primary)] bg-[var(--obr-primary)] text-[var(--obr-primary-contrast)]"
                            : "border-[var(--vtt-border)] bg-[var(--vtt-slate)] text-[var(--obr-primary)] hover:border-[var(--obr-primary)]",
                        ].join(" ")}
                      >
                        <Crosshair className="h-3 w-3" />
                        <span>{aimedPresetId === preset.id ? "Aimed" : "Aim"}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onRollDamage(preset, false, activeCastLevel)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-[11px] font-bold text-[var(--vtt-ivory)] transition-colors hover:border-[var(--vtt-brass)] hover:bg-[var(--vtt-surface-alt)] hover:text-[var(--vtt-ivory)]"
                    >
                      <Flame className="h-3 w-3 text-[#fca5a5]" />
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
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-bad)] bg-[var(--fvtt-crimson)]/25 px-2 py-1 text-[11px] font-bold text-[var(--vtt-brass-hi)] transition-colors hover:bg-[var(--fvtt-crimson)] hover:text-[var(--vtt-ivory)]"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Crit</span>
                    </button>

                    {preset.hasHit && (
                      <button
                        type="button"
                        onClick={() => onRollCombo(preset, globalHitMode, activeCastLevel)}
                        title="Roll Hit + Damage together (auto-crits on Nat 20)"
                        className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-brass)] bg-[var(--fvtt-crimson)] px-2.5 py-1 text-[11px] font-bold text-[var(--vtt-ivory)] transition-colors hover:bg-[var(--fvtt-crimson-bright)]"
                      >
                        <Zap className="h-3 w-3 text-[#D9A441]" />
                        <span>Roll All</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
