"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
  Dices,
  Eye,
  EyeOff,
  FileText,
  Flame,
  Radio,
  RotateCcw,
  ScrollText,
  Sparkles,
  Swords,
  Users,
} from "lucide-react";
import DiceArenaView from "./DiceArenaView";
import LogAndStylePanel from "./LogAndStylePanel";
import PartyPanel from "./PartyPanel";
import PresetsPanel from "./PresetsPanel";
import QuickRollerPanel from "./QuickRollerPanel";
import SheetPanel from "./SheetPanel";
import { DAMAGE_TYPE_META, DEFAULT_SETTINGS, STARTER_PRESETS } from "@/lib/constants";
import {
  buildComboRoll,
  buildD20CheckRoll,
  buildDamageRoll,
  buildDeathSaveRoll,
  buildHitRoll,
  buildQuickPoolRoll,
  formatSigned,
  RollerIdentity,
} from "@/lib/diceEngine";
import {
  claimRollDisplayLock,
  connectTinyHut,
  ObrIdentity,
  openArenaModalInObr,
  TinyHutConnection,
} from "@/lib/obrSync";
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
  applyDamageWithTempHp,
  applyHealing,
  extractVitalsFromItems,
  linkSelectedObrToken,
  readLocalPartyVitals,
  saveLocalPartyVitals,
  unlinkObrTokenVitals,
  upsertObrTokenVitals,
} from "@/lib/tokenSync";
import {
  ActionPreset,
  CombatBuffs,
  DeathSaves,
  DieSides,
  ExportBundle,
  HitMode,
  ParsedCharacter,
  RollPayload,
  TokenVitals,
  UserSettings,
} from "@/lib/types";

type TabId = "presets" | "quick" | "sheet" | "party" | "log";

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
  const [partyVitals, setPartyVitals] = useState<TokenVitals[]>(() => readLocalPartyVitals());
  const [activeTab, setActiveTab] = useState<TabId>("presets");

  // Suspense rolling state: holds roll hidden until 3D dice stop!
  const [rollingNow, setRollingNow] = useState<RollPayload | null>(null);
  const [latestRoll, setLatestRoll] = useState<RollPayload | null>(null);
  const [standaloneOverlay, setStandaloneOverlay] = useState<RollPayload | null>(null);

  const connRef = useRef<TinyHutConnection | null>(null);
  const overlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsRef = useRef<UserSettings>(settings);
  const characterRef = useRef<ParsedCharacter | null>(character);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    characterRef.current = character;
  }, [character]);

  const revealSettledRoll = useCallback((payload: RollPayload) => {
    if (fallbackRevealTimerRef.current) {
      clearTimeout(fallbackRevealTimerRef.current);
      fallbackRevealTimerRef.current = null;
    }
    setRollingNow((cur) => (cur?.id === payload.id ? null : cur));
    setLatestRoll(payload);

    if (payload.isSecret) {
      setSecretLogs((prev) =>
        prev.some((r) => r.id === payload.id) ? prev : [payload, ...prev].slice(0, 15)
      );
    } else {
      setPublicLogs((prev) =>
        prev.some((r) => r.id === payload.id) ? prev : [payload, ...prev].slice(0, 25)
      );
    }

    // Apply Death Save result automatically to own Death Saves tracker
    if (payload.kind === "death_save" && payload.deathSaveOutcome) {
      setSettings((prev) => {
        const ds = { ...prev.deathSaves };
        if (payload.deathSaveOutcome === "revive") {
          ds.successes = 0;
          ds.failures = 0;
        } else if (payload.deathSaveOutcome === "success") {
          ds.successes = Math.min(3, ds.successes + 1);
        } else if (payload.deathSaveOutcome === "fail") {
          ds.failures = Math.min(3, ds.failures + 1);
        } else if (payload.deathSaveOutcome === "crit_fail") {
          ds.failures = Math.min(3, ds.failures + 2);
        }
        const next = { ...prev, deathSaves: ds };
        saveSettings(next);
        return next;
      });
    }
  }, []);

  const triggerStandaloneOverlay = useCallback((payload: RollPayload) => {
    if (!settingsRef.current.enable3D) {
      // Short 650ms suspense beat in Instant mode
      setRollingNow(payload);
      setTimeout(() => revealSettledRoll(payload), 650);
      return;
    }
    setRollingNow(payload);
    setStandaloneOverlay(payload);
    if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
    overlayTimerRef.current = setTimeout(() => setStandaloneOverlay(null), 7800);
  }, [revealSettledRoll]);

  const handleStandaloneLanded = useCallback(
    (payload: RollPayload) => {
      revealSettledRoll(payload);
      if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = setTimeout(() => setStandaloneOverlay(null), 3400);
    },
    [revealSettledRoll]
  );

  // Main Owlbear / Standalone Sync Effect
  useEffect(() => {
    let cancelled = false;
    let unsubSceneItems: (() => void) | null = null;

    const init = async () => {
      const conn = await connectTinyHut({
        onPublicLogsChange: (logs) => {
          if (!cancelled) setPublicLogs(logs);
        },
        onIncomingRoll: (payload) => {
          if (cancelled) return;
          setRollingNow(payload);

          if (connRef.current?.identity.transport === "local") {
            triggerStandaloneOverlay(payload);
          } else {
            // Inside Owlbear Rodeo: /background normally opens /arena,
            // but after 120ms fail-safe if /background didn't claim it, open /arena directly!
            if (settingsRef.current.enable3D) {
              setTimeout(() => {
                if (!cancelled && claimRollDisplayLock(payload.id)) {
                  void openArenaModalInObr(payload);
                }
              }, 120);
            }
            if (fallbackRevealTimerRef.current) clearTimeout(fallbackRevealTimerRef.current);
            fallbackRevealTimerRef.current = setTimeout(() => {
              if (!cancelled) revealSettledRoll(payload);
            }, settingsRef.current.enable3D ? 5200 : 750);
          }
        },
        onRollLanded: (payload) => {
          if (!cancelled) revealSettledRoll(payload);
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

      // Subscribe to Owlbear Scene Items for Two-Way Party Vitals Sync!
      if (conn.identity.transport === "owlbear") {
        const syncVitals = (items: Parameters<typeof extractVitalsFromItems>[0]) => {
          const list = extractVitalsFromItems(items);
          setPartyVitals(list);

          // Mirror linked token HP/TempHP/AC straight back onto the user's Sheet!
          const linkedId = settingsRef.current.linkedTokenId;
          if (linkedId && characterRef.current) {
            const mine = list.find((v) => v.tokenId === linkedId);
            if (mine) {
              const updatedChar: ParsedCharacter = {
                ...characterRef.current,
                hpCurrent: mine.hp,
                hpMax: mine.maxHp,
                tempHp: mine.tempHp,
                ac: mine.ac,
              };
              setCharacter(updatedChar);
              saveCharacter(updatedChar);
            }
          }
        };

        try {
          const initialItems = await OBR.scene.items.getItems();
          if (!cancelled) syncVitals(initialItems);
          unsubSceneItems = OBR.scene.items.onChange((items) => {
            if (!cancelled) syncVitals(items);
          });
        } catch {
          // Scene may not be ready yet
        }
      }

      setIsReady(true);
    };

    void init();

    return () => {
      cancelled = true;
      if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
      if (fallbackRevealTimerRef.current) clearTimeout(fallbackRevealTimerRef.current);
      unsubSceneItems?.();
      connRef.current?.destroy();
      connRef.current = null;
    };
  }, [triggerStandaloneOverlay, revealSettledRoll]);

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
    setRollingNow(payload);

    // Inside Owlbear Rodeo, wait for /arena onRollLanded (with fallback reveal timer)
    if (identity.transport === "owlbear") {
      if (settings.enable3D) {
        setTimeout(() => {
          if (claimRollDisplayLock(payload.id)) {
            void openArenaModalInObr(payload);
          }
        }, 120);
      }
      if (fallbackRevealTimerRef.current) clearTimeout(fallbackRevealTimerRef.current);
      fallbackRevealTimerRef.current = setTimeout(() => {
        revealSettledRoll(payload);
      }, settings.enable3D ? 5200 : 750);
    }

    if (connRef.current) {
      await connRef.current.dispatchRoll(payload);
    } else {
      triggerStandaloneOverlay(payload);
    }
  };

  // Follow-up Reroll / Roll Damage / Roll Crit on the latest settled roll
  const handleRerollLatest = () => {
    if (!latestRoll) return;
    const preset = latestRoll.sourcePresetId
      ? presets.find((p) => p.id === latestRoll.sourcePresetId)
      : undefined;

    if (preset) {
      if (latestRoll.kind === "hit_normal" || latestRoll.kind === "hit_adv" || latestRoll.kind === "hit_disadv") {
        void executeRoll(
          buildHitRoll(preset, latestRoll.hitResult?.mode ?? settings.globalHitMode, getRollerIdentity(), settings.buffs)
        );
        return;
      }
      if (latestRoll.kind === "damage_normal" || latestRoll.kind === "damage_crit") {
        void executeRoll(
          buildDamageRoll(preset, latestRoll.kind === "damage_crit", settings.critRule, getRollerIdentity(), settings.buffs, latestRoll.castLevel)
        );
        return;
      }
      if (latestRoll.kind.startsWith("combo")) {
        void executeRoll(
          buildComboRoll(preset, latestRoll.hitResult?.mode ?? settings.globalHitMode, settings.critRule, getRollerIdentity(), settings.buffs, latestRoll.castLevel)
        );
        return;
      }
    }

    if (latestRoll.kind === "death_save") {
      void executeRoll(buildDeathSaveRoll(getRollerIdentity()));
      return;
    }

    if ((latestRoll.kind === "check" || latestRoll.kind === "save") && latestRoll.hitResult) {
      void executeRoll(
        buildD20CheckRoll(
          latestRoll.actionName.replace(/\s*\((Adv|Dis)\)$/i, ""),
          latestRoll.hitResult.modifier,
          latestRoll.hitResult.mode,
          latestRoll.kind,
          getRollerIdentity(),
          settings.buffs
        )
      );
    }
  };

  // --- Preset & Settings Handlers ---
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

  const handleToggleBuff = (key: keyof CombatBuffs) => {
    handleUpdateSettings({
      buffs: { ...settings.buffs, [key]: !settings.buffs[key] },
    });
  };

  // --- Sheet HP & Two-Way Token Vitals Handlers ---
  const pushMyVitalsToLinkedToken = (nextChar: ParsedCharacter) => {
    if (!settings.linkedTokenId) return;
    const existing = partyVitals.find((v) => v.tokenId === settings.linkedTokenId);
    if (!existing) return;
    void upsertObrTokenVitals({
      ...existing,
      name: nextChar.name || existing.name,
      hp: nextChar.hpCurrent,
      maxHp: nextChar.hpMax,
      tempHp: nextChar.tempHp ?? 0,
      ac: nextChar.ac,
      updatedAt: Date.now(),
    });
  };

  const handleAdjustMyHp = (amount: number, isDamage: boolean) => {
    if (!character) return;
    const pseudo: TokenVitals = {
      tokenId: settings.linkedTokenId ?? "self",
      name: character.name,
      hp: character.hpCurrent,
      maxHp: character.hpMax,
      tempHp: character.tempHp ?? 0,
      ac: character.ac,
      updatedAt: Date.now(),
    };
    const updatedVitals = isDamage
      ? applyDamageWithTempHp(pseudo, amount).next
      : applyHealing(pseudo, amount);
    const nextChar: ParsedCharacter = {
      ...character,
      hpCurrent: updatedVitals.hp,
      tempHp: updatedVitals.tempHp,
    };
    setCharacter(nextChar);
    saveCharacter(nextChar);
    pushMyVitalsToLinkedToken(nextChar);
  };

  const handleSetMyTempHp = (tempHp: number) => {
    if (!character) return;
    const nextChar = { ...character, tempHp };
    setCharacter(nextChar);
    saveCharacter(nextChar);
    pushMyVitalsToLinkedToken(nextChar);
  };

  const handleToggleSpellSlot = (level: number, slotIndex: number) => {
    const slot = settings.spellSlots[level] ?? { max: 0, used: 0 };
    const nextUsed = slotIndex < slot.used ? slotIndex : slotIndex + 1;
    handleUpdateSettings({
      spellSlots: {
        ...settings.spellSlots,
        [level]: { ...slot, used: Math.min(slot.max, Math.max(0, nextUsed)) },
      },
    });
  };

  const handleAdjustSpellSlotMax = (level: number, max: number) => {
    const slot = settings.spellSlots[level] ?? { max: 0, used: 0 };
    handleUpdateSettings({
      spellSlots: {
        ...settings.spellSlots,
        [level]: { max, used: Math.min(slot.used, max) },
      },
    });
  };

  const handleShortRest = () => {
    handleUpdateSettings({ deathSaves: { successes: 0, failures: 0 } });
  };

  const handleLongRest = () => {
    const resetSlots = { ...settings.spellSlots };
    for (const lvl of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      if (resetSlots[lvl]) resetSlots[lvl] = { ...resetSlots[lvl], used: 0 };
    }
    handleUpdateSettings({
      deathSaves: { successes: 0, failures: 0 },
      spellSlots: resetSlots,
    });
    if (character) {
      const healed: ParsedCharacter = {
        ...character,
        hpCurrent: character.hpMax,
        tempHp: 0,
      };
      setCharacter(healed);
      saveCharacter(healed);
      pushMyVitalsToLinkedToken(healed);
    }
  };

  const handleLinkSelectedToken = async (asEnemy: boolean): Promise<string | null> => {
    const linked = await linkSelectedObrToken({
      name: !asEnemy && character?.name ? character.name : undefined,
      hp: !asEnemy && character ? character.hpCurrent : undefined,
      maxHp: !asEnemy && character ? character.hpMax : undefined,
      tempHp: !asEnemy && character ? character.tempHp ?? 0 : undefined,
      ac: !asEnemy && character ? character.ac : undefined,
      isEnemy: asEnemy,
      linkedPlayerId: !asEnemy ? identity.playerId : undefined,
    });
    if (!linked) {
      return "Select a Character token on the Owlbear map first, then click Link again.";
    }
    if (!asEnemy) {
      handleUpdateSettings({ linkedTokenId: linked.tokenId });
    }
    return `Linked "${linked.name}" — HP bar & AC synced on map!`;
  };

  const handleAddLocalMember = (
    name: string,
    maxHp: number,
    ac: number,
    isEnemy: boolean
  ) => {
    const fresh: TokenVitals = {
      tokenId: `local-tok-${Date.now()}`,
      name,
      hp: maxHp,
      maxHp,
      tempHp: 0,
      ac,
      isEnemy,
      updatedAt: Date.now(),
    };
    const next = [...partyVitals, fresh];
    setPartyVitals(next);
    saveLocalPartyVitals(next);
  };

  const handleUpdateTokenVitals = (next: TokenVitals) => {
    setPartyVitals((prev) => prev.map((v) => (v.tokenId === next.tokenId ? next : v)));
    void upsertObrTokenVitals(next);
    if (next.tokenId === settings.linkedTokenId && character) {
      const synced: ParsedCharacter = {
        ...character,
        hpCurrent: next.hp,
        hpMax: next.maxHp,
        tempHp: next.tempHp,
        ac: next.ac,
      };
      setCharacter(synced);
      saveCharacter(synced);
    }
  };

  const handleUnlinkToken = (tokenId: string) => {
    setPartyVitals((prev) => prev.filter((v) => v.tokenId !== tokenId));
    if (settings.linkedTokenId === tokenId) {
      handleUpdateSettings({ linkedTokenId: null });
    }
    void unlinkObrTokenVitals(tokenId);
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

  const latestSourcePreset = latestRoll?.sourcePresetId
    ? presets.find((p) => p.id === latestRoll.sourcePresetId)
    : undefined;
  const showFollowUpDamage =
    Boolean(latestSourcePreset) &&
    latestRoll !== null &&
    (latestRoll.kind === "hit_normal" ||
      latestRoll.kind === "hit_adv" ||
      latestRoll.kind === "hit_disadv");

  const activeBuffCount = Object.values(settings.buffs).filter(Boolean).length;

  return (
    <div className="min-h-screen bg-[#0F1117] pb-16 text-[#F2EFE9]">
      {/* Standalone 3D Arena Overlay */}
      {identity.transport === "local" && standaloneOverlay && (
        <DiceArenaView
          payload={standaloneOverlay}
          onRollLanded={handleStandaloneLanded}
        />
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
                  {identity.transport === "owlbear"
                    ? `OBR Live · ${identity.role}`
                    : "Local Preview"}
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

        {/* 5-Tab Bar */}
        <nav
          aria-label="Sections"
          className="mx-auto grid max-w-5xl grid-cols-5 border-t border-[#283042] lg:hidden"
        >
          {(
            [
              ["presets", "Presets", Swords],
              ["quick", "Quick", Dices],
              ["sheet", "Sheet", FileText],
              ["party", "Party", Users],
              ["log", "Log", ScrollText],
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

      {/* Rolling Suspense Banner (while dice are tumbling — no spoiler!) */}
      {rollingNow && (
        <div className="mx-auto mt-2.5 max-w-5xl px-3 sm:px-5">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E8A838]/70 bg-[#E8A838]/14 px-3 py-2 text-xs">
            <div className="flex items-center gap-2">
              <Dices className="h-4 w-4 animate-spin text-[#E8A838]" />
              <span className="font-bold text-[#F2EFE9]">
                {rollingNow.playerName} is rolling {rollingNow.actionName}…
              </span>
            </div>
            <span className="text-[11px] text-[#E8A838]">Waiting for dice</span>
          </div>
        </div>
      )}

      {/* Latest Settled Roll Banner + D&D Beyond Follow-up Buttons (Roll Damage / Crit / Reroll) */}
      {!rollingNow && latestRoll && (
        <div className="mx-auto mt-2.5 max-w-5xl px-3 sm:px-5">
          <div
            role="status"
            className={[
              "flex flex-col gap-2 rounded-xl border px-3 py-2.5 text-xs",
              latestRoll.isSecret
                ? "border-[#8B6CE8]/70 bg-[#8B6CE8]/15"
                : latestRoll.isNat20
                ? "border-[#E8A838] bg-[#E8A838]/15"
                : latestRoll.isNat1
                ? "border-[#E0533C] bg-[#E0533C]/15"
                : "border-[#283042] bg-[#171B24]",
            ].join(" ")}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-semibold text-[#F2EFE9]">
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

                {latestRoll.hitResult && (
                  <p className="mt-0.5 text-[11px] tabular-nums text-[#939CAE]">
                    d20 [{latestRoll.hitResult.rawRolls.join(", ")}]
                    {latestRoll.hitResult.bonusDice?.map((b, i) => (
                      <span key={i} className="text-[#FACC15]">
                        {" "}
                        + {b.label}({b.roll})
                      </span>
                    ))}
                    {latestRoll.hitResult.modifier !== 0
                      ? ` ${formatSigned(latestRoll.hitResult.modifier)}`
                      : ""}
                  </p>
                )}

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

            {/* Follow-up Action Buttons (D&D Beyond style) */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-1.5">
              {showFollowUpDamage && latestSourcePreset && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void executeRoll(
                        buildDamageRoll(
                          latestSourcePreset,
                          false,
                          settings.critRule,
                          getRollerIdentity(),
                          settings.buffs
                        )
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[#E8A838] px-2.5 py-1 text-[11px] font-bold text-[#0F1117] hover:bg-[#F3B94F]"
                  >
                    <Flame className="h-3 w-3" />
                    <span>Roll Damage</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void executeRoll(
                        buildDamageRoll(
                          latestSourcePreset,
                          true,
                          settings.critRule,
                          getRollerIdentity(),
                          settings.buffs
                        )
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-[#E0533C]/60 bg-[#E0533C]/20 px-2.5 py-1 text-[11px] font-bold text-[#FCA5A5] hover:bg-[#E0533C]/35"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Roll Crit!</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handleRerollLatest}
                title="Reroll (Lucky / Halfling Luck / Silvery Barbs)"
                className="ml-auto inline-flex items-center gap-1 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-[11px] font-semibold text-[#939CAE] hover:border-[#E8A838] hover:text-[#F2EFE9]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reroll</span>
              </button>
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
            <div className="flex flex-col gap-5 lg:col-span-7">
              <div className={activeTab === "presets" ? "block" : "hidden lg:block"}>
                <PresetsPanel
                  presets={presets}
                  critRule={settings.critRule}
                  globalHitMode={settings.globalHitMode}
                  buffs={settings.buffs}
                  onToggleBuff={handleToggleBuff}
                  onRollHit={(preset, mode) =>
                    void executeRoll(
                      buildHitRoll(preset, mode, getRollerIdentity(), settings.buffs)
                    )
                  }
                  onRollDamage={(preset, isCrit, castLevel) =>
                    void executeRoll(
                      buildDamageRoll(
                        preset,
                        isCrit,
                        settings.critRule,
                        getRollerIdentity(),
                        settings.buffs,
                        castLevel
                      )
                    )
                  }
                  onRollCombo={(preset, mode, castLevel) =>
                    void executeRoll(
                      buildComboRoll(
                        preset,
                        mode,
                        settings.critRule,
                        getRollerIdentity(),
                        settings.buffs,
                        castLevel
                      )
                    )
                  }
                  onSavePreset={handleSavePreset}
                  onDeletePreset={handleDeletePreset}
                />
              </div>

              <div className={activeTab === "quick" ? "block" : "hidden lg:block"}>
                <QuickRollerPanel
                  onRollQuick={(
                    counts: Partial<Record<DieSides, number>>,
                    mod: number,
                    mode: HitMode
                  ) =>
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
                  globalHitMode={settings.globalHitMode}
                  deathSaves={settings.deathSaves}
                  spellSlots={settings.spellSlots}
                  hasLinkedToken={Boolean(settings.linkedTokenId)}
                  onCharacterLoaded={handleCharacterLoaded}
                  onAdjustMyHp={handleAdjustMyHp}
                  onSetMyTempHp={handleSetMyTempHp}
                  onUpdateDeathSaves={(next: DeathSaves) =>
                    handleUpdateSettings({ deathSaves: next })
                  }
                  onRollDeathSave={() =>
                    void executeRoll(buildDeathSaveRoll(getRollerIdentity()))
                  }
                  onToggleSpellSlot={handleToggleSpellSlot}
                  onAdjustSpellSlotMax={handleAdjustSpellSlotMax}
                  onShortRest={handleShortRest}
                  onLongRest={handleLongRest}
                  onImportPresets={handleImportPdfPresets}
                  onRollCheck={(label, mod, mode, kind) =>
                    void executeRoll(
                      buildD20CheckRoll(
                        label,
                        mod,
                        mode,
                        kind,
                        getRollerIdentity(),
                        settings.buffs
                      )
                    )
                  }
                />
              </div>
            </div>

            <div className="flex flex-col gap-5 lg:col-span-5">
              <div className={activeTab === "party" ? "block" : "hidden lg:block"}>
                <PartyPanel
                  vitalsList={partyVitals}
                  transport={identity.transport}
                  isGm={identity.role === "GM" || identity.transport === "local"}
                  myLinkedTokenId={settings.linkedTokenId}
                  onLinkSelectedToken={handleLinkSelectedToken}
                  onAddLocalMember={handleAddLocalMember}
                  onUpdateVitals={handleUpdateTokenVitals}
                  onUnlinkToken={handleUnlinkToken}
                  onBindAsMyToken={(tokenId) =>
                    handleUpdateSettings({ linkedTokenId: tokenId })
                  }
                />
              </div>

              <div className={activeTab === "log" ? "block" : "hidden lg:block"}>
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
          </div>
        )}
      </main>

      {/* D&D Beyond-style Sticky Bottom Roll Mode Bar */}
      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-[#283042] bg-[#0F1117]/95 px-3 py-2 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2">
          <div className="grid flex-1 grid-cols-3 gap-1 sm:max-w-xs">
            {(
              [
                ["normal", "Normal"],
                ["adv", "Advantage"],
                ["disadv", "Disadv"],
              ] as [HitMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => handleUpdateSettings({ globalHitMode: m })}
                className={[
                  "rounded-md border py-1 text-[11px] font-bold transition-colors",
                  settings.globalHitMode === m
                    ? m === "adv"
                      ? "border-[#4ADE80] bg-[#4ADE80]/20 text-[#86EFAC]"
                      : m === "disadv"
                      ? "border-[#E0533C] bg-[#E0533C]/20 text-[#FCA5A5]"
                      : "border-[#E8A838] bg-[#E8A838]/18 text-[#E8A838]"
                    : "border-[#283042] bg-[#171B24] text-[#939CAE] hover:text-[#F2EFE9]",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[11px] text-[#939CAE]">
            {activeBuffCount > 0 && (
              <span className="rounded-full bg-[#E8A838]/20 px-2 py-0.5 font-bold text-[#FACC15]">
                {activeBuffCount} buff{activeBuffCount > 1 ? "s" : ""}
              </span>
            )}
            <span className="hidden sm:inline">
              {settings.enable3D ? "3D Dice ON" : "Instant Mode"}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
