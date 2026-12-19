"use client";

import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  FileUp,
  Heart,
  Minus,
  Moon,
  Plus,
  Shield,
  Skull,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from "lucide-react";
import { formatSigned, parseFormulaToPresetGroups } from "@/lib/diceEngine";
import { parseDnDBeyondPdf } from "@/lib/pdfParser";
import {
  ActionPreset,
  DeathSaves,
  HitMode,
  ParsedCharacter,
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
  onRollCheck: (label: string, modifier: number, mode: HitMode, kind: "check" | "save") => void;
}

const ABILITY_META = [
  { key: "str", label: "STR" },
  { key: "dex", label: "DEX" },
  { key: "con", label: "CON" },
  { key: "int", label: "INT" },
  { key: "wis", label: "WIS" },
  { key: "cha", label: "CHA" },
];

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
  onRollCheck,
}: SheetPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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

  const handleImportWeapons = () => {
    if (!character || character.actions.length === 0) return;
    const converted: ActionPreset[] = character.actions.map((a, idx) => {
      const { groups, flatModifier } = parseFormulaToPresetGroups(a.damageDice);
      return {
        id: `pdf-${Date.now()}-${idx}`,
        name: a.name,
        range: a.range,
        hasHit: true,
        hitBonus: a.hitBonus,
        groups,
        flatModifier,
        notes: a.notes,
      };
    });
    onImportPresets(converted);
    setImportedMsg(`Imported ${converted.length} weapon presets into Presets tab.`);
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

  return (
    <section aria-label="Character Sheet PDF Roller" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-[#F2EFE9]">
            Character Sheet
          </h2>
          <p className="text-[11px] text-[#939CAE]">
            HP, Death Saves, Spell Slots, and D&amp;D Beyond PDF checks.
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
            className="inline-flex items-center gap-1 rounded-lg bg-[#E8A838] px-2.5 py-1.5 text-xs font-bold text-[#0F1117] hover:bg-[#F3B94F] disabled:opacity-50"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>{isParsing ? "Reading…" : character ? "Replace PDF" : "Import PDF"}</span>
          </button>
          {character && (
            <button
              type="button"
              onClick={() => onCharacterLoaded(null)}
              title="Clear imported sheet"
              className="rounded-lg border border-[#283042] bg-[#171B24] p-1.5 text-[#939CAE] hover:text-[#E0533C]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#E0533C]/60 bg-[#E0533C]/15 px-3 py-2 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {importedMsg && (
        <div className="rounded-lg border border-[#4ADE80]/50 bg-[#4ADE80]/12 px-3 py-2 text-xs text-[#86EFAC]">
          {importedMsg}
        </div>
      )}

      {/* Auto Concentration Check Prompt on Damage */}
      {concentrationDc !== null && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E8A838] bg-[#E8A838]/15 px-3 py-2">
          <div className="flex items-center gap-2 text-xs">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#E8A838]" />
            <span>
              Concentrating? <strong className="text-[#FACC15]">DC {concentrationDc} CON Save</strong>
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
              className="rounded-md bg-[#E8A838] px-2.5 py-1 text-[11px] font-bold text-[#0F1117]"
            >
              Roll CON {formatSigned(conSaveMod)}
            </button>
            <button
              type="button"
              onClick={() => setConcentrationDc(null)}
              className="text-xs text-[#939CAE] hover:text-[#F2EFE9]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Interactive HP, Temp HP & Rest Card (works even before PDF upload or synced with PDF/Token!) */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-[#283042] bg-[#171B24] p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-[#F2EFE9]">
              {character?.name ?? "Vitals & Rest"}
            </h3>
            <p className="text-[11px] text-[#939CAE]">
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
              className="inline-flex items-center gap-1 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-[10px] font-bold text-[#939CAE] hover:border-[#E8A838] hover:text-[#F2EFE9]"
            >
              <Sun className="h-3 w-3 text-[#E8A838]" />
              <span>Short</span>
            </button>
            <button
              type="button"
              onClick={onLongRest}
              title="Long Rest (restores Max HP, Spell Slots, Death Saves)"
              className="inline-flex items-center gap-1 rounded-md border border-[#8B6CE8]/50 bg-[#8B6CE8]/18 px-2 py-1 text-[10px] font-bold text-[#DDD6FE] hover:bg-[#8B6CE8]/30"
            >
              <Moon className="h-3 w-3" />
              <span>Long Rest</span>
            </button>
          </div>
        </div>

        {character && (
          <>
            <div className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
              <div className="rounded-lg border border-[#283042] bg-[#0F1117] py-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#939CAE]">
                  <Heart className="h-3 w-3 text-[#E0533C]" /> HP
                </span>
                <p className="font-black text-[#F2EFE9]">
                  {character.hpCurrent}/{character.hpMax}
                </p>
              </div>
              <div className="rounded-lg border border-[#283042] bg-[#0F1117] py-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#38BDF8]">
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
                  className="w-full bg-transparent text-center font-black text-[#38BDF8] focus:outline-none"
                />
              </div>
              <div className="rounded-lg border border-[#283042] bg-[#0F1117] py-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#939CAE]">
                  <Shield className="h-3 w-3 text-[#60A5FA]" /> AC
                </span>
                <p className="font-black text-[#E8A838]">{character.ac}</p>
              </div>
            </div>

            {/* Quick -Dmg / Amount / +Heal + Initiative */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTakeDamage}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#E0533C]/50 bg-[#E0533C]/18 py-1.5 text-xs font-bold text-[#FCA5A5] hover:bg-[#E0533C]/30"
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
                className="w-14 rounded-lg border border-[#283042] bg-[#0F1117] py-1.5 text-center text-xs font-bold tabular-nums text-[#F2EFE9]"
              />

              <button
                type="button"
                onClick={() => onAdjustMyHp(Math.max(1, hpAmount), false)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#4ADE80]/50 bg-[#4ADE80]/15 py-1.5 text-xs font-bold text-[#86EFAC] hover:bg-[#4ADE80]/28"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Heal</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onRollCheck("Initiative", character.initiative, globalHitMode, "check")
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#E8A838]/50 bg-[#E8A838]/15 px-2.5 py-1.5 text-xs font-bold tabular-nums text-[#E8A838] hover:bg-[#E8A838]/25"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>{formatSigned(character.initiative)}</span>
              </button>
            </div>
          </>
        )}

        {/* Death Saves Tracker */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#283042] pt-2">
          <div className="flex items-center gap-3 text-[11px]">
            <div className="flex items-center gap-1">
              <span className="text-[#86EFAC]">Pass</span>
              {[1, 2, 3].map((n) => (
                <button
                  key={`s-${n}`}
                  type="button"
                  aria-label={`Death save success ${n}`}
                  onClick={() =>
                    onUpdateDeathSaves({
                      ...deathSaves,
                      successes: deathSaves.successes === n ? n - 1 : n,
                    })
                  }
                  className={[
                    "h-3.5 w-3.5 rounded-full border transition-colors",
                    deathSaves.successes >= n
                      ? "border-[#4ADE80] bg-[#4ADE80]"
                      : "border-[#283042] bg-[#0F1117]",
                  ].join(" ")}
                />
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[#FCA5A5]">Fail</span>
              {[1, 2, 3].map((n) => (
                <button
                  key={`f-${n}`}
                  type="button"
                  aria-label={`Death save failure ${n}`}
                  onClick={() =>
                    onUpdateDeathSaves({
                      ...deathSaves,
                      failures: deathSaves.failures === n ? n - 1 : n,
                    })
                  }
                  className={[
                    "h-3.5 w-3.5 rounded-full border transition-colors",
                    deathSaves.failures >= n
                      ? "border-[#E0533C] bg-[#E0533C]"
                      : "border-[#283042] bg-[#0F1117]",
                  ].join(" ")}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onRollDeathSave}
            className="inline-flex items-center gap-1 rounded-md border border-[#E0533C]/50 bg-[#E0533C]/15 px-2.5 py-1 text-[11px] font-bold text-[#FCA5A5] hover:bg-[#E0533C]/28"
          >
            <Skull className="h-3 w-3" />
            <span>Roll Death Save</span>
          </button>
        </div>
      </div>

      {/* Spell Slots Tracker (1st–9th level checkboxes) */}
      <div className="rounded-xl border border-[#283042] bg-[#171B24] p-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-bold text-[#F2EFE9]">Spell Slots</p>
          <button
            type="button"
            onClick={() => setEditingSlots((v) => !v)}
            className="text-[11px] font-semibold text-[#E8A838] hover:underline"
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
                className="flex items-center justify-between gap-2 rounded-md border border-[#283042]/70 bg-[#0F1117] px-2.5 py-1.5"
              >
                <span className="text-xs font-bold text-[#C4B5FD]">Lv {lvl}</span>

                {editingSlots ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onAdjustSpellSlotMax(lvl, Math.max(0, slot.max - 1))}
                      className="rounded border border-[#283042] px-1.5 py-0.5 text-xs text-[#939CAE]"
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-xs font-bold tabular-nums text-[#F2EFE9]">
                      {slot.max}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAdjustSpellSlotMax(lvl, Math.min(6, slot.max + 1))}
                      className="rounded border border-[#283042] px-1.5 py-0.5 text-xs text-[#E8A838]"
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
                              ? "border-[#283042] bg-[#171B24]"
                              : "border-[#8B6CE8] bg-[#8B6CE8]",
                          ].join(" ")}
                        />
                      );
                    })}
                    <span className="ml-1 text-[10px] tabular-nums text-[#939CAE]">
                      {slot.max - slot.used}/{slot.max}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* PDF Character Sheet Stats / Saves / Skills */}
      {!character ? (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#283042] bg-[#171B24]/60 px-4 py-8 text-center transition-colors hover:border-[#E8A838]/60 hover:bg-[#171B24]"
        >
          <FileUp className="h-6 w-6 text-[#E8A838]" />
          <p className="text-sm font-semibold text-[#F2EFE9]">
            Upload D&amp;D Beyond PDF Sheet
          </p>
          <p className="max-w-xs text-xs text-[#939CAE]">
            Extracts Ability Scores, Saving Throws, all 18 Skills, AC/HP, and Weapon Presets.
          </p>
        </button>
      ) : (
        <div className="flex flex-col gap-3">
          {character.actions.length > 0 && (
            <button
              type="button"
              onClick={handleImportWeapons}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E8A838]/50 bg-[#E8A838]/12 py-1.5 text-xs font-bold text-[#E8A838] hover:bg-[#E8A838]/22"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Import {character.actions.length} PDF weapons into Presets</span>
            </button>
          )}

          {/* 6 Ability Checks */}
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {ABILITY_META.map(({ key, label }) => {
              const score = character.abilityScores[key] ?? 10;
              const mod = Math.floor((score - 10) / 2);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onRollCheck(`${label} Check`, mod, globalHitMode, "check")}
                  className="flex flex-col items-center rounded-lg border border-[#283042] bg-[#171B24] py-2 transition-colors hover:border-[#E8A838]"
                >
                  <span className="text-[10px] font-bold text-[#939CAE]">{label}</span>
                  <span className="text-sm font-black tabular-nums text-[#E8A838]">
                    {formatSigned(mod)}
                  </span>
                  <span className="text-[10px] tabular-nums text-[#939CAE]">{score}</span>
                </button>
              );
            })}
          </div>

          {/* Saving Throws */}
          <div className="rounded-xl border border-[#283042] bg-[#171B24] p-3">
            <p className="mb-2 text-xs font-bold text-[#939CAE]">Saving Throws</p>
            <div className="grid grid-cols-2 gap-1.5">
              {character.saves.map((save) => (
                <button
                  key={save.name}
                  type="button"
                  onClick={() =>
                    onRollCheck(`${save.name} Save`, save.modifier, globalHitMode, "save")
                  }
                  className="flex items-center justify-between rounded-lg border border-[#283042] bg-[#0F1117] px-2.5 py-1.5 text-xs transition-colors hover:border-[#E8A838]"
                >
                  <span className="flex items-center gap-1.5 text-[#F2EFE9]">
                    <span
                      className={[
                        "h-2 w-2 rounded-full",
                        save.isProficient ? "bg-[#E8A838]" : "bg-[#283042]",
                      ].join(" ")}
                    />
                    {save.name}
                  </span>
                  <span className="font-bold tabular-nums text-[#E8A838]">
                    {formatSigned(save.modifier)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Skills */}
          {character.skills.length > 0 && (
            <div className="rounded-xl border border-[#283042] bg-[#171B24] p-3">
              <p className="mb-2 text-xs font-bold text-[#939CAE]">Skills</p>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {character.skills.map((skill) => (
                  <button
                    key={skill.name}
                    type="button"
                    onClick={() =>
                      onRollCheck(skill.name, skill.modifier, globalHitMode, "check")
                    }
                    className="flex items-center justify-between rounded-md border border-[#283042]/70 bg-[#0F1117] px-2.5 py-1.5 text-xs transition-colors hover:border-[#E8A838]"
                  >
                    <span className="flex items-center gap-1.5 truncate text-[#F2EFE9]">
                      <span
                        className={[
                          "h-2 w-2 shrink-0 rounded-full",
                          skill.isProficient ? "bg-[#E8A838]" : "bg-[#283042]",
                        ].join(" ")}
                      />
                      <span className="truncate">{skill.name}</span>
                    </span>
                    <span className="ml-2 font-bold tabular-nums text-[#E8A838]">
                      {formatSigned(skill.modifier)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
