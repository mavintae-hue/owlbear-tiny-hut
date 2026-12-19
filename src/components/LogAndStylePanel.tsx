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
      <div className="rounded-xl border border-[#283042] bg-[#171B24] p-3">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 font-display text-sm font-bold text-[#F2EFE9]">
            <ScrollText className="h-4 w-4 text-[#E8A838]" />
            <span>Room Roll Log</span>
          </h2>
          {canClearLogs && logs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex items-center gap-1 text-[11px] text-[#939CAE] hover:text-[#E0533C]"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {logs.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#939CAE]">
            No rolls yet. Throw a preset or mixed dice pool to see live results here.
          </p>
        ) : (
          <ul className="flex max-h-[260px] flex-col gap-2 overflow-y-auto pr-1">
            {logs.slice(0, 20).map((log) => (
              <li
                key={log.id}
                className={[
                  "rounded-lg border p-2.5",
                  log.isSecret
                    ? "border-[#8B6CE8]/60 bg-[#8B6CE8]/10"
                    : log.isNat20
                    ? "border-[#E8A838]/70 bg-[#E8A838]/10"
                    : log.isNat1
                    ? "border-[#E0533C]/70 bg-[#E0533C]/10"
                    : "border-[#283042] bg-[#0F1117]",
                ].join(" ")}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: log.playerColor }}
                      />
                      <span className="truncate text-xs font-bold text-[#F2EFE9]">
                        {log.playerName}
                      </span>
                      <span className="text-[10px] tabular-nums text-[#939CAE]">
                        {formatClock(log.timestamp)}
                      </span>
                      {log.isSecret && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-[#8B6CE8]/25 px-1.5 py-0.5 text-[9px] font-bold text-[#C4B5FD]">
                          <EyeOff className="h-2.5 w-2.5" /> Secret
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[#939CAE]">
                      {log.actionName}
                    </p>
                  </div>

                  {/* Result totals */}
                  <div className="shrink-0 text-right tabular-nums">
                    {log.hitResult && log.damageTotal !== undefined ? (
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-[#E8A838]/15 px-1.5 py-0.5 text-xs font-bold text-[#E8A838]">
                          Hit {log.hitResult.total}
                        </span>
                        <span className="text-base font-black text-[#F2EFE9]">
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
                            ? "text-[#F87171]"
                            : "text-[#F2EFE9]",
                        ].join(" ")}
                      >
                        {log.grandTotal}
                      </span>
                    )}
                  </div>
                </div>

                {/* Hit die breakdown */}
                {log.hitResult && (
                  <p className="mt-1 text-[11px] tabular-nums text-[#939CAE]">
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
                    = <strong className="text-[#E8A838]">{log.hitResult.total}</strong>
                    {log.splashMessage ? ` — ${log.splashMessage}` : ""}
                  </p>
                )}

                {/* Per-group damage type pills */}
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
                            color: meta?.color ?? "#F2EFE9",
                          }}
                        >
                          {g.label}: {g.subtotal} [{g.rolls.join(",")}
                          {g.crunchyBonus > 0 ? `+${g.crunchyBonus}` : ""}]
                        </span>
                      );
                    })}
                    {typeof log.damageFlatModifier === "number" &&
                      log.damageFlatModifier !== 0 && (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 font-semibold text-[#F2EFE9]">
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
      <div className="flex flex-col gap-3 rounded-xl border border-[#283042] bg-[#171B24] p-3">
        <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#F2EFE9]">
          <Palette className="h-3.5 w-3.5 text-[#E8A838]" />
          <span>3D Dice Style &amp; Rules</span>
        </h3>

        {/* 10 Colors */}
        <div>
          <span className="mb-1.5 block text-[11px] text-[#939CAE]">Dice color</span>
          <div className="flex flex-wrap gap-1.5">
            {DICE_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                title={c.name}
                onClick={() => onUpdateSettings({ diceColor: c.hex })}
                className={[
                  "h-6 w-6 rounded-full border-2 transition-transform hover:scale-110",
                  settings.diceColor === c.hex
                    ? "border-[#E8A838] ring-2 ring-[#E8A838]/40"
                    : "border-white/20",
                ].join(" ")}
                style={{ backgroundColor: c.hex }}
                aria-label={c.name}
              />
            ))}
          </div>
        </div>

        {/* 14 Textures */}
        <div>
          <span className="mb-1.5 block text-[11px] text-[#939CAE]">3D texture</span>
          <div className="flex flex-wrap gap-1.5">
            {DICE_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onUpdateSettings({ diceTheme: t.id })}
                className={[
                  "rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors",
                  settings.diceTheme === t.id
                    ? "border-[#E8A838] bg-[#E8A838]/18 text-[#E8A838]"
                    : "border-[#283042] bg-[#0F1117] text-[#939CAE] hover:text-[#F2EFE9]",
                ].join(" ")}
              >
                {t.name}
              </button>
            ))}
          </div>
        </div>

        {/* Crit Rule + 3D Toggle */}
        <div className="grid grid-cols-1 gap-2 border-t border-[#283042] pt-2.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-[#939CAE]">Critical hit rule</span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => onUpdateSettings({ critRule: "double" })}
                className={[
                  "rounded-md border py-1 text-[11px] font-bold",
                  settings.critRule === "double"
                    ? "border-[#E8A838] bg-[#E8A838]/18 text-[#E8A838]"
                    : "border-[#283042] bg-[#0F1117] text-[#939CAE]",
                ].join(" ")}
              >
                5e Double
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ critRule: "crunchy" })}
                className={[
                  "rounded-md border py-1 text-[11px] font-bold",
                  settings.critRule === "crunchy"
                    ? "border-[#E8A838] bg-[#E8A838]/18 text-[#E8A838]"
                    : "border-[#283042] bg-[#0F1117] text-[#939CAE]",
                ].join(" ")}
              >
                Crunchy
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-[#939CAE]">3D map dice overlay</span>
            <button
              type="button"
              onClick={() => onUpdateSettings({ enable3D: !settings.enable3D })}
              className={[
                "rounded-md border py-1 text-[11px] font-bold",
                settings.enable3D
                  ? "border-[#4ADE80]/60 bg-[#4ADE80]/15 text-[#86EFAC]"
                  : "border-[#283042] bg-[#0F1117] text-[#939CAE]",
              ].join(" ")}
            >
              {settings.enable3D ? "3D Dice Enabled" : "Instant Mode (No 3D)"}
            </button>
          </div>
        </div>

        {/* JSON Export / Import Backup */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[#283042] pt-2.5">
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#283042] bg-[#0F1117] px-2.5 py-1.5 text-xs font-semibold text-[#F2EFE9] hover:border-[#E8A838]"
          >
            <Download className="h-3.5 w-3.5 text-[#E8A838]" />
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
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#283042] bg-[#0F1117] px-2.5 py-1.5 text-xs font-semibold text-[#F2EFE9] hover:border-[#E8A838]"
          >
            <Upload className="h-3.5 w-3.5 text-[#E8A838]" />
            <span>Import JSON</span>
          </button>
        </div>
        {importStatus && <p className="text-[11px] text-[#E8A838]">{importStatus}</p>}
      </div>

      {/* Owlbear Manifest URL Helper */}
      {transport !== "owlbear" && (
        <div className="rounded-xl border border-[#283042] bg-[#171B24] p-3">
          <p className="text-xs font-bold text-[#F2EFE9]">Add to Owlbear Rodeo</p>
          <p className="mt-0.5 text-[11px] text-[#939CAE]">
            Paste this manifest URL under Profile → Extensions → Add Custom Extension.
          </p>
          <div className="mt-2 flex items-center gap-1.5">
            <code className="min-w-0 flex-1 truncate rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1.5 text-[11px] text-[#F2EFE9]">
              {manifestUrl}
            </code>
            <button
              type="button"
              onClick={handleCopyManifest}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#E8A838] px-2.5 py-1.5 text-xs font-bold text-[#0F1117]"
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
