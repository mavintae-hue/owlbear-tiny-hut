"use client";

import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  FileUp,
  Heart,
  Minus,
  Moon,
  Plus,
  Shield,
  Skull,
  Sparkles,
  Sun,
  Swords,
  Trash2,
  Zap,
} from "lucide-react";
import { formatSigned, parseFormulaToPresetGroups } from "@/lib/diceEngine";
import { parseDnDBeyondPdf } from "@/lib/pdfParser";
import AssetUploaderCard from "./AssetUploaderCard";
import {
  ActionPreset,
  DeathSaves,
  HitMode,
  ParsedAction,
  ParsedCharacter,
  ParsedSpell,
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
}

type SheetSubTab = "stats" | "actions" | "bonus" | "spells";

const ABILITY_META = [
  { key: "str", label: "STR" },
  { key: "dex", label: "DEX" },
  { key: "con", label: "CON" },
  { key: "int", label: "INT" },
  { key: "wis", label: "WIS" },
  { key: "cha", label: "CHA" },
];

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

function parsedSpellToPreset(s: ParsedSpell, spellAtkBonus?: number): ActionPreset {
  const { groups, flatModifier } = parseFormulaToPresetGroups(s.damageDice || "1d8");
  const isAttack = /hit|\+\d+/i.test(s.saveOrAttack);
  const atkMatch = s.saveOrAttack.match(/([+-]\d+)/);
  const hitBonus = atkMatch ? parseInt(atkMatch[1], 10) || 0 : spellAtkBonus ?? 0;

  return {
    id: `pdf-spell-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: s.name,
    category: /bonus|1\s*ba/i.test(s.castingTime) ? "bonus" : "spell",
    range: s.range || "—",
    hasHit: isAttack,
    hitBonus,
    groups,
    flatModifier,
    notes: [s.castingTime, s.saveOrAttack, s.notes].filter(Boolean).join(" · ").slice(0, 90),
    spellLevel: s.level > 0 ? s.level : undefined,
    upcastDiceCount: s.level > 0 ? 1 : undefined,
    upcastDieSides: s.level > 0 ? groups[0]?.sides ?? 6 : undefined,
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
}: SheetPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<SheetSubTab>("stats");
  const [hpAmount, setHpAmount] = useState<number>(5);
  const [concentrationDc, setConcentrationDc] = useState<number | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importedMsg, setImportedMsg] = useState<string | null>(null);
  const [editingSlots, setEditingSlots] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportedMsg(null);
    setIsParsing(true);
    try {
      const parsed = await parseDnDBeyondPdf(file);
      onCharacterLoaded(parsed);
      const slotSummary = parsed.spellSlots
        ? " · Spell Slots auto-synced!"
        : "";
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

  const bonusList = character?.bonusActions ?? [];
  const reactionList = character?.reactions ?? [];
  const spellList = character?.spells ?? [];

  return (
    <section aria-label="Character Sheet PDF Roller" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold tracking-wide text-[#F5ECD7]">
            Character Sheet
          </h2>
          <p className="text-[11px] text-[#B5A48B]">
            HP, Death Saves, Spell Slots &amp; full multi-page D&amp;D Beyond PDF sheet.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={isParsing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-[2px] border border-[#D9A441]/60 bg-gradient-to-b from-[#9E1B1B] to-[#6E1212] px-2.5 py-1.5 text-xs font-bold text-[#F5ECD7] hover:brightness-110 disabled:opacity-50"
          >
            <FileUp className="h-3.5 w-3.5 text-[#D9A441]" />
            <span>{isParsing ? "Reading…" : character ? "Replace PDF" : "Import PDF"}</span>
          </button>
          {character && (
            <button
              type="button"
              onClick={() => onCharacterLoaded(null)}
              title="Clear imported sheet"
              className="rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-1.5 text-[#B5A48B] hover:text-[#C82828]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="dnd-rule" />

      {error && (
        <div className="rounded-[2px] border border-[#9E1B1B]/80 bg-[#9E1B1B]/20 px-3 py-2 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {importedMsg && (
        <div className="rounded-[2px] border border-[#D9A441]/55 bg-[#D9A441]/14 px-3 py-2 text-xs text-[#F5ECD7]">
          {importedMsg}
        </div>
      )}

      {/* Auto Concentration Check Prompt on Damage */}
      {concentrationDc !== null && (
        <div className="flex items-center justify-between gap-2 rounded-[2px] border border-[#D9A441] bg-[#D9A441]/15 px-3 py-2">
          <div className="flex items-center gap-2 text-xs">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#D9A441]" />
            <span>
              Concentrating? <strong className="tabular-nums text-[#D9A441]">DC {concentrationDc} CON Save</strong>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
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
              className="rounded-[2px] bg-[#D9A441] px-2.5 py-1 text-[11px] font-bold tabular-nums text-[#120E0D]"
            >
              Roll CON {formatSigned(conSaveMod)}
            </button>
            <button
              type="button"
              onClick={() => setConcentrationDc(null)}
              className="text-xs text-[#B5A48B] hover:text-[#F5ECD7]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Interactive HP, Temp HP & Rest Card */}
      <div className="flex flex-col gap-2.5 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-[#F5ECD7]">
              {character?.name ?? "Vitals & Rest"}
            </h3>
            <p className="text-[11px] text-[#B5A48B]">
              {hasLinkedToken
                ? "Synced two-way with your Owlbear map token"
                : character
                ? [character.race, character.classLevel].filter(Boolean).join(" · ")
                : "Track HP, Temp HP, Death Saves & Spell Slots"}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onShortRest}
              title="Short Rest (resets Death Saves)"
              className="inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[10px] font-bold text-[#B5A48B] hover:border-[#D9A441] hover:text-[#F5ECD7]"
            >
              <Sun className="h-3 w-3 text-[#D9A441]" />
              <span>Short</span>
            </button>
            <button
              type="button"
              onClick={onLongRest}
              title="Long Rest (restores Max HP, Spell Slots, Death Saves)"
              className="inline-flex items-center gap-1 rounded-[2px] border border-[#D9A441]/60 bg-[#261E1A] px-2 py-1 text-[10px] font-bold text-[#D9A441] hover:bg-[#382C26]"
            >
              <Moon className="h-3 w-3" />
              <span>Long Rest</span>
            </button>
          </div>
        </div>

        {character && (
          <>
            <div className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
              <div className="rounded-[2px] border border-[#3E2F25] bg-[#120E0D] py-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#B5A48B]">
                  <Heart className="h-3 w-3 text-[#9E1B1B]" /> HP
                </span>
                <p className="font-black text-[#F5ECD7]">
                  {character.hpCurrent}/{character.hpMax}
                </p>
              </div>
              <div className="rounded-[2px] border border-[#3E2F25] bg-[#120E0D] py-1.5 focus-within:border-[#D9A441]">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#D9A441]">
                  <Sparkles className="h-3 w-3" /> Temp HP
                </span>
                <input
                  type="number"
                  min={0}
                  value={character.tempHp ?? 0}
                  onChange={(e) =>
                    onSetMyTempHp(Math.max(0, parseInt(e.target.value, 10) || 0))
                  }
                  aria-label="Temporary HP"
                  className="w-full bg-transparent text-center font-black tabular-nums text-[#D9A441] focus:outline-none"
                />
              </div>
              <div className="rounded-[2px] border border-[#3E2F25] bg-[#120E0D] py-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#B5A48B]">
                  <Shield className="h-3 w-3 text-[#D9A441]" /> AC
                </span>
                <p className="font-black text-[#D9A441]">{character.ac}</p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTakeDamage}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-[2px] border border-[#9E1B1B]/80 bg-[#9E1B1B]/28 py-1.5 text-xs font-bold text-[#FCA5A5] hover:bg-[#9E1B1B]/45"
              >
                <Minus className="h-3.5 w-3.5" />
                <span>Damage</span>
              </button>

              <input
                type="number"
                min={1}
                value={hpAmount}
                onChange={(e) => setHpAmount(Math.max(1, parseInt(e.target.value, 10) || 1))}
                aria-label="HP change amount"
                className="w-14 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] py-1.5 text-center text-xs font-bold tabular-nums text-[#F5ECD7]"
              />

              <button
                type="button"
                onClick={() => onAdjustMyHp(Math.max(1, hpAmount), false)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-[2px] border border-[#4D6B45] bg-[#2C3E2A]/60 py-1.5 text-xs font-bold text-[#B8D4AD] hover:bg-[#3A5237]/75"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Heal</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onRollCheck("Initiative", character.initiative, globalHitMode, "check")
                }
                className="inline-flex items-center gap-1 rounded-[2px] border border-[#D9A441]/55 bg-[#D9A441]/15 px-2.5 py-1.5 text-xs font-bold tabular-nums text-[#D9A441] hover:bg-[#D9A441]/25"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>{formatSigned(character.initiative)}</span>
              </button>
            </div>
          </>
        )}

        {/* Death Saves Tracker — ONLY visible when at 0 HP! */}
        {character && character.hpCurrent <= 0 && (
          <div className="flex flex-col gap-2 rounded-[2px] border border-[#9E1B1B] bg-[#9E1B1B]/25 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-display text-xs font-bold tracking-wide text-[#FCA5A5]">
                <Skull className="h-3.5 w-3.5 animate-pulse motion-reduce:animate-none" />
                DOWNED (0 HP) — Death Saves
              </span>
              <button
                type="button"
                onClick={onRollDeathSave}
                className="inline-flex items-center gap-1 rounded-[2px] border border-[#C82828] bg-[#9E1B1B] px-2.5 py-1 text-[11px] font-bold text-[#F5ECD7] hover:bg-[#B91C1C]"
              >
                <Skull className="h-3 w-3" />
                <span>Roll Death Save</span>
              </button>
            </div>

            <div className="flex items-center gap-4 text-[11px]">
              <div className="flex items-center gap-0.5">
                <span className="mr-1 text-[#86EFAC]">Pass</span>
                {[1, 2, 3].map((n) => (
                  <button
                    key={`s-${n}`}
                    type="button"
                    aria-label={`Death save success ${n}`}
                    aria-pressed={deathSaves.successes >= n}
                    onClick={() =>
                      onUpdateDeathSaves({
                        ...deathSaves,
                        successes: deathSaves.successes === n ? n - 1 : n,
                      })
                    }
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
                  >
                    <span
                      className={[
                        "h-3.5 w-3.5 rounded-full border transition-colors",
                        deathSaves.successes >= n
                          ? "border-[#4ADE80] bg-[#16A34A]"
                          : "border-[#B5A48B]/50 bg-[#120E0D]",
                      ].join(" ")}
                    />
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5">
                <span className="mr-1 text-[#FCA5A5]">Fail</span>
                {[1, 2, 3].map((n) => (
                  <button
                    key={`f-${n}`}
                    type="button"
                    aria-label={`Death save failure ${n}`}
                    aria-pressed={deathSaves.failures >= n}
                    onClick={() =>
                      onUpdateDeathSaves({
                        ...deathSaves,
                        failures: deathSaves.failures === n ? n - 1 : n,
                      })
                    }
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
                  >
                    <span
                      className={[
                        "h-3.5 w-3.5 rounded-full border transition-colors",
                        deathSaves.failures >= n
                          ? "border-[#C82828] bg-[#C82828]"
                          : "border-[#B5A48B]/50 bg-[#120E0D]",
                      ].join(" ")}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Spell Slots Tracker */}
      <div className="rounded-xl border border-[#3E2F25] bg-[#1C1614] p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <p className="font-display text-xs font-bold text-[#F5ECD7]">Spell Slots</p>
            {character?.spellSaveDc && (
              <span className="rounded bg-[#7C3AED]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#DDD6FE]">
                DC {character.spellSaveDc}
              </span>
            )}
            {character?.spellAttackBonus !== undefined && (
              <span className="rounded bg-[#D9A441]/18 px-1.5 py-0.5 text-[10px] font-bold text-[#D9A441]">
                Atk {formatSigned(character.spellAttackBonus)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setEditingSlots((v) => !v)}
            className="text-[11px] font-semibold text-[#D9A441] hover:underline"
          >
            {editingSlots ? "Done" : "Edit max"}
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          {activeSpellLevels.map((lvl) => {
            const slot = spellSlots[lvl] ?? { max: 0, used: 0 };
            return (
              <div
                key={lvl}
                className="flex items-center justify-between gap-2 rounded-md border border-[#3E2F25]/80 bg-[#120E0D] px-2.5 py-1.5"
              >
                <span className="text-xs font-bold text-[#DDD6FE]">Lv {lvl}</span>

                {editingSlots ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onAdjustSpellSlotMax(lvl, Math.max(0, slot.max - 1))}
                      className="rounded border border-[#3E2F25] px-1.5 py-0.5 text-xs text-[#B5A48B]"
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-xs font-bold tabular-nums text-[#F5ECD7]">
                      {slot.max}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAdjustSpellSlotMax(lvl, Math.min(6, slot.max + 1))}
                      className="rounded border border-[#3E2F25] px-1.5 py-0.5 text-xs text-[#D9A441]"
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
                            "h-4 w-4 rounded border transition-colors",
                            isUsed
                              ? "border-[#3E2F25] bg-[#1C1614]"
                              : "border-[#A78BFA] bg-[#7C3AED]",
                          ].join(" ")}
                        />
                      );
                    })}
                    <span className="ml-1 text-[10px] tabular-nums text-[#B5A48B]">
                      {slot.max - slot.used}/{slot.max}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Uploaded PDF Sheet Content */}
      {!character ? (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#3E2F25] bg-[#1C1614]/70 px-4 py-8 text-center transition-colors hover:border-[#D9A441]/60 hover:bg-[#1C1614]"
        >
          <FileUp className="h-6 w-6 text-[#D9A441]" />
          <p className="font-display text-sm font-bold text-[#F5ECD7]">
            Upload D&amp;D Beyond PDF Sheet
          </p>
          <p className="max-w-xs text-xs text-[#B5A48B]">
            Reads all pages to extract Stats, Saves, 18 Skills, Actions, Bonus Actions, Reactions &amp; Spells.
          </p>
        </button>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Import All into Presets */}
          <button
            type="button"
            onClick={handleImportAllToPresets}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#D9A441]/55 bg-[#D9A441]/14 py-1.5 text-xs font-bold text-[#F5ECD7] hover:bg-[#D9A441]/25"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#D9A441]" />
            <span>
              Sync PDF Actions ({character.actions.length}), Bonus ({bonusList.length}) &amp; Spells (
              {spellList.length}) to Presets
            </span>
          </button>

          {/* D&D Beyond Sheet Sub-tabs */}
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                ["stats", "Stats"],
                ["actions", `Actions (${character.actions.length})`],
                ["bonus", `Bonus (${bonusList.length})`],
                ["spells", `Spells (${spellList.length})`],
              ] as [SheetSubTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={[
                  "rounded-md border py-1.5 text-[10.5px] font-bold transition-colors",
                  subTab === id
                    ? "border-[#D9A441] bg-[#9E1B1B]/45 text-[#F5ECD7]"
                    : "border-[#3E2F25] bg-[#1C1614] text-[#B5A48B] hover:text-[#F5ECD7]",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>

          {/* SUB-TAB 1: STATS, SAVES & SKILLS */}
          {subTab === "stats" && (
            <>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {ABILITY_META.map(({ key, label }) => {
                  const score = character.abilityScores[key] ?? 10;
                  const mod = Math.floor((score - 10) / 2);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onRollCheck(`${label} Check`, mod, globalHitMode, "check")}
                      className="flex flex-col items-center rounded-lg border border-[#3E2F25] bg-[#1C1614] py-2 transition-colors hover:border-[#D9A441]"
                    >
                      <span className="text-[10px] font-bold text-[#B5A48B]">{label}</span>
                      <span className="text-sm font-black tabular-nums text-[#D9A441]">
                        {formatSigned(mod)}
                      </span>
                      <span className="text-[10px] tabular-nums text-[#B5A48B]">{score}</span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-[#3E2F25] bg-[#1C1614] p-3">
                <p className="mb-2 text-xs font-bold text-[#B5A48B]">Saving Throws</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {character.saves.map((save) => (
                    <button
                      key={save.name}
                      type="button"
                      onClick={() =>
                        onRollCheck(`${save.name} Save`, save.modifier, globalHitMode, "save")
                      }
                      className="flex items-center justify-between rounded-lg border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs transition-colors hover:border-[#D9A441]"
                    >
                      <span className="flex items-center gap-1.5 text-[#F5ECD7]">
                        <span
                          aria-hidden="true"
                          className={[
                            "h-2.5 w-2.5 rounded-full border",
                            save.isProficient
                              ? "border-[#D9A441] bg-[#D9A441]"
                              : "border-[#B5A48B]/50 bg-transparent",
                          ].join(" ")}
                        />
                        {save.isProficient && <span className="sr-only">Proficient in </span>}
                        {save.name}
                      </span>
                      <span className="font-bold tabular-nums text-[#D9A441]">
                        {formatSigned(save.modifier)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {character.skills.length > 0 && (
                <div className="rounded-xl border border-[#3E2F25] bg-[#1C1614] p-3">
                  <p className="mb-2 text-xs font-bold text-[#B5A48B]">Skills</p>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {character.skills.map((skill) => (
                      <button
                        key={skill.name}
                        type="button"
                        onClick={() =>
                          onRollCheck(skill.name, skill.modifier, globalHitMode, "check")
                        }
                        className="flex items-center justify-between rounded-md border border-[#3E2F25]/80 bg-[#120E0D] px-2.5 py-1.5 text-xs transition-colors hover:border-[#D9A441]"
                      >
                        <span className="flex items-center gap-1.5 truncate text-[#F5ECD7]">
                          <span
                            aria-hidden="true"
                            className={[
                              "h-2.5 w-2.5 shrink-0 rounded-full border",
                              skill.isProficient
                                ? "border-[#D9A441] bg-[#D9A441]"
                                : "border-[#B5A48B]/50 bg-transparent",
                            ].join(" ")}
                          />
                          {skill.isProficient && <span className="sr-only">Proficient in </span>}
                          <span className="truncate">{skill.name}</span>
                        </span>
                        <span className="ml-2 font-bold tabular-nums text-[#D9A441]">
                          {formatSigned(skill.modifier)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* SUB-TAB 2: UPLOADED ACTIONS (+ REACTIONS) */}
          {subTab === "actions" && (
            <div className="flex flex-col gap-2">
              {character.actions.length === 0 ? (
                <p className="rounded-xl border border-[#3E2F25] bg-[#1C1614] p-4 text-center text-xs text-[#B5A48B]">
                  No actions parsed from this PDF.
                </p>
              ) : (
                character.actions.map((a, idx) => (
                  <div
                    key={`${a.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#3E2F25] bg-[#1C1614] p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate text-xs font-bold text-[#F5ECD7]">
                        <Swords className="h-3.5 w-3.5 shrink-0 text-[#D9A441]" />
                        <span className="truncate">{a.name}</span>
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-[#B5A48B]">
                        {[
                          a.hitBonus ? `Hit ${formatSigned(a.hitBonus)}` : "",
                          a.damageDice,
                          a.notes,
                        ]
                          .filter(Boolean)
                          .join(" · ") || a.range}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {(a.damageDice || a.hitBonus !== 0) && (
                        <button
                          type="button"
                          onClick={() => onRollPresetDirect(parsedActionToPreset(a, "direct"))}
                          className="rounded-md bg-[#D9A441] px-2 py-1 text-[11px] font-bold text-[#120E0D]"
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
                        className="rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[10px] font-semibold text-[#F5ECD7] hover:border-[#D9A441]"
                      >
                        + Preset
                      </button>
                    </div>
                  </div>
                ))
              )}

              {reactionList.length > 0 && (
                <div className="mt-1 flex flex-col gap-1.5">
                  <p className="text-[11px] font-bold text-[#7DD3FC]">
                    Reactions ({reactionList.length})
                  </p>
                  {reactionList.map((r, idx) => (
                    <div
                      key={`${r.name}-${idx}`}
                      className="rounded-lg border border-[#3E2F25] bg-[#1C1614] px-2.5 py-2 text-xs"
                    >
                      <p className="font-bold text-[#F5ECD7]">{r.name}</p>
                      {r.notes && <p className="text-[11px] text-[#B5A48B]">{r.notes}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 3: UPLOADED BONUS ACTIONS */}
          {subTab === "bonus" && (
            <div className="flex flex-col gap-2">
              {bonusList.length === 0 ? (
                <p className="rounded-xl border border-[#3E2F25] bg-[#1C1614] p-4 text-center text-xs text-[#B5A48B]">
                  No bonus actions found in the uploaded PDF. You can add custom Bonus Actions in the Presets tab.
                </p>
              ) : (
                bonusList.map((b, idx) => (
                  <div
                    key={`${b.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#3E2F25] bg-[#1C1614] p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#FDBA74]">{b.name}</p>
                      <p className="mt-0.5 truncate text-[11px] text-[#B5A48B]">
                        {[b.damageDice, b.range, b.notes].filter(Boolean).join(" · ") || "Bonus Action"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {b.damageDice && (
                        <button
                          type="button"
                          onClick={() => onRollPresetDirect(parsedActionToPreset(b, "direct-ba"))}
                          className="rounded-md bg-[#D9A441] px-2 py-1 text-[11px] font-bold text-[#120E0D]"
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
                        className="rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[10px] font-semibold text-[#F5ECD7] hover:border-[#D9A441]"
                      >
                        + Preset
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* SUB-TAB 4: UPLOADED SPELLS */}
          {subTab === "spells" && (
            <div className="flex flex-col gap-2">
              {spellList.length === 0 ? (
                <p className="rounded-xl border border-[#3E2F25] bg-[#1C1614] p-4 text-center text-xs text-[#B5A48B]">
                  No spells found on this PDF (ensure you export Spell Sheet pages from D&amp;D Beyond).
                </p>
              ) : (
                spellList.map((sp, idx) => (
                  <div
                    key={`${sp.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#3E2F25] bg-[#1C1614] p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#A78BFA]" />
                        <p className="truncate text-xs font-bold text-[#F5ECD7]">{sp.name}</p>
                        <span className="shrink-0 rounded bg-[#7C3AED]/25 px-1.5 py-0.5 text-[9.5px] font-bold text-[#DDD6FE]">
                          {sp.level === 0 ? "Cantrip" : `Lv ${sp.level}`}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[#B5A48B]">
                        {[sp.castingTime, sp.range, sp.saveOrAttack, sp.damageDice]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {(sp.damageDice || /hit|\+\d+/i.test(sp.saveOrAttack)) && (
                        <button
                          type="button"
                          onClick={() =>
                            onRollPresetDirect(
                              parsedSpellToPreset(sp, character.spellAttackBonus)
                            )
                          }
                          className="rounded-md bg-[#7C3AED] px-2 py-1 text-[11px] font-bold text-white hover:bg-[#8B5CF6]"
                        >
                          Cast
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onImportPresets([
                            parsedSpellToPreset(sp, character.spellAttackBonus),
                          ]);
                          setImportedMsg(`Added spell "${sp.name}" to Presets.`);
                        }}
                        className="rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[10px] font-semibold text-[#F5ECD7] hover:border-[#D9A441]"
                      >
                        + Preset
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Portrait, Cut-In Banner & SFX (placed below active combat sheet) */}
      <AssetUploaderCard />
    </section>
  );
}
