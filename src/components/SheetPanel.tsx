"use client";

import React, { useRef, useState } from "react";
import {
  FileUp,
  Heart,
  Shield,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { formatSigned, parseFormulaToPresetGroups } from "@/lib/diceEngine";
import { parseDnDBeyondPdf } from "@/lib/pdfParser";
import { ActionPreset, HitMode, ParsedCharacter } from "@/lib/types";

interface SheetPanelProps {
  character: ParsedCharacter | null;
  onCharacterLoaded: (character: ParsedCharacter | null) => void;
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
  onCharacterLoaded,
  onImportPresets,
  onRollCheck,
}: SheetPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<HitMode>("normal");
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importedMsg, setImportedMsg] = useState<string | null>(null);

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

  return (
    <section aria-label="Character Sheet PDF Roller" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-[#F2EFE9]">
            Character Sheet
          </h2>
          <p className="text-[11px] text-[#939CAE]">
            Import a D&amp;D Beyond PDF for 1-click checks, saves, and presets.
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

      {!character ? (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#283042] bg-[#171B24]/60 px-4 py-10 text-center transition-colors hover:border-[#E8A838]/60 hover:bg-[#171B24]"
        >
          <FileUp className="h-7 w-7 text-[#E8A838]" />
          <p className="text-sm font-semibold text-[#F2EFE9]">
            Upload D&amp;D Beyond PDF Sheet
          </p>
          <p className="max-w-xs text-xs text-[#939CAE]">
            Extracts ability scores, saving throws, all 18 skills, initiative, and weapon actions locally in your browser.
          </p>
        </button>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Character summary banner */}
          <div className="rounded-xl border border-[#283042] bg-[#171B24] p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#F2EFE9]">
                  {character.name}
                </h3>
                <p className="text-[11px] text-[#939CAE]">
                  {[character.race, character.classLevel].filter(Boolean).join(" · ") ||
                    "Imported Hero"}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onRollCheck("Initiative", character.initiative, mode, "check")
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#E8A838]/50 bg-[#E8A838]/15 px-2.5 py-1 text-xs font-bold tabular-nums text-[#E8A838] hover:bg-[#E8A838]/25"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>Init {formatSigned(character.initiative)}</span>
              </button>
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
              <div className="rounded-lg border border-[#283042] bg-[#0F1117] py-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#939CAE]">
                  <Shield className="h-3 w-3 text-[#60A5FA]" /> AC
                </span>
                <p className="font-black text-[#F2EFE9]">{character.ac}</p>
              </div>
              <div className="rounded-lg border border-[#283042] bg-[#0F1117] py-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] text-[#939CAE]">
                  <Heart className="h-3 w-3 text-[#E0533C]" /> Max HP
                </span>
                <p className="font-black text-[#F2EFE9]">{character.hpMax}</p>
              </div>
              <div className="rounded-lg border border-[#283042] bg-[#0F1117] py-1.5">
                <span className="text-[10px] text-[#939CAE]">Proficiency</span>
                <p className="font-black text-[#E8A838]">
                  {formatSigned(character.proficiencyBonus)}
                </p>
              </div>
            </div>

            {character.actions.length > 0 && (
              <button
                type="button"
                onClick={handleImportWeapons}
                className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E8A838]/50 bg-[#E8A838]/12 py-1.5 text-xs font-bold text-[#E8A838] hover:bg-[#E8A838]/22"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Import {character.actions.length} PDF weapons into Presets</span>
              </button>
            )}
          </div>

          {/* Roll Mode selector (Normal / Adv / Dis) */}
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ["normal", "Normal"],
                ["adv", "Advantage"],
                ["disadv", "Disadvantage"],
              ] as [HitMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={[
                  "rounded-lg border py-1 text-xs font-bold transition-colors",
                  mode === m
                    ? "border-[#E8A838] bg-[#E8A838]/18 text-[#E8A838]"
                    : "border-[#283042] bg-[#171B24] text-[#939CAE] hover:text-[#F2EFE9]",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>

          {/* 6 Ability Checks */}
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {ABILITY_META.map(({ key, label }) => {
              const score = character.abilityScores[key] ?? 10;
              const mod = Math.floor((score - 10) / 2);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onRollCheck(`${label} Check`, mod, mode, "check")}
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
                    onRollCheck(`${save.name} Save`, save.modifier, mode, "save")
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
                      onRollCheck(skill.name, skill.modifier, mode, "check")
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
