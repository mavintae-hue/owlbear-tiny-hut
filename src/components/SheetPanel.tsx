"use client";

import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Award,
  BookOpen,
  Briefcase,
  Crosshair,
  Eye,
  FileUp,
  Flame,
  Footprints,
  Heart,
  Minus,
  Moon,
  Plus,
  Shield,
  ShieldAlert,
  Skull,
  Sparkles,
  Sun,
  Swords,
  Trash2,
  Zap,
} from "lucide-react";
import { formatSigned, parseFormulaToPresetGroups } from "@/lib/diceEngine";
import { loadSavedPortrait } from "@/lib/imageUtils";
import { matchSpellVfx } from "@/lib/jb2aIndex";
import { parseDnDBeyondPdf } from "@/lib/pdfParser";
import AssetUploaderCard from "./AssetUploaderCard";
import {
  ActionPreset,
  DeathSaves,
  HitMode,
  ParsedAction,
  ParsedCharacter,
  ParsedSpell,
  SpellKind,
  SpellSlotsMap,
} from "@/lib/types";

interface SheetPanelProps {
  character: ParsedCharacter | null;
  globalHitMode: HitMode;
  deathSaves: DeathSaves;
  spellSlots: SpellSlotsMap;
  hasLinkedToken: boolean;
  onCharacterLoaded: (character: ParsedCharacter | null) => void;
  onAdjustMyHp: (delta: number, isDamage: boolean) => void;
  onSetMyTempHp: (tempHp: number) => void;
  onUpdateDeathSaves: (next: DeathSaves) => void;
  onRollDeathSave: () => void;
  onToggleSpellSlot: (level: number, slotIndex: number) => void;
  onAdjustSpellSlotMax: (level: number, max: number) => void;
  onShortRest: () => void;
  onLongRest: () => void;
  onImportPresets: (presets: ActionPreset[]) => void;
  onRollPresetDirect: (preset: ActionPreset) => void;
  onRollCheck: (label: string, modifier: number, mode: HitMode, kind: "check" | "save") => void;
  onStartAoEFromSpell?: (spellName: string) => void;
  onCastUtilitySpell?: (spell: ParsedSpell) => void;
}

type SheetSubTab = "stats" | "actions" | "bonus" | "spells" | "feats";

const ABILITY_META = [
  { key: "str", label: "STR" },
  { key: "dex", label: "DEX" },
  { key: "con", label: "CON" },
  { key: "int", label: "INT" },
  { key: "wis", label: "WIS" },
  { key: "cha", label: "CHA" },
];

const SKILL_ABILITY_MAP: Record<string, string> = {
  acrobatics: "DEX",
  "animal handling": "WIS",
  arcana: "INT",
  athletics: "STR",
  deception: "CHA",
  history: "INT",
  insight: "WIS",
  intimidation: "CHA",
  investigation: "INT",
  medicine: "WIS",
  nature: "INT",
  perception: "WIS",
  performance: "CHA",
  persuasion: "CHA",
  religion: "INT",
  "sleight of hand": "DEX",
  stealth: "DEX",
  survival: "WIS",
};

function parseLevelBadge(classLevel?: string): string {
  if (!classLevel) return "—";
  const nums = classLevel.match(/\d+/g);
  if (!nums || nums.length === 0) return "—";
  const total = nums.reduce((sum, n) => sum + (parseInt(n, 10) || 0), 0);
  return total > 0 ? String(total) : "—";
}

function parseSpeedValue(speed?: string): string {
  if (!speed) return "30";
  const m = speed.match(/\d+/);
  return m ? m[0] : speed;
}

function parsedActionToPreset(a: ParsedAction, idPrefix: string): ActionPreset {
  const { groups, flatModifier } = parseFormulaToPresetGroups(a.damageDice || "1d6");
  return {
    id: `${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: a.name,
    category: a.category,
    range: a.range || "5 ft.",
    hasHit: a.hitBonus !== 0 || a.category === "action",
    hitBonus: a.hitBonus,
    groups,
    flatModifier,
    notes: a.notes,
    spellLevel: a.spellLevel,
    upcastDiceCount: a.spellLevel ? 1 : undefined,
    upcastDieSides: a.spellLevel ? groups[0]?.sides ?? 6 : undefined,
  };
}

function resolveSpellKind(s: ParsedSpell): SpellKind {
  if (s.kind) return s.kind;
  const hay = `${s.name} ${s.saveOrAttack} ${s.notes}`.toLowerCase();
  if (/\b(cure wounds|healing word|heal|mass healing|aid|revivify|spare the dying)\b/.test(hay)) {
    return "healing";
  }
  if (!s.damageDice && !/([+-]\d+|hit)/i.test(s.saveOrAttack)) {
    return "utility";
  }
  if (/([+-]\d+|hit)/i.test(s.saveOrAttack)) return "attack";
  return "save";
}

function parsedSpellToPreset(s: ParsedSpell, spellAtkBonus?: number): ActionPreset {
  const kind = resolveSpellKind(s);
  const { groups, flatModifier } = parseFormulaToPresetGroups(
    s.damageDice || (kind === "utility" ? "1d4" : "1d8")
  );
  const isAttack = kind === "attack";
  const atkMatch = s.saveOrAttack.match(/([+-]\d+)/);
  const hitBonus = atkMatch ? parseInt(atkMatch[1], 10) || 0 : spellAtkBonus ?? 0;

  return {
    id: `pdf-spell-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: s.name,
    category: /bonus|1\s*ba/i.test(s.castingTime) ? "bonus" : "spell",
    range: s.range || "—",
    hasHit: isAttack,
    hitBonus,
    groups:
      kind === "healing"
        ? groups.map((g) => ({ ...g, damageType: "healing" as const }))
        : groups,
    flatModifier,
    notes: [s.castingTime, s.saveOrAttack, s.notes].filter(Boolean).join(" · ").slice(0, 90),
    spellLevel: s.level > 0 ? s.level : undefined,
    upcastDiceCount: s.level > 0 && kind !== "utility" ? 1 : undefined,
    upcastDieSides: s.level > 0 && kind !== "utility" ? groups[0]?.sides ?? 6 : undefined,
  };
}

export default function SheetPanel({
  character,
  globalHitMode,
  deathSaves,
  spellSlots,
  hasLinkedToken,
  onCharacterLoaded,
  onAdjustMyHp,
  onSetMyTempHp,
  onUpdateDeathSaves,
  onRollDeathSave,
  onToggleSpellSlot,
  onAdjustSpellSlotMax,
  onShortRest,
  onLongRest,
  onImportPresets,
  onRollPresetDirect,
  onRollCheck,
  onStartAoEFromSpell,
  onCastUtilitySpell,
}: SheetPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<SheetSubTab>("stats");
  const [hpAmount, setHpAmount] = useState<number>(5);
  const [concentrationDc, setConcentrationDc] = useState<number | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importedMsg, setImportedMsg] = useState<string | null>(null);
  const [editingSlots, setEditingSlots] = useState(false);
  const [confirmClearSheet, setConfirmClearSheet] = useState(false);
  const [portraitUrl, setPortraitUrl] = useState<string | null>(() => loadSavedPortrait());

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportedMsg(null);
    setIsParsing(true);
    try {
      const parsed = await parseDnDBeyondPdf(file);
      onCharacterLoaded(parsed);
      const slotSummary = parsed.spellSlots ? " · Spell Slots auto-synced!" : "";
      const counts = [
        `${parsed.actions.length} actions`,
        `${parsed.bonusActions?.length ?? 0} bonus`,
        `${parsed.spells?.length ?? 0} spells`,
      ].join(", ");
      setImportedMsg(`Loaded ${parsed.name}: ${counts}${slotSummary}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not read that PDF. Export a fillable D&D Beyond Character Sheet PDF."
      );
    } finally {
      setIsParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleImportAllToPresets = () => {
    if (!character) return;
    const actionPresets = character.actions
      .filter((a) => Boolean(a.damageDice) || a.hitBonus !== 0)
      .map((a) => parsedActionToPreset(a, "pdf-act"));
    const bonusPresets = (character.bonusActions ?? [])
      .filter((a) => Boolean(a.damageDice) || a.hitBonus !== 0)
      .map((a) => parsedActionToPreset(a, "pdf-ba"));
    const spellPresets = (character.spells ?? [])
      .filter((s) => Boolean(s.damageDice) || /hit|\+\d+/i.test(s.saveOrAttack))
      .map((s) => parsedSpellToPreset(s, character.spellAttackBonus));

    const combined = [...actionPresets, ...bonusPresets, ...spellPresets];
    if (combined.length === 0) {
      setImportedMsg("No dice-bearing attacks or spells found to import into Presets.");
      return;
    }
    onImportPresets(combined);
    setImportedMsg(`Added ${combined.length} Actions, Bonus Actions & Spells into Presets!`);
  };

  const handleTakeDamage = () => {
    const amt = Math.max(1, hpAmount);
    onAdjustMyHp(amt, true);
    setConcentrationDc(Math.max(10, Math.floor(amt / 2)));
  };

  const conSaveMod =
    character?.saves.find((s) => s.name === "Constitution")?.modifier ??
    Math.floor(((character?.abilityScores.con ?? 10) - 10) / 2);

  const activeSpellLevels = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(
    (lvl) => (spellSlots[lvl]?.max ?? 0) > 0 || editingSlots
  );

  const hpPct = character
    ? Math.max(0, Math.min(100, Math.round((character.hpCurrent / Math.max(1, character.hpMax)) * 100)))
    : 100;
  const isDowned = Boolean(character && character.hpCurrent <= 0);
  const bonusList = character?.bonusActions ?? [];
  const reactionList = character?.reactions ?? [];
  const spellList = character?.spells ?? [];
  const featList = character?.feats ?? [];
  const levelBadge = parseLevelBadge(character?.classLevel);

  const handleUseUtilitySpell = (sp: ParsedSpell) => {
    let slotNote = "";
    if (sp.level > 0) {
      const slot = spellSlots[sp.level];
      if (slot && slot.used < slot.max) {
        onToggleSpellSlot(sp.level, slot.used);
        slotNote = ` (spent Lv ${sp.level} slot)`;
      } else if (slot && slot.max > 0) {
        slotNote = ` (no Lv ${sp.level} slots left)`;
      }
    }
    onCastUtilitySpell?.(sp);
    setImportedMsg(`Cast ${sp.name}${slotNote}.`);
  };

  return (
    <section
      aria-label="Character Sheet"
      className="fvtt-panel overflow-hidden rounded-[2px] border border-[var(--vtt-brass)]/70 shadow-xl"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* ══════════ FOUNDRY VTT CRIMSON HEADER BANNER ══════════ */}
      <header className="fvtt-header-bg relative px-3.5 pt-3 pb-7 text-[var(--vtt-ivory)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-xl font-bold leading-tight tracking-wide text-[var(--vtt-ivory)] drop-shadow">
              {character?.name ?? "Character Sheet"}
            </h2>
            <p className="mt-0.5 truncate text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-brass-hi)]">
              {character
                ? [character.classLevel, character.race].filter(Boolean).join(" · ") || "Adventurer"
                : "Import D&D Beyond PDF Sheet"}
            </p>
            {hasLinkedToken && (
              <p className="mt-0.5 text-[10px] font-semibold text-[#86EFAC]">
                ● Synced with map token
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Compact Rest + PDF Controls */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onShortRest}
                title="Short Rest (resets Death Saves)"
                aria-label="Short Rest"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/60 bg-[var(--vtt-slate)]/85 text-[var(--vtt-brass-hi)] transition-colors hover:border-[#F9F7F2] hover:bg-[var(--vtt-surface-alt)]"
              >
                <Sun className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onLongRest}
                title="Long Rest (restores HP, Spell Slots, Death Saves)"
                aria-label="Long Rest"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/60 bg-[var(--vtt-slate)]/85 text-[var(--vtt-brass-hi)] transition-colors hover:border-[#F9F7F2] hover:bg-[var(--vtt-surface-alt)]"
              >
                <Moon className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={isParsing}
                onClick={() => fileInputRef.current?.click()}
                title={character ? "Replace PDF Sheet" : "Import D&D Beyond PDF"}
                aria-label={character ? "Replace PDF Sheet" : "Import D&D Beyond PDF"}
                className="flex h-7 cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-slate)]/90 px-2 text-[10.5px] font-bold uppercase tracking-wide text-[var(--vtt-ivory)] transition-colors hover:bg-[var(--vtt-brass)] hover:text-[var(--vtt-slate)] disabled:opacity-50"
              >
                <FileUp className="h-3 w-3" />
                <span>{isParsing ? "…" : "PDF"}</span>
              </button>
              {character &&
                (confirmClearSheet ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onCharacterLoaded(null);
                        setConfirmClearSheet(false);
                      }}
                      className="h-7 cursor-pointer rounded-[2px] border border-[var(--vtt-bad)] bg-[var(--vtt-bad)] px-2 text-[10px] font-bold uppercase text-white hover:brightness-110"
                    >
                      Clear?
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearSheet(false)}
                      className="h-7 cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1.5 text-[10px] font-semibold text-[var(--vtt-muted)] hover:text-[var(--vtt-ivory)]"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearSheet(true)}
                    title="Clear imported sheet"
                    aria-label="Clear imported sheet"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[2px] border border-[var(--vtt-bad)] bg-[var(--vtt-slate)]/85 text-[#FCA5A5] transition-colors hover:bg-[var(--fvtt-crimson-bright)] hover:text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ))}
            </div>

            {/* Signature Circular Level Badge */}
            <div
              className="fvtt-level-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-display text-lg font-bold tabular-nums text-[var(--vtt-ivory)]"
              title={character?.classLevel || "Character Level"}
            >
              {levelBadge}
            </div>
          </div>
        </div>

        {/* Thin Foundry Crimson-Gold Base Rule */}
        <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-[1px] bg-[var(--vtt-slate)]/75">
          <div
            className="h-full bg-[#C82828] transition-all duration-300"
            style={{ width: `${hpPct}%` }}
          />
        </div>
      </header>

      {/* ══════════ 6 POINTED-TOP ABILITY SCORE TILES ══════════ */}
      {character && (
        <div className="relative z-10 -mt-5 grid grid-cols-6 gap-1 px-2.5">
          {ABILITY_META.map(({ key, label }) => {
            const score = character.abilityScores[key] ?? 10;
            const mod = Math.floor((score - 10) / 2);
            return (
              <button
                key={key}
                type="button"
                onClick={() => onRollCheck(`${label} Check`, mod, globalHitMode, "check")}
                title={`Roll ${label} Check (${formatSigned(mod)})`}
                className="fvtt-ability-tile group flex cursor-pointer flex-col items-center pt-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-brass)]"
              >
                <span className="text-[9.5px] font-bold tracking-wider text-[var(--vtt-muted)] group-hover:text-[var(--vtt-brass-hi)]">
                  {label}
                </span>
                <span className="font-display text-sm font-bold leading-tight tabular-nums text-[var(--vtt-ivory)]">
                  {formatSigned(mod)}
                </span>
                <span className="mt-0.5 w-full bg-[var(--vtt-slate)] py-0.5 text-center text-[10px] font-bold tabular-nums text-[var(--vtt-ivory)]">
                  {score}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* ══════════ BODY CONTENT (WARM PARCHMENT) ══════════ */}
      <div className="flex flex-col gap-2.5 p-2.5">
        {error && (
          <div className="rounded-[2px] border border-[var(--vtt-bad)] bg-[var(--fvtt-crimson)]/25 px-2.5 py-2 text-xs font-medium text-[var(--vtt-brass-hi)]">
            {error}
          </div>
        )}

        {importedMsg && (
          <div className="rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--vtt-ivory)]">
            {importedMsg}
          </div>
        )}

        {/* Concentration Check Prompt on Damage */}
        {concentrationDc !== null && (
          <div className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--vtt-bad)] bg-[var(--fvtt-crimson)] px-2.5 py-2 text-[var(--vtt-ivory)]">
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#D9A441]" />
              <span className="truncate">
                Conc. <strong className="tabular-nums text-[#D9A441]">DC {concentrationDc} CON</strong>
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onRollCheck(
                    `Concentration Save (DC ${concentrationDc})`,
                    conSaveMod,
                    globalHitMode,
                    "save"
                  );
                  setConcentrationDc(null);
                }}
                className="cursor-pointer rounded-[2px] bg-[#D9A441] px-2 py-1 text-[10.5px] font-bold tabular-nums text-[var(--vtt-slate)] hover:bg-[#E7B657]"
              >
                Roll {formatSigned(conSaveMod)}
              </button>
              <button
                type="button"
                onClick={() => setConcentrationDc(null)}
                className="cursor-pointer text-[10.5px] font-semibold text-[var(--vtt-brass-hi)] hover:text-white"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* ══════════ DARK SLATE PORTRAIT, AC SHIELD & VITALS CARD ══════════ */}
        {character && (
          <div className="rounded-[2px] border-2 border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] p-2.5 text-[var(--vtt-ivory)] shadow-md">
            <div className="flex items-start gap-2.5">
              {/* Portrait + Overlapping AC Shield + Dedicated Death Save Row */}
              <div className="flex shrink-0 flex-col items-center">
                <div className="relative h-20 w-20 overflow-hidden rounded-[2px] border-2 border-[var(--vtt-brass)]/80 bg-[var(--vtt-slate)] shadow-inner">
                  {portraitUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={portraitUrl}
                      alt={character.name}
                      className="h-full w-full object-cover object-top"
                      style={{
                        filter: isDowned ? "grayscale(1) brightness(0.6)" : "none",
                      }}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center font-display text-2xl font-bold text-[var(--vtt-brass)]">
                      {character.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>

                {/* AC Shield centered cleanly over portrait bottom edge */}
                <div
                  className="fvtt-ac-shield relative z-10 -mt-4 flex h-9 w-8 flex-col items-center justify-center border-t-2 border-[var(--vtt-brass)]/80 pb-1 tabular-nums shadow-sm"
                  title="Armor Class"
                >
                  <span className="font-display text-sm font-bold leading-none text-[var(--vtt-ivory)]">
                    {character.ac}
                  </span>
                </div>

                {/* Dedicated Death Save Pips Row (zero overlap with portrait or AC shield) */}
                <div className="mt-1.5 flex items-center justify-center gap-2">
                  {/* Death Save Successes (left 3 pips) */}
                  <div className="flex items-center gap-1" title="Death Save Successes">
                    {[1, 2, 3].map((n) => (
                      <button
                        key={`ds-s-${n}`}
                        type="button"
                        aria-label={`Death save success ${n}`}
                        aria-pressed={deathSaves.successes >= n}
                        onClick={() =>
                          onUpdateDeathSaves({
                            ...deathSaves,
                            successes: deathSaves.successes === n ? n - 1 : n,
                          })
                        }
                        className={[
                          "h-2.5 w-2.5 cursor-pointer rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-warn)]",
                          deathSaves.successes >= n
                            ? "border-[#4ADE80] bg-[#2E9B4B]"
                            : "border-[var(--vtt-border-hi)] bg-[var(--vtt-slate)] hover:border-[var(--vtt-good)]",
                        ].join(" ")}
                      />
                    ))}
                  </div>

                  <span className="h-2.5 w-px bg-[var(--vtt-border)]" aria-hidden="true" />

                  {/* Death Save Failures (right 3 pips) */}
                  <div className="flex items-center gap-1" title="Death Save Failures">
                    {[1, 2, 3].map((n) => (
                      <button
                        key={`ds-f-${n}`}
                        type="button"
                        aria-label={`Death save failure ${n}`}
                        aria-pressed={deathSaves.failures >= n}
                        onClick={() =>
                          onUpdateDeathSaves({
                            ...deathSaves,
                            failures: deathSaves.failures === n ? n - 1 : n,
                          })
                        }
                        className={[
                          "h-2.5 w-2.5 cursor-pointer rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-warn)]",
                          deathSaves.failures >= n
                            ? "border-[#FCA5A5] bg-[#C82828]"
                            : "border-[var(--vtt-border-hi)] bg-[var(--vtt-slate)] hover:border-[var(--vtt-bad)]",
                        ].join(" ")}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Side: Brass Plaques + HP Bar + TMP + Damage/Heal */}
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {/* 3 Brass Diamond Plaques: INIT, WALK, PROF */}
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onRollCheck("Initiative", character.initiative, globalHitMode, "check")
                    }
                    className="flex cursor-pointer flex-col items-center transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D9A441]"
                    title="Roll Initiative"
                  >
                    <span className="fvtt-brass-plaque flex h-6 w-full items-center justify-center text-xs font-black tabular-nums">
                      {formatSigned(character.initiative)}
                    </span>
                    <span className="mt-0.5 inline-flex items-center gap-0.5 text-[8.5px] font-bold uppercase tracking-wider text-[var(--vtt-brass-hi)]">
                      <Zap className="h-2.5 w-2.5" />
                      Init
                    </span>
                  </button>

                  <div className="flex flex-col items-center" title={`Speed: ${character.speed || "30 ft"}`}>
                    <span className="fvtt-brass-plaque flex h-6 w-full items-center justify-center text-xs font-black tabular-nums">
                      {parseSpeedValue(character.speed)}
                    </span>
                    <span className="mt-0.5 inline-flex items-center gap-0.5 text-[8.5px] font-bold uppercase tracking-wider text-[var(--vtt-brass-hi)]">
                      <Footprints className="h-2.5 w-2.5" />
                      Walk
                    </span>
                  </div>

                  <div className="flex flex-col items-center" title="Proficiency Bonus">
                    <span className="fvtt-brass-plaque flex h-6 w-full items-center justify-center text-xs font-black tabular-nums">
                      {formatSigned(character.proficiencyBonus ?? 2)}
                    </span>
                    <span className="mt-0.5 text-[8.5px] font-bold uppercase tracking-wider text-[var(--vtt-brass-hi)]">
                      Prof
                    </span>
                  </div>
                </div>

                {/* Emerald Hit Points Bar + TMP Box */}
                <div className="flex items-stretch gap-1">
                  <div className="relative flex-1 overflow-hidden rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)]">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${hpPct}%`,
                        background:
                          hpPct > 50
                            ? "linear-gradient(90deg, #217A3A 0%, #34A853 100%)"
                            : hpPct > 25
                            ? "linear-gradient(90deg, #B47821 0%, #D9A441 100%)"
                            : "linear-gradient(90deg, #6E141D 0%, #C82828 100%)",
                      }}
                    />
                    <div className="absolute inset-0 flex items-center justify-between px-2 text-[11px] font-black tabular-nums text-[var(--vtt-ivory)] drop-shadow">
                      <span className="text-[9px] font-bold uppercase tracking-wider opacity-85">
                        HP
                      </span>
                      <span>
                        {character.hpCurrent} / {character.hpMax}
                      </span>
                    </div>
                  </div>
                  <label
                    className="flex w-12 flex-col items-center justify-center rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1 py-0.5 focus-within:border-[var(--vtt-brass)]/70"
                    title="Temporary HP"
                  >
                    <input
                      type="number"
                      min={0}
                      value={character.tempHp ?? 0}
                      onChange={(e) =>
                        onSetMyTempHp(Math.max(0, parseInt(e.target.value, 10) || 0))
                      }
                      aria-label="Temporary HP"
                      className="w-full bg-transparent text-center text-[11px] font-black tabular-nums text-[#D9A441] focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <span className="-mt-0.5 text-[7.5px] font-bold uppercase tracking-wider text-[var(--vtt-muted)]">
                      TMP
                    </span>
                  </label>
                </div>

                {/* Compact -Dmg / Amount / +Heal */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleTakeDamage}
                    className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[2px] border border-[var(--vtt-bad)] bg-[var(--fvtt-crimson)] py-1 text-[10.5px] font-bold text-[var(--vtt-ivory)] hover:bg-[var(--fvtt-crimson-bright)]"
                  >
                    <Minus className="h-3 w-3" />
                    <span>Dmg</span>
                  </button>
                  <input
                    type="number"
                    min={1}
                    value={hpAmount}
                    onChange={(e) =>
                      setHpAmount(Math.max(1, parseInt(e.target.value, 10) || 1))
                    }
                    aria-label="HP change amount"
                    className="w-11 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] py-1 text-center text-[11px] font-bold tabular-nums text-[var(--vtt-ivory)] focus:border-[var(--vtt-brass)]/70 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  <button
                    type="button"
                    onClick={() => onAdjustMyHp(Math.max(1, hpAmount), false)}
                    className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[2px] border border-[var(--vtt-good)] bg-[var(--fvtt-forest)] py-1 text-[10.5px] font-bold text-[var(--vtt-ivory)] hover:bg-[#2f6849]"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Heal</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Downed Alert Bar */}
            {isDowned && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-[2px] border border-[#C82828] bg-[var(--fvtt-crimson)] px-2.5 py-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FCA5A5]">
                  <Skull className="h-3.5 w-3.5 animate-pulse motion-reduce:animate-none" />
                  Downed · Death Saves
                </span>
                <button
                  type="button"
                  onClick={onRollDeathSave}
                  className="cursor-pointer rounded-[2px] border border-[#D9A441] bg-[var(--vtt-slate)] px-2 py-0.5 text-[10.5px] font-bold text-[#D9A441] hover:bg-[#D9A441] hover:text-[var(--vtt-slate)]"
                >
                  Roll d20
                </button>
              </div>
            )}
          </div>
        )}

        {/* ══════════ EMPTY STATE (NO PDF IMPORTED) ══════════ */}
        {!character ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="fvtt-card flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[2px] border-dashed border-[var(--vtt-brass)]/70 px-4 py-8 text-center transition-colors hover:border-[var(--vtt-brass)] hover:bg-[var(--vtt-surface-alt)]"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--fvtt-crimson)] text-[var(--vtt-ivory)]">
              <FileUp className="h-5 w-5" />
            </div>
            <p className="font-display text-sm font-bold text-[var(--vtt-ivory)]">
              Import D&amp;D Beyond PDF Sheet
            </p>
            <p className="max-w-xs text-xs text-[var(--vtt-muted)]">
              Extracts Stats, Saves, 18 Skills, Resistances, Actions, Bonus Actions, Reactions &amp; Spell Slots into this sheet.
            </p>
          </button>
        ) : (
          <>
            {/* ══════════ SUB-TABS (COMPACT 5-TAB FOUNDRY STRIP) ══════════ */}
            <div className="grid grid-cols-5 gap-1">
              {(
                [
                  ["stats", "Stats", undefined],
                  ["actions", "Act", character.actions.length],
                  ["bonus", "Bonus", bonusList.length],
                  ["spells", "Spell", spellList.length],
                  ["feats", "Feats", featList.length],
                ] as [SheetSubTab, string, number | undefined][]
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className={[
                    "flex cursor-pointer flex-col items-center justify-center rounded-[2px] border py-1 text-[10px] font-bold uppercase leading-tight tracking-wide transition-colors",
                    subTab === id
                      ? "border-[var(--vtt-brass)] bg-[var(--fvtt-crimson)] text-[var(--vtt-ivory)] shadow-sm"
                      : "border-[var(--vtt-border)] bg-[var(--vtt-surface)] text-[var(--vtt-muted)] hover:border-[var(--vtt-brass)]/70 hover:text-[var(--vtt-ivory)]",
                  ].join(" ")}
                >
                  <span>{label}</span>
                  {typeof count === "number" && (
                    <span
                      className={[
                        "text-[8.5px] tabular-nums",
                        subTab === id ? "text-[var(--vtt-brass-hi)]" : "text-[var(--vtt-subtle)]",
                      ].join(" ")}
                    >
                      {count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* ══════════ SUB-TAB 1: STATS, SAVES, SKILLS & TRAITS ══════════ */}
            {subTab === "stats" && (
              <div className="flex flex-col gap-2.5">
                {/* SAVING THROWS */}
                <div className="fvtt-card rounded-[2px] p-2.5">
                  <div className="mb-2 flex items-center justify-center gap-1.5 border-b border-[var(--vtt-border)] pb-1 text-[10.5px] font-bold uppercase tracking-[0.16em] text-[var(--vtt-ivory)]">
                    <Shield className="h-3.5 w-3.5 text-[var(--vtt-muted)]" />
                    <span>Saving Throws</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                    {character.saves.map((save) => (
                      <button
                        key={save.name}
                        type="button"
                        onClick={() =>
                          onRollCheck(`${save.name} Save`, save.modifier, globalHitMode, "save")
                        }
                        className="flex cursor-pointer items-center justify-between rounded-[2px] px-1.5 py-1 text-xs transition-colors hover:bg-[var(--vtt-slate)]"
                      >
                        <span className="flex items-center gap-1.5 font-semibold text-[var(--vtt-ivory)]">
                          <span
                            aria-hidden="true"
                            className={[
                              "h-2.5 w-2.5 shrink-0 rounded-full border",
                              save.isProficient
                                ? "border-[var(--vtt-brass)] bg-[var(--vtt-brass)]"
                                : "border-[var(--vtt-border-hi)] bg-transparent",
                            ].join(" ")}
                          />
                          {save.isProficient && <span className="sr-only">Proficient in </span>}
                          <span className="uppercase">{save.name.slice(0, 3)}</span>
                        </span>
                        <span className="font-bold tabular-nums text-[var(--vtt-ivory)]">
                          {formatSigned(save.modifier)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* SKILLS */}
                {character.skills.length > 0 && (
                  <div className="fvtt-card rounded-[2px] p-2.5">
                    <div className="mb-2 flex items-center justify-center gap-1.5 border-b border-[var(--vtt-border)] pb-1 text-[10.5px] font-bold uppercase tracking-[0.16em] text-[var(--vtt-ivory)]">
                      <Briefcase className="h-3.5 w-3.5 text-[var(--vtt-muted)]" />
                      <span>Skills</span>
                    </div>
                    <div className="flex flex-col divide-y divide-[var(--vtt-border)]">
                      {character.skills.map((skill) => {
                        const abil = SKILL_ABILITY_MAP[skill.name.toLowerCase()] ?? "";
                        const passive = 10 + skill.modifier;
                        return (
                          <button
                            key={skill.name}
                            type="button"
                            onClick={() =>
                              onRollCheck(skill.name, skill.modifier, globalHitMode, "check")
                            }
                            className="flex cursor-pointer items-center justify-between gap-2 px-1.5 py-1 text-left text-xs transition-colors hover:bg-[var(--vtt-slate)]"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                aria-hidden="true"
                                className={[
                                  "h-2.5 w-2.5 shrink-0 rounded-full border",
                                  skill.isProficient
                                    ? "border-[var(--vtt-brass)] bg-[var(--vtt-brass)]"
                                    : "border-[var(--vtt-border-hi)] bg-transparent",
                                ].join(" ")}
                              />
                              {skill.isProficient && <span className="sr-only">Proficient in </span>}
                              {abil && (
                                <span className="w-6 shrink-0 text-[9.5px] font-bold uppercase text-[var(--vtt-subtle)]">
                                  {abil}
                                </span>
                              )}
                              <span className="truncate font-medium text-[var(--vtt-ivory)]">
                                {skill.name}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2 tabular-nums">
                              <span className="font-bold text-[var(--vtt-ivory)]">
                                {formatSigned(skill.modifier)}
                              </span>
                              <span className="w-5 text-right text-[10.5px] text-[var(--vtt-subtle)]">
                                {passive}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* SENSES, RESISTANCES, IMMUNITIES (Foundry Green/White Pill Lists) */}
                {(character.senses?.darkvision ||
                  (character.resistances && character.resistances.length > 0) ||
                  (character.immunities && character.immunities.length > 0) ||
                  (character.vulnerabilities && character.vulnerabilities.length > 0)) && (
                  <div className="fvtt-card flex flex-col gap-2 rounded-[2px] p-2.5">
                    {character.senses?.darkvision && (
                      <div>
                        <div className="mb-1 flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-muted)]">
                          <Eye className="h-3 w-3" />
                          <span>Senses</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <span className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--vtt-ivory)]">
                            Darkvision | {character.senses.darkvision}
                          </span>
                          <span className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums uppercase text-[var(--vtt-ivory)]">
                            PP {character.senses.passive_perception}
                          </span>
                        </div>
                      </div>
                    )}

                    {character.resistances && character.resistances.length > 0 && (
                      <div>
                        <div className="mb-1 flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-muted)]">
                          <Shield className="h-3 w-3" />
                          <span>Resistances</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {character.resistances.map((r) => (
                            <span
                              key={r}
                              className="rounded-[2px] bg-[var(--fvtt-forest)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--vtt-ivory)]"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {character.immunities && character.immunities.length > 0 && (
                      <div>
                        <div className="mb-1 flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-muted)]">
                          <ShieldAlert className="h-3 w-3" />
                          <span>Immunities</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {character.immunities.map((im) => (
                            <span
                              key={im}
                              className="rounded-[2px] bg-[var(--fvtt-forest)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--vtt-ivory)]"
                            >
                              {im}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {character.vulnerabilities && character.vulnerabilities.length > 0 && (
                      <div>
                        <div className="mb-1 flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-muted)]">
                          <Flame className="h-3 w-3 text-[#fca5a5]" />
                          <span>Vulnerabilities</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {character.vulnerabilities.map((vu) => (
                            <span
                              key={vu}
                              className="rounded-[2px] bg-[var(--vtt-bad)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--vtt-ivory)]"
                            >
                              {vu}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ══════════ SUB-TAB 2: ACTIONS & REACTIONS ══════════ */}
            {subTab === "actions" && (
              <div className="flex flex-col gap-1.5">
                {character.actions.length === 0 ? (
                  <p className="fvtt-card rounded-[2px] p-4 text-center text-xs text-[var(--vtt-muted)]">
                    No actions parsed from this PDF.
                  </p>
                ) : (
                  character.actions.map((a, idx) => (
                    <div
                      key={`${a.name}-${idx}`}
                      className="fvtt-card flex items-center justify-between gap-2 rounded-[2px] p-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] text-[var(--vtt-brass)]">
                          <Swords className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[var(--vtt-ivory)]">{a.name}</p>
                          <p className="truncate text-[10.5px] tabular-nums text-[var(--vtt-muted)]">
                            {[
                              a.hitBonus ? `Hit ${formatSigned(a.hitBonus)}` : "",
                              a.damageDice,
                              a.range,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {(a.damageDice || a.hitBonus !== 0) && (
                          <button
                            type="button"
                            onClick={() => onRollPresetDirect(parsedActionToPreset(a, "direct"))}
                            className="cursor-pointer rounded-[2px] bg-[var(--fvtt-crimson)] px-2 py-1 text-[10.5px] font-bold text-[var(--vtt-ivory)] hover:bg-[var(--fvtt-crimson-bright)]"
                          >
                            Roll
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onImportPresets([parsedActionToPreset(a, "pdf-act")]);
                            setImportedMsg(`Added "${a.name}" to Presets.`);
                          }}
                          className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1.5 py-1 text-[10px] font-bold text-[var(--vtt-ivory)] hover:border-[var(--vtt-brass)]"
                        >
                          + Preset
                        </button>
                      </div>
                    </div>
                  ))
                )}

                {reactionList.length > 0 && (
                  <div className="mt-1 flex flex-col gap-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-brass-hi)]">
                      Reactions ({reactionList.length})
                    </p>
                    {reactionList.map((r, idx) => (
                      <div
                        key={`${r.name}-${idx}`}
                        className="fvtt-card rounded-[2px] px-2.5 py-1.5 text-xs"
                      >
                        <p className="font-bold text-[var(--vtt-ivory)]">{r.name}</p>
                        {r.notes && <p className="text-[10.5px] text-[var(--vtt-muted)]">{r.notes}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ══════════ SUB-TAB 3: BONUS ACTIONS ══════════ */}
            {subTab === "bonus" && (
              <div className="flex flex-col gap-1.5">
                {bonusList.length === 0 ? (
                  <p className="fvtt-card rounded-[2px] p-4 text-center text-xs text-[var(--vtt-muted)]">
                    No bonus actions found in the uploaded PDF.
                  </p>
                ) : (
                  bonusList.map((b, idx) => (
                    <div
                      key={`${b.name}-${idx}`}
                      className="fvtt-card flex items-center justify-between gap-2 rounded-[2px] p-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] text-[#D9A441]">
                          <Zap className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[var(--vtt-ivory)]">{b.name}</p>
                          <p className="truncate text-[10.5px] text-[var(--vtt-muted)]">
                            {[b.damageDice, b.range, b.notes].filter(Boolean).join(" · ") ||
                              "Bonus Action"}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {b.damageDice && (
                          <button
                            type="button"
                            onClick={() =>
                              onRollPresetDirect(parsedActionToPreset(b, "direct-ba"))
                            }
                            className="cursor-pointer rounded-[2px] bg-[var(--fvtt-crimson)] px-2 py-1 text-[10.5px] font-bold text-[var(--vtt-ivory)] hover:bg-[var(--fvtt-crimson-bright)]"
                          >
                            Roll
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onImportPresets([parsedActionToPreset(b, "pdf-ba")]);
                            setImportedMsg(`Added "${b.name}" to Presets.`);
                          }}
                          className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1.5 py-1 text-[10px] font-bold text-[var(--vtt-ivory)] hover:border-[var(--vtt-brass)]"
                        >
                          + Preset
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* ══════════ SUB-TAB 4: SPELLS ══════════ */}
            {subTab === "spells" && (
              <div className="flex flex-col gap-1.5">
                {spellList.length === 0 ? (
                  <p className="fvtt-card rounded-[2px] p-4 text-center text-xs text-[var(--vtt-muted)]">
                    No spells found on this PDF (ensure Spell Sheet pages were exported).
                  </p>
                ) : (
                  spellList.map((sp, idx) => {
                    const kind = resolveSpellKind(sp);
                    const matchedVfx = matchSpellVfx(sp.name);
                    const isAoESpell = Boolean(
                      matchedVfx && (matchedVfx.aoeShape !== "single" || matchedVfx.saveAbility)
                    );
                    const hasDice = Boolean(sp.damageDice || kind === "attack");
                    return (
                      <div
                        key={`${sp.name}-${idx}`}
                        className="fvtt-card flex items-center justify-between gap-2 rounded-[2px] p-2"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <div
                            className={[
                              "flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/70 text-[var(--vtt-ivory)]",
                              kind === "healing"
                                ? "bg-[var(--fvtt-forest)]"
                                : kind === "utility"
                                ? "bg-[var(--vtt-surface-alt)] text-[var(--vtt-brass-hi)]"
                                : "bg-[var(--fvtt-crimson)]",
                            ].join(" ")}
                          >
                            {kind === "healing" ? (
                              <Heart className="h-4 w-4" />
                            ) : (
                              <BookOpen className="h-4 w-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <p className="truncate text-xs font-bold text-[var(--vtt-ivory)]">{sp.name}</p>
                              <span className="shrink-0 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-slate)] px-1 py-0.5 text-[8.5px] font-bold uppercase text-[var(--vtt-brass-hi)]">
                                {sp.level === 0 ? "C" : `L${sp.level}`}
                              </span>
                              {kind === "utility" && (
                                <span className="shrink-0 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-1 py-0.5 text-[8.5px] font-bold uppercase text-[var(--vtt-muted)]">
                                  Util
                                </span>
                              )}
                              {kind === "healing" && (
                                <span className="shrink-0 rounded-[2px] bg-[var(--fvtt-forest)] px-1 py-0.5 text-[8.5px] font-bold uppercase text-[var(--vtt-ivory)]">
                                  Heal
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[10px] text-[var(--vtt-muted)]">
                              {[sp.castingTime, sp.range, sp.saveOrAttack, sp.damageDice]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {isAoESpell && onStartAoEFromSpell && (
                            <button
                              type="button"
                              onClick={() => onStartAoEFromSpell(sp.name)}
                              title={`Target AoE for ${sp.name}`}
                              className="inline-flex cursor-pointer items-center gap-0.5 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] px-1.5 py-1 text-[10px] font-bold text-[#D9A441] hover:bg-[#2f3946]"
                            >
                              <Crosshair className="h-3 w-3" />
                              <span>AoE</span>
                            </button>
                          )}
                          {kind === "utility" ? (
                            <button
                              type="button"
                              onClick={() => handleUseUtilitySpell(sp)}
                              className="cursor-pointer rounded-[2px] border border-[var(--vtt-border-hi)] bg-[var(--vtt-surface-alt)] px-2 py-1 text-[10px] font-bold text-[var(--vtt-brass-hi)] hover:bg-[var(--fvtt-crimson)] hover:text-[var(--vtt-ivory)]"
                            >
                              Use
                            </button>
                          ) : hasDice ? (
                            <button
                              type="button"
                              onClick={() =>
                                onRollPresetDirect(
                                  parsedSpellToPreset(sp, character.spellAttackBonus)
                                )
                              }
                              className={[
                                "cursor-pointer rounded-[2px] px-2 py-1 text-[10px] font-bold text-[var(--vtt-ivory)]",
                                kind === "healing"
                                  ? "bg-[var(--fvtt-forest)] hover:bg-[#2f6849]"
                                  : "bg-[var(--fvtt-crimson)] hover:bg-[var(--fvtt-crimson-bright)]",
                              ].join(" ")}
                            >
                              {kind === "healing" ? "Heal" : "Cast"}
                            </button>
                          ) : null}
                          {hasDice && (
                            <button
                              type="button"
                              onClick={() => {
                                onImportPresets([
                                  parsedSpellToPreset(sp, character.spellAttackBonus),
                                ]);
                                setImportedMsg(`Added spell "${sp.name}" to Presets.`);
                              }}
                              title="Add to Presets"
                              className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1.5 py-1 text-[10px] font-bold text-[var(--vtt-ivory)] hover:border-[var(--vtt-brass)]"
                            >
                              +
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* ══════════ SUB-TAB 5: FEATS & TRAITS ══════════ */}
            {subTab === "feats" && (
              <div className="flex flex-col gap-1.5">
                {featList.length === 0 ? (
                  <p className="fvtt-card rounded-[2px] p-4 text-center text-xs text-[var(--vtt-muted)]">
                    No Feats or Features parsed from this PDF. Export with the Features &amp; Traits page included.
                  </p>
                ) : (
                  featList.map((ft, idx) => (
                    <div
                      key={`${ft.name}-${idx}`}
                      className="fvtt-card flex items-start gap-2 rounded-[2px] p-2"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] text-[var(--vtt-brass)]">
                        <Award className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="truncate text-xs font-bold text-[var(--vtt-ivory)]">{ft.name}</p>
                          {ft.source && (
                            <span className="shrink-0 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1 py-0.5 text-[8.5px] font-bold uppercase text-[var(--vtt-muted)]">
                              {ft.source}
                            </span>
                          )}
                        </div>
                        {ft.summary && (
                          <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--vtt-muted)]">
                            {ft.summary}
                          </p>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Sync All PDF Actions to Presets */}
            <button
              type="button"
              onClick={handleImportAllToPresets}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] py-1.5 text-[11px] font-bold text-[var(--vtt-ivory)] transition-colors hover:bg-[var(--fvtt-crimson)]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#D9A441]" />
              <span>
                Sync PDF ({character.actions.length} Act · {bonusList.length} BA ·{" "}
                {spellList.length} Spl) to Presets
              </span>
            </button>
          </>
        )}

        {/* ══════════ SPELL SLOTS (FOUNDRY CRIMSON/BRASS PIPS) ══════════ */}
        <div className="fvtt-card rounded-[2px] p-2.5">
          <div className="mb-1.5 flex items-center justify-between border-b border-[var(--vtt-border)] pb-1">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[var(--vtt-brass-hi)]" />
              <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-ivory)]">
                Spell Slots
              </span>
              {character?.spellSaveDc && (
                <span className="rounded-[2px] bg-[var(--fvtt-crimson)] px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums text-[var(--vtt-ivory)]">
                  DC {character.spellSaveDc}
                </span>
              )}
              {character?.spellAttackBonus !== undefined && (
                <span className="rounded-[2px] bg-[var(--vtt-surface-alt)] px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums text-[var(--vtt-brass-hi)]">
                  ATK {formatSigned(character.spellAttackBonus)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setEditingSlots((v) => !v)}
              className="cursor-pointer text-[10.5px] font-bold text-[var(--vtt-brass-hi)] hover:underline"
            >
              {editingSlots ? "Done" : "Edit"}
            </button>
          </div>

          <div className="flex flex-col gap-1">
            {activeSpellLevels.map((lvl) => {
              const slot = spellSlots[lvl] ?? { max: 0, used: 0 };
              return (
                <div
                  key={lvl}
                  className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1"
                >
                  <span className="text-[11px] font-bold tabular-nums text-[var(--vtt-ivory)]">
                    Lv {lvl}
                  </span>

                  {editingSlots ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onAdjustSpellSlotMax(lvl, Math.max(0, slot.max - 1))}
                        className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-1.5 py-0.5 text-xs font-bold text-[var(--vtt-ivory)]"
                      >
                        -
                      </button>
                      <span className="w-5 text-center text-xs font-bold tabular-nums text-[var(--vtt-ivory)]">
                        {slot.max}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAdjustSpellSlotMax(lvl, Math.min(6, slot.max + 1))}
                        className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-1.5 py-0.5 text-xs font-bold text-[var(--vtt-brass-hi)]"
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      {Array.from({ length: slot.max }, (_, idx) => {
                        const isUsed = idx < slot.used;
                        return (
                          <button
                            key={idx}
                            type="button"
                            aria-label={`Level ${lvl} slot ${idx + 1}`}
                            onClick={() => onToggleSpellSlot(lvl, idx)}
                            className={[
                              "h-3.5 w-3.5 cursor-pointer rounded-[2px] border transition-colors",
                              isUsed
                                ? "border-[var(--vtt-border-hi)] bg-[var(--vtt-surface)]"
                                : "border-[var(--vtt-brass)] bg-[var(--vtt-bad)]",
                            ].join(" ")}
                          />
                        );
                      })}
                      <span className="ml-1 w-7 text-right text-[10.5px] font-bold tabular-nums text-[var(--vtt-muted)]">
                        {slot.max - slot.used}/{slot.max}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Portrait, Cut-In Banner & SFX Uploader */}
        <AssetUploaderCard onPortraitChange={setPortraitUrl} />
      </div>
    </section>
  );
}
