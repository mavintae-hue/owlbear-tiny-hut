"use client";

import React, { useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  EyeOff,
  Palette,
  ScrollText,
  Trash2,
  Upload,
} from "lucide-react";
import {
  DAMAGE_TYPE_META,
  DICE_COLORS,
  DICE_THEMES,
} from "@/lib/constants";
import { formatSigned } from "@/lib/diceEngine";
import { ExportBundle, RollPayload, UserSettings } from "@/lib/types";

interface LogAndStylePanelProps {
  logs: RollPayload[];
  settings: UserSettings;
  transport: "owlbear" | "local";
  canClearLogs: boolean;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onClearLogs: () => void;
  onExportJson: () => void;
  onImportJson: (bundle: ExportBundle) => void;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  return `${d.getHours().toString().padStart(2, "0")}:${d
    .getMinutes()
    .toString()
    .padStart(2, "0")}`;
}

export default function LogAndStylePanel({
  logs,
  settings,
  transport,
  canClearLogs,
  onUpdateSettings,
  onClearLogs,
  onExportJson,
  onImportJson,
}: LogAndStylePanelProps) {
  const importRef = useRef<HTMLInputElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  const manifestUrl =
    typeof window !== "undefined" ? `${window.location.origin}/manifest.json` : "/manifest.json";

  const handleCopyManifest = async () => {
    try {
      await navigator.clipboard.writeText(manifestUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportBundle;
      if (!Array.isArray(parsed.presets)) {
        throw new Error("Invalid backup file format.");
      }
      onImportJson(parsed);
      setImportStatus(`Restored ${parsed.presets.length} presets from backup.`);
    } catch {
      setImportStatus("Could not import that JSON file.");
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  };

  return (
    <section
      aria-label="Roll Log and Dice Settings"
      className="fvtt-sheet-bg flex flex-col overflow-hidden rounded-[2px] border border-[#B89F6B]/70 shadow-xl"
    >
      {/* Crimson Header */}
      <header className="fvtt-header-bg flex items-center justify-between gap-2 px-3.5 py-3 text-[#F9F7F2]">
        <div>
          <h2 className="flex items-center gap-1.5 font-display text-base font-bold tracking-wide text-[#F9F7F2]">
            <ScrollText className="h-4 w-4 text-[#B89F6B]" />
            <span>Room Roll Log</span>
          </h2>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#D8C5A0]">
            Dice Style, Rules &amp; Backup
          </p>
        </div>
        {canClearLogs && logs.length > 0 && (
          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#B89F6B]/60 bg-[#1A1816]/85 px-2 py-1 text-[10.5px] font-bold uppercase text-[#FCA5A5] hover:bg-[#8B1E2B] hover:text-white"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear</span>
          </button>
        )}
      </header>

      <div className="flex flex-col gap-3 p-2.5">
        {/* LIVE ROLL LOG */}
        <div className="fvtt-card rounded-[2px] p-2.5">
          {logs.length === 0 ? (
            <p className="py-5 text-center text-xs text-[#5F5649]">
              No rolls yet. Throw a preset or mixed dice pool to see live results here.
            </p>
          ) : (
            <ul className="flex max-h-[260px] flex-col gap-1.5 overflow-y-auto pr-1">
              {logs.slice(0, 20).map((log) => (
                <li
                  key={log.id}
                  className={[
                    "rounded-[2px] border p-2",
                    log.isSecret
                      ? "border-[#8B1E2B] bg-[#5C161D]/10"
                      : log.isNat20
                      ? "border-[#B89F6B] bg-[#D9A441]/18"
                      : log.isNat1
                      ? "border-[#8B1E2B] bg-[#8B1E2B]/14"
                      : "border-[#E0D8C8] bg-[#EFEADE]",
                  ].join(" ")}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: log.playerColor }}
                        />
                        <span className="truncate text-xs font-bold text-[#1E1B18]">
                          {log.playerName}
                        </span>
                        <span className="text-[10px] tabular-nums text-[#7A6F5E]">
                          {formatClock(log.timestamp)}
                        </span>
                        {log.isSecret && (
                          <span className="inline-flex items-center gap-0.5 rounded-[2px] bg-[#5C161D] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#F9F7F2]">
                            <EyeOff className="h-2.5 w-2.5" /> Secret
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-[#5F5649]">
                        {log.actionName}
                      </p>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      {log.hitResult && log.damageTotal !== undefined ? (
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-[2px] bg-[#2C2825] px-1.5 py-0.5 text-[11px] font-bold text-[#D8C5A0]">
                            Hit {log.hitResult.total}
                          </span>
                          <span className="text-base font-black text-[#1E1B18]">
                            {log.damageTotal}
                          </span>
                        </div>
                      ) : (
                        <span
                          className={[
                            "text-lg font-black",
                            log.isNat20
                              ? "text-[#8A6D3B]"
                              : log.isNat1
                              ? "text-[#8B1E2B]"
                              : "text-[#1E1B18]",
                          ].join(" ")}
                        >
                          {log.grandTotal}
                        </span>
                      )}
                    </div>
                  </div>

                  {log.hitResult && (
                    <p className="mt-1 text-[10.5px] tabular-nums text-[#5F5649]">
                      d20: [{log.hitResult.rawRolls.join(", ")}]
                      {log.hitResult.bonusDice?.map((b, i) => (
                        <span key={i} className="font-semibold text-[#8A6D3B]">
                          {" "}
                          + {b.label}({b.roll})
                        </span>
                      ))}{" "}
                      {log.hitResult.modifier !== 0
                        ? formatSigned(log.hitResult.modifier)
                        : ""}{" "}
                      = <strong className="text-[#1E1B18]">{log.hitResult.total}</strong>
                      {log.splashMessage ? ` — ${log.splashMessage}` : ""}
                    </p>
                  )}

                  {log.damageGroups && log.damageGroups.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] tabular-nums">
                      {log.damageGroups.map((g, idx) => {
                        const meta = g.damageType ? DAMAGE_TYPE_META[g.damageType] : null;
                        return (
                          <span
                            key={idx}
                            className="rounded-[2px] border border-[#1E1B18]/15 bg-[#2C2825] px-1.5 py-0.5 font-semibold"
                            style={{ color: meta?.color ?? "#F9F7F2" }}
                          >
                            {g.label}: {g.subtotal} [{g.rolls.join(",")}
                            {g.crunchyBonus > 0 ? `+${g.crunchyBonus}` : ""}]
                          </span>
                        );
                      })}
                      {typeof log.damageFlatModifier === "number" &&
                        log.damageFlatModifier !== 0 && (
                          <span className="rounded-[2px] border border-[#C9BFA9] bg-[#F9F7F2] px-1.5 py-0.5 font-semibold text-[#1E1B18]">
                            Mod {formatSigned(log.damageFlatModifier)}
                          </span>
                        )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 3D DICE STYLE & TABLE RULES */}
        <div className="fvtt-card flex flex-col gap-3 rounded-[2px] p-3">
          <h3 className="flex items-center gap-1.5 border-b border-[#C9BFA9] pb-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#5C161D]">
            <Palette className="h-3.5 w-3.5" />
            <span>3D Dice Style &amp; Rules</span>
          </h3>

          <div>
            <span className="mb-1.5 block text-[10.5px] font-bold uppercase tracking-wide text-[#5F5649]">
              Dice color
            </span>
            <div className="flex flex-wrap gap-1.5">
              {DICE_COLORS.map((c) => {
                const selected = settings.diceColor === c.hex;
                return (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.name}
                    aria-label={c.name}
                    aria-pressed={selected}
                    onClick={() => onUpdateSettings({ diceColor: c.hex })}
                    className={[
                      "flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 text-xs font-black text-white transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5C161D]",
                      selected
                        ? "border-[#5C161D] ring-2 ring-[#B89F6B]"
                        : "border-[#1E1B18]/30",
                    ].join(" ")}
                    style={{ backgroundColor: c.hex }}
                  >
                    {selected && (
                      <span
                        aria-hidden="true"
                        style={{ textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}
                      >
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[10.5px] font-bold uppercase tracking-wide text-[#5F5649]">
              3D texture
            </span>
            <div className="flex flex-wrap gap-1">
              {DICE_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onUpdateSettings({ diceTheme: t.id })}
                  className={[
                    "cursor-pointer rounded-[2px] border px-2 py-1 text-[10.5px] font-bold transition-colors",
                    settings.diceTheme === t.id
                      ? "border-[#5C161D] bg-[#5C161D] text-[#F9F7F2]"
                      : "border-[#C9BFA9] bg-[#EFEADE] text-[#5F5649] hover:border-[#B89F6B] hover:text-[#1E1B18]",
                  ].join(" ")}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>

          {/* Crit Rule + 3D Toggle */}
          <div className="grid grid-cols-1 gap-2 border-t border-[#C9BFA9] pt-2.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#5F5649]">
                Critical hit rule
              </span>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ critRule: "double" })}
                  className={[
                    "cursor-pointer rounded-[2px] border py-1 text-[10.5px] font-bold",
                    settings.critRule === "double"
                      ? "border-[#5C161D] bg-[#5C161D] text-[#F9F7F2]"
                      : "border-[#C9BFA9] bg-[#EFEADE] text-[#5F5649]",
                  ].join(" ")}
                >
                  5e Double
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ critRule: "crunchy" })}
                  className={[
                    "cursor-pointer rounded-[2px] border py-1 text-[10.5px] font-bold",
                    settings.critRule === "crunchy"
                      ? "border-[#5C161D] bg-[#5C161D] text-[#F9F7F2]"
                      : "border-[#C9BFA9] bg-[#EFEADE] text-[#5F5649]",
                  ].join(" ")}
                >
                  Crunchy
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#5F5649]">
                3D map dice overlay
              </span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ enable3D: !settings.enable3D })}
                className={[
                  "cursor-pointer rounded-[2px] border py-1 text-[10.5px] font-bold",
                  settings.enable3D
                    ? "border-[#2D5E2E] bg-[#2D5E2E] text-[#F9F7F2]"
                    : "border-[#C9BFA9] bg-[#EFEADE] text-[#5F5649]",
                ].join(" ")}
              >
                {settings.enable3D ? "3D Dice Enabled" : "Instant Mode (No 3D)"}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 sm:col-span-2">
              <span className="text-[10.5px] font-semibold text-[#5F5649]">
                Auto-spend Inspiration &amp; Guidance on roll
              </span>
              <button
                type="button"
                aria-pressed={Boolean(settings.autoConsumeBuffs)}
                onClick={() =>
                  onUpdateSettings({ autoConsumeBuffs: !settings.autoConsumeBuffs })
                }
                className={[
                  "cursor-pointer rounded-[2px] border px-2.5 py-1 text-[10.5px] font-bold",
                  settings.autoConsumeBuffs
                    ? "border-[#B89F6B] bg-[#2C2825] text-[#D8C5A0]"
                    : "border-[#C9BFA9] bg-[#EFEADE] text-[#5F5649]",
                ].join(" ")}
              >
                {settings.autoConsumeBuffs ? "Auto-Spend ON" : "Manual"}
              </button>
            </div>
          </div>

          {/* JSON Export / Import */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[#C9BFA9] pt-2.5">
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-[#1E1B18] bg-[#2C2825] px-2.5 py-1.5 text-xs font-bold text-[#F9F7F2] hover:bg-[#5C161D]"
            >
              <Download className="h-3.5 w-3.5 text-[#B89F6B]" />
              <span>Export JSON</span>
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-[#C9BFA9] bg-[#EFEADE] px-2.5 py-1.5 text-xs font-bold text-[#1E1B18] hover:border-[#5C161D]"
            >
              <Upload className="h-3.5 w-3.5 text-[#5C161D]" />
              <span>Import JSON</span>
            </button>
          </div>
          {importStatus && (
            <p className="text-[11px] font-semibold text-[#5C161D]">{importStatus}</p>
          )}
        </div>

        {transport !== "owlbear" && (
          <div className="fvtt-card rounded-[2px] p-3">
            <p className="font-display text-xs font-bold text-[#1E1B18]">
              Add to Owlbear Rodeo
            </p>
            <p className="mt-0.5 text-[11px] text-[#5F5649]">
              Paste this manifest URL under Profile → Extensions → Add Custom Extension.
            </p>
            <div className="mt-2 flex items-center gap-1.5">
              <code className="min-w-0 flex-1 truncate rounded-[2px] border border-[#C9BFA9] bg-[#EFEADE] px-2 py-1.5 text-[11px] text-[#1E1B18]">
                {manifestUrl}
              </code>
              <button
                type="button"
                onClick={handleCopyManifest}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[2px] bg-[#5C161D] px-2.5 py-1.5 text-xs font-bold text-[#F9F7F2] hover:bg-[#8B1E2B]"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
