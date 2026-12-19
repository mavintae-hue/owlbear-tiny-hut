"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Dices,
  Eye,
  EyeOff,
  FileText,
  Radio,
  ScrollText,
  Swords,
} from "lucide-react";
import DiceArenaView from "./DiceArenaView";
import LogAndStylePanel from "./LogAndStylePanel";
import PresetsPanel from "./PresetsPanel";
import QuickRollerPanel from "./QuickRollerPanel";
import SheetPanel from "./SheetPanel";
import { DAMAGE_TYPE_META, DEFAULT_SETTINGS, STARTER_PRESETS } from "@/lib/constants";
import {
  buildComboRoll,
  buildD20CheckRoll,
  buildDamageRoll,
  buildHitRoll,
  buildQuickPoolRoll,
  formatSigned,
  RollerIdentity,
} from "@/lib/diceEngine";
import { connectTinyHut, ObrIdentity, TinyHutConnection } from "@/lib/obrSync";
import {
  buildExportBundle,
  loadCharacter,
  loadPresets,
  loadSettings,
  saveCharacter,
  savePresets,
  saveSettings,
} from "@/lib/storage";
import {
  ActionPreset,
  DieSides,
  ExportBundle,
  HitMode,
  ParsedCharacter,
  RollPayload,
  UserSettings,
} from "@/lib/types";

type TabId = "presets" | "quick" | "sheet" | "log";

export default function TinyHutApp() {
  const [isReady, setIsReady] = useState(false);
  const [identity, setIdentity] = useState<ObrIdentity>({
    transport: "local",
    playerId: "local",
    playerName: "Adventurer",
    playerColor: "#E8A838",
    role: "GM",
    roomId: "LOCAL",
  });

  const [presets, setPresets] = useState<ActionPreset[]>(() => loadPresets());
  const [character, setCharacter] = useState<ParsedCharacter | null>(() => loadCharacter());
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());

  const [publicLogs, setPublicLogs] = useState<RollPayload[]>([]);
  const [secretLogs, setSecretLogs] = useState<RollPayload[]>([]);
  const [activeTab, setActiveTab] = useState<TabId>("presets");
  const [latestRoll, setLatestRoll] = useState<RollPayload | null>(null);
  const [standaloneOverlay, setStandaloneOverlay] = useState<RollPayload | null>(null);

  const connRef = useRef<TinyHutConnection | null>(null);
  const overlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsRef = useRef<UserSettings>(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const triggerStandaloneOverlay = useCallback((payload: RollPayload) => {
    if (!settingsRef.current.enable3D) return;
    setStandaloneOverlay(payload);
    if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
    overlayTimerRef.current = setTimeout(() => setStandaloneOverlay(null), 5400);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      const conn = await connectTinyHut({
        onPublicLogsChange: (logs) => {
          if (!cancelled) setPublicLogs(logs);
        },
        onIncomingRoll: (payload) => {
          if (cancelled) return;
          setLatestRoll(payload);
          setPublicLogs((prev) => {
            if (payload.isSecret) return prev;
            if (prev.some((r) => r.id === payload.id)) return prev;
            return [payload, ...prev].slice(0, 25);
          });
          if (connRef.current?.identity.transport === "local") {
            triggerStandaloneOverlay(payload);
          }
        },
        onIdentityChange: (partial) => {
          if (cancelled) return;
          setIdentity((prev) => ({ ...prev, ...partial }));
        },
      });

      if (cancelled) {
        conn.destroy();
        return;
      }

      connRef.current = conn;
      setIdentity(conn.identity);
      setPublicLogs(conn.initialLogs);
      setIsReady(true);
    };

    void init();

    return () => {
      cancelled = true;
      if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
      connRef.current?.destroy();
      connRef.current = null;
    };
  }, [triggerStandaloneOverlay]);

  const getRollerIdentity = (): RollerIdentity => ({
    playerId: identity.playerId,
    playerName: character?.name ? character.name : identity.playerName,
    playerColor: identity.playerColor,
    diceColor: settings.diceColor,
    diceTheme: settings.diceTheme,
    isSecret: settings.secretMode,
  });

  const executeRoll = async (payload: RollPayload | null) => {
    if (!payload) return;
    setLatestRoll(payload);

    if (payload.isSecret) {
      setSecretLogs((prev) => [payload, ...prev].slice(0, 15));
    } else {
      setPublicLogs((prev) => [payload, ...prev.filter((r) => r.id !== payload.id)].slice(0, 25));
    }

    if (connRef.current) {
      await connRef.current.dispatchRoll(payload);
    }
  };

  // --- Preset Handlers ---
  const handleSavePreset = (preset: ActionPreset) => {
    setPresets((prev) => {
      const exists = prev.some((p) => p.id === preset.id);
      const next = exists
        ? prev.map((p) => (p.id === preset.id ? preset : p))
        : [preset, ...prev];
      savePresets(next);
      return next;
    });
  };

  const handleDeletePreset = (id: string) => {
    setPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      savePresets(next);
      return next;
    });
  };

  const handleImportPdfPresets = (incoming: ActionPreset[]) => {
    setPresets((prev) => {
      const next = [...incoming, ...prev];
      savePresets(next);
      return next;
    });
  };

  const handleCharacterLoaded = (next: ParsedCharacter | null) => {
    setCharacter(next);
    saveCharacter(next);
  };

  const handleUpdateSettings = (patch: Partial<UserSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const handleExportJson = () => {
    const bundle = buildExportBundle(presets, character, settings);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tiny-hut-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (bundle: ExportBundle) => {
    const nextPresets = bundle.presets.length > 0 ? bundle.presets : STARTER_PRESETS;
    const nextSettings = { ...DEFAULT_SETTINGS, ...(bundle.settings ?? {}) };
    setPresets(nextPresets);
    savePresets(nextPresets);
    setCharacter(bundle.character ?? null);
    saveCharacter(bundle.character ?? null);
    setSettings(nextSettings);
    saveSettings(nextSettings);
  };

  const handleClearLogs = async () => {
    setSecretLogs([]);
    setPublicLogs([]);
    setLatestRoll(null);
    await connRef.current?.clearPublicLogs();
  };

  const combinedLogs = [...secretLogs, ...publicLogs]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 25);

  return (
    <div className="min-h-screen bg-[#0F1117] text-[#F2EFE9]">
      {/* Standalone 3D Arena Overlay (in Owlbear Rodeo, /background opens /arena full-screen over the map!) */}
      {identity.transport === "local" && standaloneOverlay && (
        <DiceArenaView payload={standaloneOverlay} />
      )}

      {/* Sticky Header */}
      <header className="sticky top-0 z-20 border-b border-[#283042] bg-[#0F1117]/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
          <div className="flex items-center gap-2">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="h-7 w-7 shrink-0"
            >
              <polygon
                points="32,4 58,19 58,45 32,60 6,45 6,19"
                stroke="#E8A838"
                strokeWidth="3.8"
                strokeLinejoin="round"
              />
              <polygon
                points="32,14 48,42 16,42"
                stroke="#E0533C"
                strokeWidth="3"
                strokeLinejoin="round"
              />
            </svg>
            <div className="leading-tight">
              <h1 className="font-display text-sm font-bold tracking-wide text-[#F2EFE9]">
                Evil DM&apos;s Tiny Hut
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] text-[#939CAE]">
                <Radio
                  className={[
                    "h-3 w-3",
                    identity.transport === "owlbear" ? "text-[#4ADE80]" : "text-[#E8A838]",
                  ].join(" ")}
                />
                <span>
                  {identity.transport === "owlbear" ? "OBR Live" : "Local Preview"}
                </span>
              </div>
            </div>
          </div>

          {/* GM Secret Roll Toggle */}
          <button
            type="button"
            onClick={() => handleUpdateSettings({ secretMode: !settings.secretMode })}
            title="Toggle GM Secret Roll (rolls privately on your screen only)"
            className={[
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors",
              settings.secretMode
                ? "border-[#8B6CE8] bg-[#8B6CE8]/25 text-[#DDD6FE]"
                : "border-[#283042] bg-[#171B24] text-[#939CAE] hover:text-[#F2EFE9]",
            ].join(" ")}
          >
            {settings.secretMode ? (
              <>
                <EyeOff className="h-3.5 w-3.5 text-[#C4B5FD]" />
                <span>Secret Roll</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" />
                <span>Public</span>
              </>
            )}
          </button>
        </div>

        {/* Compact 4-Tab Bar */}
        <nav
          aria-label="Sections"
          className="mx-auto grid max-w-5xl grid-cols-4 border-t border-[#283042] lg:hidden"
        >
          {(
            [
              ["presets", "Presets", Swords],
              ["quick", "Quick", Dices],
              ["sheet", "Sheet", FileText],
              ["log", "Log & Style", ScrollText],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={[
                "flex items-center justify-center gap-1 py-2 text-[11px] font-bold transition-colors",
                activeTab === id
                  ? "border-b-2 border-[#E8A838] text-[#F2EFE9]"
                  : "text-[#939CAE] hover:text-[#F2EFE9]",
              ].join(" ")}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </header>

      {/* Compact Latest Roll Ticker (instant feedback right under header) */}
      {latestRoll && (
        <div className="mx-auto mt-2.5 max-w-5xl px-3 sm:px-5">
          <div
            role="status"
            className={[
              "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs",
              latestRoll.isSecret
                ? "border-[#8B6CE8]/70 bg-[#8B6CE8]/15"
                : latestRoll.isNat20
                ? "border-[#E8A838] bg-[#E8A838]/15"
                : latestRoll.isNat1
                ? "border-[#E0533C] bg-[#E0533C]/15"
                : "border-[#283042] bg-[#171B24]",
            ].join(" ")}
          >
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 truncate font-semibold text-[#F2EFE9]">
                <span className="truncate">
                  {latestRoll.playerName} · {latestRoll.actionName}
                  {latestRoll.splashMessage ? ` — ${latestRoll.splashMessage}` : ""}
                </span>
                {latestRoll.isSecret && (
                  <span className="shrink-0 rounded bg-[#8B6CE8]/30 px-1.5 py-0.5 text-[10px] font-bold text-[#DDD6FE]">
                    Secret
                  </span>
                )}
              </p>
              {latestRoll.damageGroups && latestRoll.damageGroups.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1 text-[10px] tabular-nums">
                  {latestRoll.damageGroups.map((g, i) => {
                    const meta = g.damageType ? DAMAGE_TYPE_META[g.damageType] : null;
                    return (
                      <span
                        key={i}
                        className="rounded px-1.5 py-0.5 font-semibold"
                        style={{
                          backgroundColor: meta?.bg ?? "rgba(255,255,255,0.08)",
                          color: meta?.color ?? "#F2EFE9",
                        }}
                      >
                        {g.label} {g.subtotal} [{g.rolls.join(",")}
                        {g.crunchyBonus > 0 ? `+${g.crunchyBonus}` : ""}]
                      </span>
                    );
                  })}
                  {typeof latestRoll.damageFlatModifier === "number" &&
                    latestRoll.damageFlatModifier !== 0 && (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-semibold text-[#F2EFE9]">
                        Mod {formatSigned(latestRoll.damageFlatModifier)}
                      </span>
                    )}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2 tabular-nums">
              {latestRoll.hitResult && latestRoll.damageTotal !== undefined ? (
                <>
                  <span className="rounded bg-[#E8A838]/20 px-2 py-0.5 font-bold text-[#E8A838]">
                    Hit {latestRoll.hitResult.total}
                  </span>
                  <span className="text-lg font-black text-[#F2EFE9]">
                    {latestRoll.damageTotal}
                  </span>
                </>
              ) : (
                <span className="text-lg font-black text-[#E8A838]">
                  {latestRoll.grandTotal}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-3 py-4 sm:px-5">
        {!isReady ? (
          <div className="flex min-h-[280px] items-center justify-center text-sm text-[#939CAE]">
            Warming up the Tiny Hut forge…
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left column (Presets + Quick + Sheet on desktop, tabbed on OBR 440px) */}
            <div className="flex flex-col gap-5 lg:col-span-7">
              <div className={activeTab === "presets" ? "block" : "hidden lg:block"}>
                <PresetsPanel
                  presets={presets}
                  critRule={settings.critRule}
                  onRollHit={(preset, mode) =>
                    void executeRoll(buildHitRoll(preset, mode, getRollerIdentity()))
                  }
                  onRollDamage={(preset, isCrit) =>
                    void executeRoll(
                      buildDamageRoll(preset, isCrit, settings.critRule, getRollerIdentity())
                    )
                  }
                  onRollCombo={(preset, mode) =>
                    void executeRoll(
                      buildComboRoll(preset, mode, settings.critRule, getRollerIdentity())
                    )
                  }
                  onSavePreset={handleSavePreset}
                  onDeletePreset={handleDeletePreset}
                />
              </div>

              <div className={activeTab === "quick" ? "block" : "hidden lg:block"}>
                <QuickRollerPanel
                  onRollQuick={(counts: Partial<Record<DieSides, number>>, mod: number, mode: HitMode) =>
                    void executeRoll(
                      buildQuickPoolRoll(counts, mod, mode, getRollerIdentity())
                    )
                  }
                  onSavePoolAsPreset={(preset) => {
                    handleSavePreset(preset);
                    setActiveTab("presets");
                  }}
                />
              </div>

              <div className={activeTab === "sheet" ? "block" : "hidden lg:block"}>
                <SheetPanel
                  character={character}
                  onCharacterLoaded={handleCharacterLoaded}
                  onImportPresets={handleImportPdfPresets}
                  onRollCheck={(label, mod, mode, kind) =>
                    void executeRoll(
                      buildD20CheckRoll(label, mod, mode, kind, getRollerIdentity())
                    )
                  }
                />
              </div>
            </div>

            {/* Right column (Log & Style) */}
            <div
              className={
                activeTab === "log" ? "block lg:col-span-5" : "hidden lg:col-span-5 lg:block"
              }
            >
              <LogAndStylePanel
                logs={combinedLogs}
                settings={settings}
                transport={identity.transport}
                canClearLogs={identity.role === "GM" || identity.transport === "local"}
                onUpdateSettings={handleUpdateSettings}
                onClearLogs={() => void handleClearLogs()}
                onExportJson={handleExportJson}
                onImportJson={handleImportJson}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
