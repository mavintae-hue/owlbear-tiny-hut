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
    <section aria-label="Roll Log and Dice Settings" className="flex flex-col gap-4">
      {/* LIVE ROLL LOG */}
      <div className="rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 font-display text-sm font-bold tracking-wide text-[#F5ECD7]">
            <ScrollText className="h-4 w-4 text-[#D9A441]" />
            <span>Room Roll Log</span>
          </h2>
          {canClearLogs && logs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex items-center gap-1 text-[11px] text-[#B5A48B] hover:text-[#C82828]"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
        <div className="dnd-rule mb-2.5" />

        {logs.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#B5A48B]">
            No rolls yet. Throw a preset or mixed dice pool to see live results here.
          </p>
        ) : (
          <ul className="flex max-h-[260px] flex-col gap-2 overflow-y-auto pr-1">
            {logs.slice(0, 20).map((log) => (
              <li
                key={log.id}
                className={[
                  "rounded-[2px] border p-2.5",
                  log.isSecret
                    ? "border-[#9E1B1B]/80 bg-[#2A1416]/90"
                    : log.isNat20
                    ? "border-[#D9A441]/75 bg-[#D9A441]/12"
                    : log.isNat1
                    ? "border-[#C82828]/70 bg-[#9E1B1B]/18"
                    : "border-[#3E2F25] bg-[#120E0D]",
                ].join(" ")}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: log.playerColor }}
                      />
                      <span className="truncate text-xs font-bold text-[#F5ECD7]">
                        {log.playerName}
                      </span>
                      <span className="text-[10px] tabular-nums text-[#B5A48B]">
                        {formatClock(log.timestamp)}
                      </span>
                      {log.isSecret && (
                        <span className="inline-flex items-center gap-0.5 rounded-[2px] border border-[#9E1B1B]/70 bg-[#2A1416] px-1.5 py-0.5 text-[9px] font-bold text-[#FCA5A5]">
                          <EyeOff className="h-2.5 w-2.5" /> Secret
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[#B5A48B]">
                      {log.actionName}
                    </p>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    {log.hitResult && log.damageTotal !== undefined ? (
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-[#D9A441]/18 px-1.5 py-0.5 text-xs font-bold text-[#D9A441]">
                          Hit {log.hitResult.total}
                        </span>
                        <span className="text-base font-black text-[#F5ECD7]">
                          {log.damageTotal}
                        </span>
                      </div>
                    ) : (
                      <span
                        className={[
                          "text-lg font-black",
                          log.isNat20
                            ? "text-[#FACC15]"
                            : log.isNat1
                            ? "text-[#FCA5A5]"
                            : "text-[#F5ECD7]",
                        ].join(" ")}
                      >
                        {log.grandTotal}
                      </span>
                    )}
                  </div>
                </div>

                {log.hitResult && (
                  <p className="mt-1 text-[11px] tabular-nums text-[#B5A48B]">
                    d20: [{log.hitResult.rawRolls.join(", ")}]
                    {log.hitResult.bonusDice?.map((b, i) => (
                      <span key={i} className="text-[#FACC15]">
                        {" "}
                        + {b.label}({b.roll})
                      </span>
                    ))}{" "}
                    {log.hitResult.modifier !== 0
                      ? formatSigned(log.hitResult.modifier)
                      : ""}{" "}
                    = <strong className="text-[#D9A441]">{log.hitResult.total}</strong>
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
                          className="rounded px-1.5 py-0.5 font-semibold"
                          style={{
                            backgroundColor: meta?.bg ?? "rgba(255,255,255,0.08)",
                            color: meta?.color ?? "#F5ECD7",
                          }}
                        >
                          {g.label}: {g.subtotal} [{g.rolls.join(",")}
                          {g.crunchyBonus > 0 ? `+${g.crunchyBonus}` : ""}]
                        </span>
                      );
                    })}
                    {typeof log.damageFlatModifier === "number" &&
                      log.damageFlatModifier !== 0 && (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 font-semibold text-[#F5ECD7]">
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
      <div className="flex flex-col gap-3 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-3">
        <h3 className="flex items-center gap-1.5 font-display text-xs font-bold tracking-wide text-[#F5ECD7]">
          <Palette className="h-3.5 w-3.5 text-[#D9A441]" />
          <span>3D Dice Style &amp; Rules</span>
        </h3>

        <div>
          <span className="mb-1.5 block text-[11px] text-[#B5A48B]">Dice color</span>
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
                    "flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 text-xs font-black text-white transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]",
                    selected
                      ? "border-[#D9A441] ring-2 ring-[#D9A441]/40"
                      : "border-white/20",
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
          <span className="mb-1.5 block text-[11px] text-[#B5A48B]">3D texture</span>
          <div className="flex flex-wrap gap-1.5">
            {DICE_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onUpdateSettings({ diceTheme: t.id })}
                className={[
                  "rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors",
                  settings.diceTheme === t.id
                    ? "border-[#D9A441] bg-[#9E1B1B]/35 text-[#F5ECD7]"
                    : "border-[#3E2F25] bg-[#120E0D] text-[#B5A48B] hover:text-[#F5ECD7]",
                ].join(" ")}
              >
                {t.name}
              </button>
            ))}
          </div>
        </div>

        {/* Crit Rule + 3D Toggle */}
        <div className="grid grid-cols-1 gap-2 border-t border-[#3E2F25] pt-2.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-[#B5A48B]">Critical hit rule</span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => onUpdateSettings({ critRule: "double" })}
                className={[
                  "rounded-[2px] border py-1 text-[11px] font-bold",
                  settings.critRule === "double"
                    ? "border-[#D9A441] bg-[#9E1B1B]/35 text-[#F5ECD7]"
                    : "border-[#3E2F25] bg-[#120E0D] text-[#B5A48B]",
                ].join(" ")}
              >
                5e Double
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ critRule: "crunchy" })}
                className={[
                  "rounded-[2px] border py-1 text-[11px] font-bold",
                  settings.critRule === "crunchy"
                    ? "border-[#D9A441] bg-[#9E1B1B]/35 text-[#F5ECD7]"
                    : "border-[#3E2F25] bg-[#120E0D] text-[#B5A48B]",
                ].join(" ")}
              >
                Crunchy
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-[#B5A48B]">3D map dice overlay</span>
            <button
              type="button"
              onClick={() => onUpdateSettings({ enable3D: !settings.enable3D })}
              className={[
                "rounded-[2px] border py-1 text-[11px] font-bold",
                settings.enable3D
                  ? "border-[#4D6B45] bg-[#2C3E2A]/60 text-[#B8D4AD]"
                  : "border-[#3E2F25] bg-[#120E0D] text-[#B5A48B]",
              ].join(" ")}
            >
              {settings.enable3D ? "3D Dice Enabled" : "Instant Mode (No 3D)"}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 sm:col-span-2">
            <span className="text-[11px] text-[#B5A48B]">
              Auto-spend Inspiration &amp; Guidance on roll
            </span>
            <button
              type="button"
              aria-pressed={Boolean(settings.autoConsumeBuffs)}
              onClick={() =>
                onUpdateSettings({ autoConsumeBuffs: !settings.autoConsumeBuffs })
              }
              className={[
                "rounded-[2px] border px-2.5 py-1 text-[11px] font-bold",
                settings.autoConsumeBuffs
                  ? "border-[#D9A441] bg-[#D9A441]/20 text-[#D9A441]"
                  : "border-[#3E2F25] bg-[#120E0D] text-[#B5A48B]",
              ].join(" ")}
            >
              {settings.autoConsumeBuffs ? "Auto-Spend ON" : "Manual"}
            </button>
          </div>
        </div>

        {/* JSON Export / Import */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[#3E2F25] pt-2.5">
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs font-semibold text-[#F5ECD7] hover:border-[#D9A441]"
          >
            <Download className="h-3.5 w-3.5 text-[#D9A441]" />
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
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs font-semibold text-[#F5ECD7] hover:border-[#D9A441]"
          >
            <Upload className="h-3.5 w-3.5 text-[#D9A441]" />
            <span>Import JSON</span>
          </button>
        </div>
        {importStatus && <p className="text-[11px] text-[#D9A441]">{importStatus}</p>}
      </div>

      {transport !== "owlbear" && (
        <div className="rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-3">
          <p className="font-display text-xs font-bold text-[#F5ECD7]">Add to Owlbear Rodeo</p>
          <p className="mt-0.5 text-[11px] text-[#B5A48B]">
            Paste this manifest URL under Profile → Extensions → Add Custom Extension.
          </p>
          <div className="mt-2 flex items-center gap-1.5">
            <code className="min-w-0 flex-1 truncate rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1.5 text-[11px] text-[#F5ECD7]">
              {manifestUrl}
            </code>
            <button
              type="button"
              onClick={handleCopyManifest}
              className="inline-flex shrink-0 items-center gap-1 rounded-[2px] bg-[#D9A441] px-2.5 py-1.5 text-xs font-bold text-[#120E0D]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
