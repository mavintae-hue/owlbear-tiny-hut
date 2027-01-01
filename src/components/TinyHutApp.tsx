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
  X,
} from "lucide-react";
import CombatCutInOverlay from "./CombatCutInOverlay";
import DiceArenaView from "./DiceArenaView";
import DownedOverlay from "./DownedOverlay";
import InspirationIcon from "./InspirationIcon";
import LogAndStylePanel from "./LogAndStylePanel";
import PartyPanel from "./PartyPanel";
import PresetsPanel from "./PresetsPanel";
import QuickRollerPanel from "./QuickRollerPanel";
import SheetPanel from "./SheetPanel";
import SpellAoEResolver from "./SpellAoEResolver";
import SpellVfxOverlay from "./SpellVfxOverlay";
import {
  AimedSpellTarget,
  cancelMapAim,
  clearAimPreview,
  startMapAim,
} from "@/lib/aimTool";
import {
  AoeSessionState,
  broadcastSpellVfxEvent,
  SpellVfxEvent,
} from "@/lib/aoeSync";
import { triggerEmbersAnimation } from "@/lib/embersBridge";
import { matchSpellVfx, SpellVfxEntry } from "@/lib/jb2aIndex";
import { subscribeObrTheme } from "@/lib/obrTheme";
import {
  broadcastTrapEvent,
  openTrapModalInObr,
  TRAP_GAME_LIST,
  TRAP_GAME_META,
  TrapEvent,
  TrapGameType,
} from "@/lib/trapSync";
import {
  AOE_BROADCAST_CHANNEL,
  COMBAT_BROADCAST_CHANNEL,
  COMBAT_STATE_META_KEY,
  DAMAGE_TYPE_META,
  DEFAULT_SETTINGS,
  STARTER_PRESETS,
} from "@/lib/constants";
import {
  buildComboRoll,
  buildD20CheckRoll,
  buildDamageRoll,
  buildDeathSaveRoll,
  buildHitRoll,
  buildQuickPoolRoll,
  formatSigned,
  parseFormulaToPresetGroups,
  RollerIdentity,
} from "@/lib/diceEngine";
import {
  broadcastDownedEvent,
  claimRollDisplayLock,
  connectTinyHut,
  ObrIdentity,
  openArenaModalInObr,
  recordSettledLocalRoll,
  TinyHutConnection,
  waitForRollLanded,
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
  combatantFromTokenVitals,
  closeCombatPopoversInObr,
  createEmptyCombatState,
  extractPrettySordidCombatants,
  openCombatCutInModalInObr,
  publishCombatState,
  readLocalCombatState,
} from "@/lib/combatSync";
import {
  abilitySavesEqual,
  applyDamageWithTempHp,
  applyHealing,
  extractSavesFromCharacter,
  extractVitalsFromItems,
  linkSelectedObrToken,
  readLocalPartyVitals,
  saveLocalPartyVitals,
  unlinkObrTokenVitals,
  upsertObrTokenVitals,
} from "@/lib/tokenSync";
import {
  ActionPreset,
  DeathSaves,
  DieSides,
  DownedEvent,
  ExportBundle,
  HitMode,
  ParsedCharacter,
  RollPayload,
  TokenVitals,
  UserSettings,
} from "@/lib/types";

type TabId = "presets" | "sheet" | "party" | "log";

export default function TinyHutApp() {
  const [isReady, setIsReady] = useState(false);
  const [identity, setIdentity] = useState<ObrIdentity>({
    transport: "local",
    playerId: "local",
    playerName: "Adventurer",
    playerColor: "#D9A441",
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
  const [quickOpen, setQuickOpen] = useState(false);
  const [combatActive, setCombatActive] = useState<boolean>(() => readLocalCombatState().active);
  const [trapTargetId, setTrapTargetId] = useState<string>("");
  const [trapName, setTrapName] = useState<string>("Poisoned Dart Pressure Plate");
  const [trapDc, setTrapDc] = useState<number>(14);
  const [trapDamage, setTrapDamage] = useState<number>(14);
  const [trapGameType, setTrapGameType] = useState<TrapGameType | "random">("lockpick");

  const [rollingNow, setRollingNow] = useState<RollPayload | null>(null);
  const [latestRoll, setLatestRoll] = useState<RollPayload | null>(null);
  const [standaloneOverlay, setStandaloneOverlay] = useState<RollPayload | null>(null);
  const [standaloneDowned, setStandaloneDowned] = useState<DownedEvent | null>(null);
  const [standaloneCeremony, setStandaloneCeremony] = useState<boolean>(false);
  const [activeVfx, setActiveVfx] = useState<{ spell: SpellVfxEntry; key: string; angleDeg?: number } | null>(null);
  const [aoeInitialSpellId, setAoeInitialSpellId] = useState<string | null>(null);
  const [remoteAoeActive, setRemoteAoeActive] = useState<boolean>(false);
  const [aimedPreset, setAimedPreset] = useState<{
    presetId: string;
    target: AimedSpellTarget;
  } | null>(null);
  const [isAimingPresetId, setIsAimingPresetId] = useState<string | null>(null);

  const aimedPresetRef = useRef<{
    presetId: string;
    target: AimedSpellTarget;
  } | null>(null);

  useEffect(() => {
    aimedPresetRef.current = aimedPreset;
  }, [aimedPreset]);

  useEffect(() => {
    return subscribeObrTheme();
  }, []);

  const connRef = useRef<TinyHutConnection | null>(null);
  const overlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const downedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vfxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quickTriggerRef = useRef<HTMLButtonElement | null>(null);
  const quickCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const quickDialogRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<UserSettings>(settings);
  const characterRef = useRef<ParsedCharacter | null>(character);

  // Focus trap + Escape close for Quick Roll drawer (restores focus to trigger)
  useEffect(() => {
    if (!quickOpen) return;
    quickCloseBtnRef.current?.focus();
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        setQuickOpen(false);
        quickTriggerRef.current?.focus();
        return;
      }
      if (ev.key === "Tab") {
        const container = quickDialogRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (ev.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            ev.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !container.contains(active)) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [quickOpen]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    characterRef.current = character;
  }, [character]);

  const emitDownedTransition = useCallback(
    (name: string, prevHp: number, nextHp: number, imageUrl?: string) => {
      if (prevHp > 0 && nextHp === 0) {
        const evt: DownedEvent = {
          id: `down-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          characterName: name,
          imageUrl,
          status: "downed",
          actorName: name,
          timestamp: Date.now(),
        };
        void broadcastDownedEvent(evt);
        if (connRef.current?.identity.transport !== "owlbear") {
          setStandaloneDowned(evt);
          if (downedTimerRef.current) clearTimeout(downedTimerRef.current);
          downedTimerRef.current = setTimeout(() => setStandaloneDowned(null), 4200);
        }
      } else if (prevHp === 0 && nextHp > 0) {
        const evt: DownedEvent = {
          id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          characterName: name,
          imageUrl,
          status: "revived",
          actorName: name,
          timestamp: Date.now(),
        };
        void broadcastDownedEvent(evt);
        if (connRef.current?.identity.transport !== "owlbear") {
          setStandaloneDowned(evt);
          if (downedTimerRef.current) clearTimeout(downedTimerRef.current);
          downedTimerRef.current = setTimeout(() => setStandaloneDowned(null), 4200);
        }
      }
    },
    []
  );

  const revealSettledRoll = useCallback(
    (payload: RollPayload) => {
      if (fallbackRevealTimerRef.current) {
        clearTimeout(fallbackRevealTimerRef.current);
        fallbackRevealTimerRef.current = null;
      }
      setRollingNow((cur) => (cur?.id === payload.id ? null : cur));
      setLatestRoll(payload);

      if (connRef.current?.identity.transport !== "owlbear") {
        recordSettledLocalRoll(payload);
      }

      // Fire Embers animation at the aimed enemy / map location strictly AFTER 3D dice land!
      const isDamageBearing =
        payload.kind === "damage_normal" ||
        payload.kind === "damage_crit" ||
        payload.kind === "combo" ||
        payload.kind === "combo_adv" ||
        payload.kind === "combo_disadv";
      const activeAim = aimedPresetRef.current;
      if (isDamageBearing && activeAim) {
        void triggerEmbersAnimation({
          spellName: activeAim.target.spellName,
          aoeShape: activeAim.target.aoeShape,
          aoeFeet: activeAim.target.aoeFeet,
          destination: activeAim.target.point,
          source: activeAim.target.casterPoint,
          sourceId: activeAim.target.casterTokenId,
          destinationId: activeAim.target.targetTokenId,
          casterPlayerId: connRef.current?.identity.playerId,
        });
        void clearAimPreview(activeAim.target.previewItemId);
        setAimedPreset(null);
      }

      if (payload.isSecret) {
        setSecretLogs((prev) =>
          prev.some((r) => r.id === payload.id) ? prev : [payload, ...prev].slice(0, 15)
        );
      } else {
        setPublicLogs((prev) =>
          prev.some((r) => r.id === payload.id) ? prev : [payload, ...prev].slice(0, 25)
        );
      }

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

        // Nat 20 Death Save -> Regain 1 HP and broadcast Revived celebration!
        if (payload.deathSaveOutcome === "revive" && characterRef.current) {
          const prevHp = characterRef.current.hpCurrent;
          const revivedChar = { ...characterRef.current, hpCurrent: 1 };
          setCharacter(revivedChar);
          saveCharacter(revivedChar);
          emitDownedTransition(revivedChar.name, prevHp, 1);
        }
      }
    },
    [emitDownedTransition]
  );

  const triggerStandaloneOverlay = useCallback(
    (payload: RollPayload) => {
      if (!settingsRef.current.enable3D) {
        setRollingNow(payload);
        setTimeout(() => revealSettledRoll(payload), 650);
        return;
      }
      setRollingNow(payload);
      setStandaloneOverlay(payload);
      if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = setTimeout(() => setStandaloneOverlay(null), 7800);
    },
    [revealSettledRoll]
  );

  const handleStandaloneLanded = useCallback(
    (payload: RollPayload) => {
      revealSettledRoll(payload);
      if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = setTimeout(() => setStandaloneOverlay(null), 3400);
    },
    [revealSettledRoll]
  );

  useEffect(() => {
    let cancelled = false;
    let unsubSceneItems: (() => void) | null = null;
    let unsubCombatBc: (() => void) | null = null;
    let unsubCombatMeta: (() => void) | null = null;
    let unsubAoeBc: (() => void) | null = null;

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
            if (settingsRef.current.enable3D && claimRollDisplayLock(payload.id)) {
              void openArenaModalInObr(payload);
            }
            if (fallbackRevealTimerRef.current) clearTimeout(fallbackRevealTimerRef.current);
            fallbackRevealTimerRef.current = setTimeout(() => {
              if (!cancelled) revealSettledRoll(payload);
            }, settingsRef.current.enable3D ? 3600 : 2200);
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

      if (conn.identity.transport === "owlbear") {
        const syncVitals = (items: Parameters<typeof extractVitalsFromItems>[0]) => {
          const list = extractVitalsFromItems(items);
          setPartyVitals(list);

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
          } else if (characterRef.current?.name && list.length > 0) {
            const norm = (s: string) => s.trim().toLowerCase();
            const targetName = norm(characterRef.current.name);
            const targetFirst = targetName.split(/\s+/)[0] ?? "";
            const heroes = list.filter((v) => !v.isEnemy);
            const exact = heroes.find((v) => norm(v.name) === targetName);
            const firstMatches =
              !exact && targetFirst.length >= 2
                ? heroes.filter((v) => (norm(v.name).split(/\s+/)[0] ?? "") === targetFirst)
                : [];
            const autoMatch = exact ?? (firstMatches.length === 1 ? firstMatches[0] : undefined);
            if (autoMatch) {
              const nextSettings = {
                ...settingsRef.current,
                linkedTokenId: autoMatch.tokenId,
              };
              settingsRef.current = nextSettings;
              setSettings(nextSettings);
              saveSettings(nextSettings);
              const updatedChar: ParsedCharacter = {
                ...characterRef.current,
                hpCurrent: autoMatch.hp,
                hpMax: autoMatch.maxHp,
                tempHp: autoMatch.tempHp,
                ac: autoMatch.ac,
              };
              setCharacter(updatedChar);
              saveCharacter(updatedChar);
              if (autoMatch.linkedPlayerId !== conn.identity.playerId) {
                void upsertObrTokenVitals({
                  ...autoMatch,
                  linkedPlayerId: conn.identity.playerId,
                });
              }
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
          // Scene not ready yet
        }

        // Keep Party tab's Combat Mode button synchronized with /combat-bar End/Start actions
        try {
          const roomMeta = await OBR.room.getMetadata();
          const remoteCombat = (roomMeta as Record<string, unknown>)[
            COMBAT_STATE_META_KEY
          ] as { active?: boolean } | undefined;
          if (!cancelled && typeof remoteCombat?.active === "boolean") {
            setCombatActive(remoteCombat.active);
          }
          unsubCombatMeta = OBR.room.onMetadataChange((meta) => {
            const nextCombat = (meta as Record<string, unknown>)[
              COMBAT_STATE_META_KEY
            ] as { active?: boolean } | undefined;
            if (!cancelled && typeof nextCombat?.active === "boolean") {
              setCombatActive(nextCombat.active);
            }
          });
          unsubCombatBc = OBR.broadcast.onMessage(COMBAT_BROADCAST_CHANNEL, (ev) => {
            const nextCombat = ev.data as { active?: boolean } | undefined;
            if (!cancelled && typeof nextCombat?.active === "boolean") {
              setCombatActive(nextCombat.active);
            }
          });
          unsubAoeBc = OBR.broadcast.onMessage(AOE_BROADCAST_CHANNEL, (ev) => {
            const sess = ev.data as AoeSessionState | undefined;
            if (!cancelled && sess?.id) {
              setRemoteAoeActive(sess.phase !== "resolved");
            }
          });
        } catch {
          // ignore
        }
      }

      setIsReady(true);
    };

    void init();

    return () => {
      cancelled = true;
      if (overlayTimerRef.current) clearTimeout(overlayTimerRef.current);
      if (downedTimerRef.current) clearTimeout(downedTimerRef.current);
      if (fallbackRevealTimerRef.current) clearTimeout(fallbackRevealTimerRef.current);
      if (vfxTimerRef.current) clearTimeout(vfxTimerRef.current);
      unsubSceneItems?.();
      unsubCombatBc?.();
      unsubCombatMeta?.();
      unsubAoeBc?.();
      connRef.current?.destroy();
      connRef.current = null;
    };
  }, [triggerStandaloneOverlay, revealSettledRoll]);

  // Zero-click auto-match by character name when a sheet is imported after the scene loads
  // Auto-match hero token by character name and sync character.initiative -> TokenVitals.initBonus
  useEffect(() => {
    if (!character || partyVitals.length === 0) return;

    const existingLinked = settings.linkedTokenId
      ? partyVitals.find((v) => v.tokenId === settings.linkedTokenId)
      : undefined;

    const charSaves = extractSavesFromCharacter(character.saves);

    if (existingLinked) {
      const needsSync =
        existingLinked.initBonus !== character.initiative ||
        !abilitySavesEqual(existingLinked.saves, charSaves) ||
        (identity.transport === "owlbear" &&
          existingLinked.linkedPlayerId !== identity.playerId);
      if (needsSync) {
        const synced: TokenVitals = {
          ...existingLinked,
          initBonus: character.initiative,
          saves: charSaves,
          linkedPlayerId:
            identity.transport === "owlbear"
              ? identity.playerId
              : existingLinked.linkedPlayerId,
          updatedAt: Date.now(),
        };
        if (identity.transport === "owlbear") {
          void upsertObrTokenVitals(synced);
        } else {
          queueMicrotask(() => {
            setPartyVitals((prev) => {
              const next = prev.map((v) => (v.tokenId === synced.tokenId ? synced : v));
              saveLocalPartyVitals(next);
              return next;
            });
          });
        }
      }
      return;
    }

    if (!character.name) return;
    const norm = (s: string) => s.trim().toLowerCase();
    const targetName = norm(character.name);
    const targetFirst = targetName.split(/\s+/)[0] ?? "";
    const heroes = partyVitals.filter((v) => !v.isEnemy);
    const exact = heroes.find((v) => norm(v.name) === targetName);
    const firstMatches =
      !exact && targetFirst.length >= 2
        ? heroes.filter((v) => (norm(v.name).split(/\s+/)[0] ?? "") === targetFirst)
        : [];
    const autoMatch = exact ?? (firstMatches.length === 1 ? firstMatches[0] : undefined);
    if (!autoMatch) return;

    const nextSettings = {
      ...settingsRef.current,
      linkedTokenId: autoMatch.tokenId,
    };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    saveSettings(nextSettings);

    const syncedMatch: TokenVitals = {
      ...autoMatch,
      initBonus: character.initiative,
      saves: charSaves,
      linkedPlayerId:
        identity.transport === "owlbear"
          ? identity.playerId
          : autoMatch.linkedPlayerId,
      updatedAt: Date.now(),
    };
    if (identity.transport === "owlbear") {
      void upsertObrTokenVitals(syncedMatch);
    } else {
      queueMicrotask(() => {
        setPartyVitals((prev) => {
          const next = prev.map((v) => (v.tokenId === syncedMatch.tokenId ? syncedMatch : v));
          saveLocalPartyVitals(next);
          return next;
        });
      });
    }
  }, [character, partyVitals, settings.linkedTokenId, identity.playerId, identity.transport]);

  const isGm = identity.role === "GM" || identity.transport === "local";

  const getRollerIdentity = (): RollerIdentity => ({
    playerId: identity.playerId,
    playerName: character?.name ? character.name : identity.playerName,
    playerColor: identity.playerColor,
    diceColor: settings.diceColor,
    diceTheme: settings.diceTheme,
    isSecret: isGm && settings.secretMode,
  });

  const executeRoll = async (payload: RollPayload | null) => {
    if (!payload) return;
    setRollingNow(payload);

    if (identity.transport === "owlbear") {
      if (settings.enable3D && claimRollDisplayLock(payload.id)) {
        void openArenaModalInObr(payload);
      }
      if (fallbackRevealTimerRef.current) clearTimeout(fallbackRevealTimerRef.current);
      fallbackRevealTimerRef.current = setTimeout(() => {
        revealSettledRoll(payload);
      }, settings.enable3D ? 3600 : 2200);
    }

    if (connRef.current) {
      await connRef.current.dispatchRoll(payload);
    } else {
      triggerStandaloneOverlay(payload);
    }

    // Optional auto-consume for 1-shot buffs (Heroic Inspiration & Guidance)
    if (
      settingsRef.current.autoConsumeBuffs &&
      (payload.kind === "hit_normal" ||
        payload.kind === "hit_adv" ||
        payload.kind === "hit_disadv" ||
        payload.kind === "combo" ||
        payload.kind === "combo_adv" ||
        payload.kind === "combo_disadv" ||
        payload.kind === "check" ||
        payload.kind === "save")
    ) {
      const { inspiration, guidance } = settingsRef.current.buffs;
      if (inspiration || guidance) {
        handleUpdateSettings({
          buffs: {
            ...settingsRef.current.buffs,
            inspiration: false,
            guidance: false,
          },
        });
      }
    }
  };

  const handleRerollLatest = () => {
    if (!latestRoll) return;
    const preset = latestRoll.sourcePresetId
      ? presets.find((p) => p.id === latestRoll.sourcePresetId)
      : undefined;

    if (preset) {
      if (
        latestRoll.kind === "hit_normal" ||
        latestRoll.kind === "hit_adv" ||
        latestRoll.kind === "hit_disadv"
      ) {
        void executeRoll(
          buildHitRoll(
            preset,
            latestRoll.hitResult?.mode ?? settings.globalHitMode,
            getRollerIdentity(),
            settings.buffs
          )
        );
        return;
      }
      if (latestRoll.kind === "damage_normal" || latestRoll.kind === "damage_crit") {
        void executeRoll(
          buildDamageRoll(
            preset,
            latestRoll.kind === "damage_crit",
            settings.critRule,
            getRollerIdentity(),
            settings.buffs,
            latestRoll.castLevel
          )
        );
        return;
      }
      if (latestRoll.kind.startsWith("combo")) {
        void executeRoll(
          buildComboRoll(
            preset,
            latestRoll.hitResult?.mode ?? settings.globalHitMode,
            settings.critRule,
            getRollerIdentity(),
            settings.buffs,
            latestRoll.castLevel
          )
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
      const existingNames = new Set(prev.map((p) => p.name.toLowerCase()));
      const deduped = incoming.filter((p) => !existingNames.has(p.name.toLowerCase()));
      const next = [...deduped, ...prev];
      savePresets(next);
      return next;
    });
  };

  const handleUpdateSettings = (patch: Partial<UserSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const handleCharacterLoaded = (next: ParsedCharacter | null) => {
    setCharacter(next);
    saveCharacter(next);
    // Auto-adjust Spell Slots from uploaded PDF sheet!
    if (next?.spellSlots) {
      handleUpdateSettings({ spellSlots: next.spellSlots });
    }
  };

  const handleToggleBuff = (
    key: "bless" | "guidance" | "huntersMark" | "rage" | "inspiration"
  ) => {
    handleUpdateSettings({
      buffs: { ...settings.buffs, [key]: !settings.buffs[key] },
    });
  };

  const handleSetRageBonus = (bonus: 1 | 2 | 3 | 4) => {
    setSettings((prev) => {
      const next: UserSettings = {
        ...prev,
        buffs: { ...prev.buffs, rage: true, rageBonus: bonus },
      };
      saveSettings(next);
      return next;
    });
  };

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
    const prevHp = character.hpCurrent;
    const pseudo: TokenVitals = {
      tokenId: settings.linkedTokenId ?? "self",
      name: character.name,
      hp: character.hpCurrent,
      maxHp: character.hpMax,
      tempHp: character.tempHp ?? 0,
      ac: character.ac,
      barTheme: settings.defaultBarTheme,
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

    if (prevHp === 0 && nextChar.hpCurrent > 0) {
      handleUpdateSettings({ deathSaves: { successes: 0, failures: 0 } });
    }
    emitDownedTransition(nextChar.name, prevHp, nextChar.hpCurrent);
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
      const prevHp = character.hpCurrent;
      const healed: ParsedCharacter = {
        ...character,
        hpCurrent: character.hpMax,
        tempHp: 0,
      };
      setCharacter(healed);
      saveCharacter(healed);
      pushMyVitalsToLinkedToken(healed);
      emitDownedTransition(healed.name, prevHp, healed.hpCurrent);
    }
  };

  const handleLinkSelectedToken = async (asEnemy: boolean): Promise<string | null> => {
    const linked = await linkSelectedObrToken({
      name: !asEnemy && character?.name ? character.name : undefined,
      hp: !asEnemy && character ? character.hpCurrent : undefined,
      maxHp: !asEnemy && character ? character.hpMax : undefined,
      tempHp: !asEnemy && character ? character.tempHp ?? 0 : undefined,
      ac: !asEnemy && character ? character.ac : undefined,
      initBonus: !asEnemy && character ? character.initiative : undefined,
      saves: !asEnemy && character ? extractSavesFromCharacter(character.saves) : undefined,
      barTheme: asEnemy ? "crimson" : settings.defaultBarTheme,
      isEnemy: asEnemy,
      linkedPlayerId: !asEnemy ? identity.playerId : undefined,
    });
    if (!linked) {
      return "Select a Character token on the Owlbear map first, then click Link again.";
    }
    if (!asEnemy) {
      handleUpdateSettings({ linkedTokenId: linked.tokenId });
    }
    return `Linked "${linked.name}" — HP bar & AC overlaid on token!`;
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
      barTheme: isEnemy ? "crimson" : settings.defaultBarTheme,
      isEnemy,
      updatedAt: Date.now(),
    };
    const next = [...partyVitals, fresh];
    setPartyVitals(next);
    saveLocalPartyVitals(next);
  };

  const handleUpdateTokenVitals = (next: TokenVitals) => {
    const prev = partyVitals.find((v) => v.tokenId === next.tokenId);
    const prevHp = prev?.hp ?? next.hp;

    setPartyVitals((list) => list.map((v) => (v.tokenId === next.tokenId ? next : v)));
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

    // Broadcast dramatic room-wide DOWNED / REVIVED animation whenever any character hits 0 HP!
    emitDownedTransition(next.name, prevHp, next.hp, next.imageUrl);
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

  const activeBuffCount = [
    settings.buffs.bless,
    settings.buffs.guidance,
    settings.buffs.huntersMark,
    settings.buffs.rage,
    settings.buffs.inspiration,
  ].filter(Boolean).length;

  const handleAimPreset = async (preset: ActionPreset) => {
    if (isAimingPresetId === preset.id) {
      await cancelMapAim();
      setIsAimingPresetId(null);
      return;
    }
    if (aimedPreset?.target.previewItemId) {
      void clearAimPreview(aimedPreset.target.previewItemId);
    }
    const matched = matchSpellVfx(preset.name);
    const aoeShape = matched?.aoeShape ?? (preset.spellLevel ? "sphere" : "single");
    const aoeFeet = matched?.aoeFeet ?? (preset.spellLevel ? 20 : 5);
    const accentColor = matched?.accentColor ?? "#BB99FF";
    const casterTokenId =
      settings.linkedTokenId ??
      partyVitals.find((v) => v.linkedPlayerId === identity.playerId && !v.isEnemy)?.tokenId ??
      null;

    if (identity.transport !== "owlbear") {
      setAimedPreset({
        presetId: preset.id,
        target: {
          spellName: preset.name,
          aoeShape,
          aoeFeet,
          point: { x: 0, y: 0 },
          casterTokenId: casterTokenId ?? undefined,
          affectedTokens: partyVitals.filter((v) => v.isEnemy),
          previewItemId: null,
          dpi: 150,
          angleDeg: 0,
          widthPx: 150,
        },
      });
      return;
    }

    setIsAimingPresetId(preset.id);
    const started = await startMapAim(
      {
        spellName: preset.name,
        aoeShape,
        aoeFeet,
        accentColor,
        casterTokenId,
      },
      (target) => {
        setIsAimingPresetId(null);
        setAimedPreset({ presetId: preset.id, target });
      },
      () => {
        setIsAimingPresetId(null);
      }
    );
    if (!started) setIsAimingPresetId(null);
  };

  return (
    <div className="obr-theme-root vtt-shell-bg min-h-screen pb-20 text-[var(--obr-text)]">
      {identity.transport === "local" && standaloneOverlay && (
        <DiceArenaView
          payload={standaloneOverlay}
          localPlayerId={identity.playerId}
          onRollLanded={handleStandaloneLanded}
        />
      )}
      {identity.transport === "local" && activeVfx && (
        <SpellVfxOverlay
          key={activeVfx.key}
          spell={activeVfx.spell}
          playKey={activeVfx.key}
          angleDeg={activeVfx.angleDeg ?? 0}
        />
      )}

      {identity.transport === "local" && standaloneDowned && (
        <DownedOverlay event={standaloneDowned} />
      )}

      {identity.transport === "local" && standaloneCeremony && (
        <CombatCutInOverlay onCompleteLocal={() => setStandaloneCeremony(false)} />
      )}

      {/* Sticky Owlbear + Foundry VTT Header */}
      <header className="sticky top-0 z-20 border-b border-[var(--vtt-border)] bg-[var(--vtt-slate)]/95 backdrop-blur-md">
        <div className="h-[2px] w-full bg-gradient-to-r from-[var(--fvtt-crimson-bright)] via-[var(--vtt-brass)] to-[var(--fvtt-crimson-bright)]" />
        <div className="safe-px mx-auto flex max-w-5xl items-center justify-between gap-2 py-2.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="h-7 w-7 shrink-0"
            >
              <polygon
                points="32,4 58,19 58,45 32,60 6,45 6,19"
                stroke="#c8a25a"
                strokeWidth="3.8"
                strokeLinejoin="round"
              />
              <polygon
                points="32,14 48,42 16,42"
                stroke="#922833"
                strokeWidth="3"
                strokeLinejoin="round"
              />
            </svg>
            <div className="leading-tight">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--vtt-brass)]">
                Owlbear · Foundry VTT
              </p>
              <h1 className="font-display text-sm font-bold tracking-wide text-[var(--vtt-ivory)]">
                Evil DM&apos;s Tiny Hut
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className="hidden items-center gap-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-2 py-1 text-[10.5px] font-semibold text-[var(--vtt-muted)] sm:inline-flex"
              title={
                identity.transport === "owlbear"
                  ? "Connected to Owlbear Rodeo SDK"
                  : "Running in standalone preview mode"
              }
            >
              <Radio
                className="h-3 w-3"
                style={{
                  color:
                    identity.transport === "owlbear"
                      ? "var(--vtt-good)"
                      : "var(--vtt-warn)",
                }}
              />
              <span>
                {identity.transport === "owlbear"
                  ? `OBR Live · ${identity.role}`
                  : "Standalone"}
              </span>
            </span>

            {/* Heroic Inspiration Emblem */}
            <button
              type="button"
              onClick={() => handleToggleBuff("inspiration")}
              aria-label="Toggle Heroic Inspiration"
              aria-pressed={settings.buffs.inspiration}
              title={
                settings.buffs.inspiration
                  ? "Heroic Inspiration Active (click to spend)"
                  : "Grant Heroic Inspiration"
              }
              className={[
                "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[2px] border transition-colors",
                settings.buffs.inspiration
                  ? "border-[var(--vtt-brass-hi)] bg-[var(--vtt-brass)]/20 shadow-sm"
                  : "border-[var(--vtt-border)] bg-[var(--vtt-surface)] hover:border-[var(--vtt-brass)]/70",
              ].join(" ")}
            >
              <InspirationIcon active={settings.buffs.inspiration} className="h-5 w-5" />
            </button>

            {isGm && (
              <button
                type="button"
                onClick={() => handleUpdateSettings({ secretMode: !settings.secretMode })}
                aria-pressed={settings.secretMode}
                title="Toggle GM Secret Roll (rolls privately on your screen only)"
                className={[
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[2px] border px-2.5 text-[11px] font-bold transition-colors",
                  settings.secretMode
                    ? "border-[var(--vtt-bad)] bg-[var(--fvtt-crimson-deep)] text-[#fca5a5]"
                    : "border-[var(--vtt-border)] bg-[var(--vtt-surface)] text-[var(--vtt-muted)] hover:border-[var(--vtt-brass)]/60 hover:text-[var(--vtt-ivory)]",
                ].join(" ")}
              >
                {settings.secretMode ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5 text-[#fca5a5]" />
                    <span>Secret</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5 text-[var(--vtt-brass)]" />
                    <span>Public</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Accessible 4-Tab Bar (OBR Popover Navigation) */}
        <nav
          role="tablist"
          aria-label="Sections"
          onKeyDown={(e) => {
            const order: TabId[] = ["presets", "sheet", "party", "log"];
            const idx = order.indexOf(activeTab);
            if (e.key === "ArrowRight") {
              e.preventDefault();
              setActiveTab(order[(idx + 1) % order.length]);
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              setActiveTab(order[(idx - 1 + order.length) % order.length]);
            }
          }}
          className="mx-auto grid max-w-5xl grid-cols-4 border-t border-[var(--vtt-border)] lg:hidden"
        >
          {(
            [
              ["presets", "Actions", Swords],
              ["sheet", "Sheet", FileText],
              ["party", "Party", Users],
              ["log", "Log", ScrollText],
            ] as const
          ).map(([id, label, Icon]) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setActiveTab(id)}
                className={[
                  "flex cursor-pointer items-center justify-center gap-1.5 border-b-2 py-2.5 text-[11px] font-bold uppercase tracking-wider transition-colors",
                  selected
                    ? "border-[var(--vtt-brass)] bg-[var(--vtt-surface)] text-[var(--vtt-ivory)]"
                    : "border-transparent text-[var(--vtt-muted)] hover:bg-[var(--vtt-slate-elev)] hover:text-[var(--vtt-ivory)]",
                ].join(" ")}
              >
                <Icon
                  className="h-3.5 w-3.5"
                  style={{ color: selected ? "var(--vtt-brass-hi)" : undefined }}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Rolling Suspense Banner */}
      {rollingNow && (
        <div className="safe-px mx-auto mt-2.5 max-w-5xl sm:px-5">
          <div className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--fvtt-crimson-deep)]/90 px-3 py-2 text-xs">
            <div className="flex items-center gap-2">
              <Dices className="h-4 w-4 animate-spin motion-reduce:animate-none text-[var(--vtt-brass-hi)]" />
              <span className="font-bold text-[var(--vtt-ivory)]">
                {rollingNow.playerName} is rolling {rollingNow.actionName}…
              </span>
            </div>
            <span className="text-[11px] font-semibold text-[var(--vtt-brass-hi)]">Waiting for dice</span>
          </div>
        </div>
      )}

      {/* Latest Settled Roll Banner + Follow-Up Action Buttons */}
      {!rollingNow && latestRoll && (
        <div className="safe-px mx-auto mt-2.5 max-w-5xl sm:px-5">
          <div
            role="status"
            aria-live="polite"
            className={[
              "flex flex-col gap-2 rounded-[2px] border px-3 py-2.5 text-xs transition-colors duration-200",
              latestRoll.isSecret
                ? "border-[var(--vtt-bad)]/80 bg-[var(--fvtt-crimson-deep)]/90"
                : latestRoll.isNat20
                ? "border-[var(--vtt-brass)] bg-[var(--vtt-brass)]/14"
                : latestRoll.isNat1
                ? "border-[var(--vtt-bad)] bg-[var(--vtt-bad)]/16"
                : "border-[var(--vtt-border)] bg-[var(--vtt-surface)]",
            ].join(" ")}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-semibold text-[#F5ECD7]">
                  <span className="truncate">
                    {latestRoll.playerName} · {latestRoll.actionName}
                    {latestRoll.splashMessage ? ` — ${latestRoll.splashMessage}` : ""}
                  </span>
                  {latestRoll.isSecret && (
                    <span className="shrink-0 rounded-[2px] border border-[#9E1B1B]/70 bg-[#2A1416] px-1.5 py-0.5 text-[10px] font-bold text-[#FCA5A5]">
                      Secret
                    </span>
                  )}
                </p>

                {latestRoll.hitResult && (
                  <p className="mt-0.5 text-[11px] tabular-nums text-[#B5A48B]">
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
                            color: meta?.color ?? "#F5ECD7",
                          }}
                        >
                          {g.label} {g.subtotal} [{g.rolls.join(",")}
                          {g.crunchyBonus > 0 ? `+${g.crunchyBonus}` : ""}]
                        </span>
                      );
                    })}
                    {typeof latestRoll.damageFlatModifier === "number" &&
                      latestRoll.damageFlatModifier !== 0 && (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 font-semibold text-[#F5ECD7]">
                          Mod {formatSigned(latestRoll.damageFlatModifier)}
                        </span>
                      )}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2 tabular-nums">
                {latestRoll.hitResult && latestRoll.damageTotal !== undefined ? (
                  <>
                    <span className="rounded bg-[#D9A441]/20 px-2 py-0.5 font-bold text-[#D9A441]">
                      Hit {latestRoll.hitResult.total}
                    </span>
                    <span className="text-lg font-black text-[#F5ECD7]">
                      {latestRoll.damageTotal}
                    </span>
                  </>
                ) : (
                  <span className="text-lg font-black text-[#D9A441]">
                    {latestRoll.grandTotal}
                  </span>
                )}
              </div>
            </div>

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
                    className="inline-flex items-center gap-1 rounded-[2px] bg-[#D9A441] px-2.5 py-1 text-[11px] font-bold text-[#120E0D] hover:bg-[#E7B657]"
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
                    className="inline-flex items-center gap-1 rounded-[2px] border border-[#9E1B1B]/80 bg-[#9E1B1B]/30 px-2.5 py-1 text-[11px] font-bold text-[#FCA5A5] hover:bg-[#9E1B1B]/48"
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
                className="ml-auto inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[11px] font-semibold text-[#B5A48B] hover:border-[#D9A441] hover:text-[#F5ECD7]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reroll</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="safe-px mx-auto max-w-5xl pt-3.5 pb-16 sm:px-5">
        {!isReady ? (
          <div className="flex min-h-[280px] items-center justify-center text-sm text-[var(--vtt-muted)]">
            Warming up the Tiny Hut forge…
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="flex flex-col gap-5 lg:col-span-7">
              <div className={activeTab === "presets" ? "block" : "hidden lg:block"}>
                {(isAimingPresetId || aimedPreset) && (
                  <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-[var(--obr-primary)] bg-[var(--obr-paper)] px-3 py-2 text-xs">
                    <span className="truncate font-semibold text-[var(--obr-text)]">
                      {isAimingPresetId
                        ? "Click map to place spell circle / target… (Esc to cancel)"
                        : `Aimed: ${aimedPreset?.target.spellName} (${aimedPreset?.target.affectedTokens.length ?? 0} in area) — Roll Dmg to cast via Embers!`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (isAimingPresetId) {
                          void cancelMapAim();
                          setIsAimingPresetId(null);
                        }
                        if (aimedPreset?.target.previewItemId) {
                          void clearAimPreview(aimedPreset.target.previewItemId);
                        }
                        setAimedPreset(null);
                      }}
                      className="shrink-0 cursor-pointer rounded-md border border-[var(--obr-border)] bg-[var(--obr-surface)] px-2 py-0.5 text-[11px] font-bold text-[var(--obr-text-muted)] hover:text-[var(--obr-text)]"
                    >
                      Clear
                    </button>
                  </div>
                )}
                <PresetsPanel
                  presets={presets}
                  critRule={settings.critRule}
                  globalHitMode={settings.globalHitMode}
                  buffs={settings.buffs}
                  onToggleBuff={handleToggleBuff}
                  onSetRageBonus={handleSetRageBonus}
                  onAimPreset={(preset) => void handleAimPreset(preset)}
                  aimedPresetId={aimedPreset?.presetId ?? isAimingPresetId}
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
                  onStartAoEFromSpell={(spellName) => {
                    const matched = matchSpellVfx(spellName);
                    if (matched) {
                      setAoeInitialSpellId(matched.id);
                    }
                    setActiveTab("party");
                  }}
                  onCastUtilitySpell={(sp) => {
                    const matched = matchSpellVfx(sp.name);
                    const fallback: SpellVfxEntry = matched ?? {
                      id: sp.name.toLowerCase().replace(/\s+/g, "-"),
                      name: sp.name,
                      level: sp.level,
                      path: "",
                      aoeShape: "sphere",
                      aoeFeet: 5,
                      accentColor: "#D9A441",
                      keywords: [sp.name.toLowerCase()],
                    };
                    const key = `util-${Date.now()}`;
                    const evt: SpellVfxEvent = {
                      id: key,
                      spellId: fallback.id,
                      spellName: fallback.name,
                      aoeShape: fallback.aoeShape,
                      accentColor: fallback.accentColor,
                      angleDeg: 0,
                      timestamp: Date.now(),
                    };
                    if (identity.transport === "owlbear") {
                      void broadcastSpellVfxEvent(evt);
                    } else {
                      setActiveVfx({ spell: fallback, key });
                      if (vfxTimerRef.current) clearTimeout(vfxTimerRef.current);
                      vfxTimerRef.current = setTimeout(
                        () => setActiveVfx((cur) => (cur?.key === key ? null : cur)),
                        1600
                      );
                    }
                  }}
                  onRollPresetDirect={(preset) => {
                    if (preset.hasHit) {
                      void executeRoll(
                        buildComboRoll(
                          preset,
                          settings.globalHitMode,
                          settings.critRule,
                          getRollerIdentity(),
                          settings.buffs,
                          preset.spellLevel
                        )
                      );
                    } else {
                      void executeRoll(
                        buildDamageRoll(
                          preset,
                          false,
                          settings.critRule,
                          getRollerIdentity(),
                          settings.buffs,
                          preset.spellLevel
                        )
                      );
                    }
                  }}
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
                {/* Combat Mode Trigger (BG3 Top Initiative Bar — GM Only; Initiative Tab itself untouched) */}
                {isGm && (
                <div
                  className={[
                    "mb-3 flex items-center justify-between gap-2 rounded-[2px] border bg-[var(--vtt-surface)] px-3 py-2.5 transition-colors",
                    combatActive ? "border-[var(--vtt-brass)]" : "border-[var(--vtt-border)]",
                  ].join(" ")}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--vtt-ivory)]">
                      <Swords className="h-3.5 w-3.5 text-[var(--vtt-brass-hi)]" />
                      <span>Combat Mode</span>
                    </div>
                    <div className="truncate text-[11px] text-[var(--vtt-muted)]">
                      {combatActive
                        ? "BG3 Initiative Strip live"
                        : "Launch top initiative turn bar"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (combatActive) {
                        const off = createEmptyCombatState();
                        setCombatActive(false);
                        await publishCombatState(off, identity.transport);
                        await closeCombatPopoversInObr();
                      } else {
                        let nextState = null;
                        if (identity.transport === "owlbear" && OBR.isAvailable && OBR.isReady) {
                          try {
                            const items = await OBR.scene.items.getItems();
                            const ps = extractPrettySordidCombatants(items);
                            if (ps && ps.combatants.length > 0) {
                              nextState = {
                                active: true,
                                round: 1,
                                turnIndex: 0,
                                combatants: ps.combatants.map((c) => ({
                                  ...c,
                                  initiative: 0,
                                  hasRolled: false,
                                })),
                                reactionPrompt: null,
                                rollInitBannerAt: Date.now(),
                                ceremonyPhase: "rolling" as const,
                                updatedAt: Date.now(),
                              };
                            }
                          } catch {
                            // fall through to partyVitals
                          }
                        }

                        if (!nextState) {
                          const seeded = partyVitals.map((v) => ({
                            ...combatantFromTokenVitals(
                              v,
                              typeof v.initBonus === "number"
                                ? v.initBonus
                                : v.tokenId === settings.linkedTokenId && character
                                ? character.initiative
                                : 0,
                              0
                            ),
                            hasRolled: false,
                          }));
                          nextState = {
                            active: true,
                            round: 1,
                            turnIndex: 0,
                            combatants: seeded,
                            reactionPrompt: null,
                            rollInitBannerAt: Date.now(),
                            ceremonyPhase: "rolling" as const,
                            updatedAt: Date.now(),
                          };
                        }

                        setCombatActive(true);
                        await publishCombatState(nextState, identity.transport);
                        if (identity.transport === "owlbear") {
                          await openCombatCutInModalInObr();
                        } else {
                          setStandaloneCeremony(true);
                        }
                      }
                    }}
                    className={[
                      "shrink-0 cursor-pointer rounded-[2px] px-3 py-1.5 text-xs font-bold transition-colors",
                      combatActive
                        ? "border border-[var(--vtt-bad)] bg-[var(--fvtt-crimson-deep)] text-[#fca5a5] hover:bg-[var(--fvtt-crimson)]"
                        : "bg-[var(--vtt-brass)] text-[var(--vtt-slate)] hover:bg-[var(--vtt-brass-hi)]",
                    ].join(" ")}
                  >
                    {combatActive ? "End Combat" : "Start Combat"}
                  </button>
                </div>
                )}

                <PartyPanel
                  vitalsList={partyVitals}
                  transport={identity.transport}
                  isGm={isGm}
                  myLinkedTokenId={settings.linkedTokenId}
                  onLinkSelectedToken={handleLinkSelectedToken}
                  onAddLocalMember={handleAddLocalMember}
                  onUpdateVitals={handleUpdateTokenVitals}
                  onUnlinkToken={handleUnlinkToken}
                  onBindAsMyToken={(tokenId) =>
                    handleUpdateSettings({ linkedTokenId: tokenId })
                  }
                />

                {/* Phase 3b: AoE Spell Targeting + Save DC Flow (unlocked for BOTH Players and GM!) */}
                <div className="mt-3" data-remote-aoe={remoteAoeActive ? "active" : "idle"}>
                  <SpellAoEResolver
                      key={aoeInitialSpellId ?? "aoe-default"}
                      defaultSaveDc={character?.spellSaveDc ?? 15}
                      partyVitals={partyVitals}
                      transport={identity.transport}
                      initialSpellId={aoeInitialSpellId}
                      playerId={identity.playerId}
                      playerName={identity.playerName}
                      isGm={isGm}
                      onApplyTokenVitals={(nextV) => void handleUpdateTokenVitals(nextV)}
                      onTriggerVfxRoll={(spell, _dmg, angleDeg, originRatio, targetRatio) => {
                        const key = `aoe-${spell.id}-${Date.now()}`;
                        const evt: SpellVfxEvent = {
                          id: key,
                          spellId: spell.id,
                          spellName: spell.name,
                          aoeShape: spell.aoeShape,
                          accentColor: spell.accentColor,
                          angleDeg,
                          originRatio,
                          targetRatio,
                          timestamp: Date.now(),
                        };
                        if (identity.transport === "owlbear") {
                          void broadcastSpellVfxEvent(evt);
                        } else {
                          setActiveVfx({ spell, key, angleDeg });
                          if (vfxTimerRef.current) clearTimeout(vfxTimerRef.current);
                          vfxTimerRef.current = setTimeout(
                            () => setActiveVfx((cur) => (cur?.key === key ? null : cur)),
                            1700
                          );
                        }
                      }}
                      onRollDamageFormula={async (spell, formula) => {
                        const { groups, flatModifier } = parseFormulaToPresetGroups(formula);
                        const tempPreset: ActionPreset = {
                          id: `aoe-dmg-${Date.now()}`,
                          name: spell.name,
                          category: "spell",
                          range: `${spell.aoeFeet} ft. ${spell.aoeShape}`,
                          hasHit: false,
                          hitBonus: 0,
                          groups,
                          flatModifier,
                          notes: `${spell.saveAbility ?? "DEX"} Save`,
                          spellLevel: spell.level > 0 ? spell.level : undefined,
                        };
                        const roll = {
                          ...buildDamageRoll(
                            tempPreset,
                            false,
                            settings.critRule,
                            getRollerIdentity(),
                            settings.buffs,
                            spell.level > 0 ? spell.level : undefined
                          ),
                          skipVfx: true,
                        };
                        await executeRoll(roll);
                        await waitForRollLanded(roll.id, identity.transport, settings.enable3D);
                        return roll.damageTotal ?? roll.grandTotal;
                      }}
                    />
                </div>

                {/* Phase 3c: Darkest Dungeon Trap Trigger */}
                {(identity.role === "GM" || identity.transport === "local") && (
                  <div className="mt-3 space-y-2 rounded-[2px] border border-[var(--vtt-bad)]/75 bg-[var(--vtt-surface)] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--vtt-ivory)]">
                          Trap Freeze-Frame
                        </div>
                        <div className="truncate text-[11px] text-[var(--vtt-muted)]">
                          Launch timing minigame for target token
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const heroes = partyVitals.filter((v) => !v.isEnemy);
                          const target =
                            heroes.find((v) => v.tokenId === trapTargetId) ??
                            heroes[0] ??
                            partyVitals[0];
                          const resolvedDex =
                            typeof target?.initBonus === "number"
                              ? target.initBonus
                              : target?.tokenId === settings.linkedTokenId && character
                              ? Math.floor(((character.abilityScores.DEX ?? 10) - 10) / 2)
                              : 0;
                          const chosenGame: TrapGameType =
                            trapGameType === "random"
                              ? TRAP_GAME_LIST[Math.floor(Math.random() * TRAP_GAME_LIST.length)]
                              : trapGameType;
                          const evt: TrapEvent = {
                            id: `trap_${Date.now()}`,
                            trapName: trapName.trim() || "Hidden Snare",
                            targetName: target?.name ?? character?.name ?? "Adventurer",
                            targetPlayerId: target?.linkedPlayerId,
                            tokenId: target?.tokenId,
                            dexBonus: resolvedDex,
                            dc: Math.max(5, Math.min(30, trapDc || 14)),
                            damageAmount: Math.max(0, trapDamage || 0),
                            gameType: chosenGame,
                            skillLabel: TRAP_GAME_META[chosenGame].skill,
                            phase: "briefing",
                            timestamp: Date.now(),
                          };
                          await broadcastTrapEvent(evt);
                          if (identity.transport === "owlbear") {
                            await openTrapModalInObr(evt);
                          } else {
                            window.open("/trap", "_blank", "noopener,noreferrer");
                          }
                        }}
                        className="shrink-0 cursor-pointer rounded-[2px] border border-[var(--vtt-bad)] bg-[#9E1B1B] px-2.5 py-1.5 text-xs font-bold uppercase text-[#F9F7F2] transition-colors hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-warn)]"
                      >
                        Spring Trap
                      </button>
                    </div>
                    <input
                      type="text"
                      aria-label="Trap name"
                      value={trapName}
                      onChange={(e) => setTrapName(e.target.value)}
                      placeholder="Trap name…"
                      className="w-full rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-[11px] font-semibold text-[var(--vtt-ivory)] placeholder:text-[var(--vtt-muted)] focus-visible:border-[var(--vtt-brass)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--vtt-brass)]"
                    />
                    <select
                      aria-label="Trap minigame type"
                      value={trapGameType}
                      onChange={(e) => setTrapGameType(e.target.value as TrapGameType | "random")}
                      className="w-full rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-[11px] font-semibold text-[var(--vtt-brass-hi)] focus-visible:border-[var(--vtt-brass)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--vtt-brass)]"
                    >
                      <option value="lockpick">Lockpick (Skyrim-style · Sleight of Hand)</option>
                      <option value="memory">Memory Runes (1–10 · Investigation)</option>
                      <option value="dino">Spike Runner (Dino Jump · Acrobatics)</option>
                      <option value="falling">Falling Trap (Dodge · DEX Save)</option>
                      <option value="mash">Button Struggle (Spam · Athletics)</option>
                      <option value="random">Random Minigame</option>
                    </select>
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="flex items-center justify-between rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-[11px] text-[var(--vtt-muted)] focus-within:border-[var(--vtt-brass)] focus-within:ring-1 focus-within:ring-[var(--vtt-brass)]">
                        <span>DC</span>
                        <input
                          type="number"
                          min={5}
                          max={30}
                          value={trapDc}
                          onChange={(e) => setTrapDc(parseInt(e.target.value, 10) || 10)}
                          aria-label="Trap DC"
                          className="w-10 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-brass-hi)] focus:outline-none"
                        />
                      </label>
                      <label className="flex items-center justify-between rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-[11px] text-[var(--vtt-muted)] focus-within:border-[var(--vtt-brass)] focus-within:ring-1 focus-within:ring-[var(--vtt-brass)]">
                        <span>Dmg</span>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={trapDamage}
                          onChange={(e) => setTrapDamage(Math.max(0, parseInt(e.target.value, 10) || 0))}
                          aria-label="Trap damage"
                          className="w-10 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-bad)] focus:outline-none"
                        />
                      </label>
                    </div>
                    {partyVitals.some((v) => !v.isEnemy) && (
                      <select
                        aria-label="Select trap target"
                        value={
                          trapTargetId ||
                          partyVitals.find((v) => !v.isEnemy)?.tokenId ||
                          ""
                        }
                        onChange={(e) => setTrapTargetId(e.target.value)}
                        className="w-full rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-[11px] font-semibold text-[var(--vtt-ivory)] focus-visible:border-[var(--vtt-brass)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--vtt-brass)]"
                      >
                        {partyVitals
                          .filter((v) => !v.isEnemy)
                          .map((h) => (
                            <option key={h.tokenId} value={h.tokenId}>
                              Target: {h.name} (DEX/Init {formatSigned(h.initBonus ?? 0)})
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                )}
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

      {/* Compact Floating Quick Roll Popover Drawer + Backdrop */}
      {quickOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={() => {
              setQuickOpen(false);
              quickTriggerRef.current?.focus();
            }}
            className="fixed inset-0 z-20 bg-black/50 backdrop-blur-[1px]"
          />
          <div
            ref={quickDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Quick Mixed Dice Pool"
            className="fixed inset-x-3 bottom-16 z-30 mx-auto max-w-md rounded-[2px] border border-[var(--vtt-brass)] bg-[var(--vtt-slate-elev)] p-3.5 shadow-2xl"
          >
            <button
              ref={quickCloseBtnRef}
              type="button"
              onClick={() => {
                setQuickOpen(false);
                quickTriggerRef.current?.focus();
              }}
              aria-label="Close Quick Roll"
              className="absolute right-3 top-3 cursor-pointer rounded-[2px] p-1 text-[var(--vtt-muted)] hover:bg-[var(--vtt-surface)] hover:text-[var(--vtt-ivory)]"
            >
              <X className="h-4 w-4" />
            </button>
            <QuickRollerPanel
              onRollQuick={(
                counts: Partial<Record<DieSides, number>>,
                mod: number,
                mode: HitMode
              ) => {
                void executeRoll(buildQuickPoolRoll(counts, mod, mode, getRollerIdentity()));
                setQuickOpen(false);
              }}
              onSavePoolAsPreset={(preset) => {
                handleSavePreset(preset);
                setQuickOpen(false);
                setActiveTab("presets");
              }}
            />
          </div>
        </>
      )}

      {/* Sticky Bottom Roll Mode Bar + Compact Quick Roll Icon */}
      <footer className="safe-px safe-pb fixed inset-x-0 bottom-0 z-20 border-t border-[var(--vtt-border)] bg-[var(--vtt-slate)]/95 pt-2 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Global roll mode"
            className="grid flex-1 grid-cols-3 gap-1 sm:max-w-xs"
          >
            {(
              [
                ["normal", "Normal"],
                ["adv", "Advantage"],
                ["disadv", "Disadv"],
              ] as [HitMode, string][]
            ).map(([m, label]) => {
              const active = settings.globalHitMode === m;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleUpdateSettings({ globalHitMode: m })}
                  className={[
                    "cursor-pointer rounded-[2px] border py-1.5 text-[11px] font-bold transition-colors",
                    active
                      ? m === "adv"
                        ? "border-[var(--vtt-good)] bg-[var(--vtt-good)]/20 text-[#86efac]"
                        : m === "disadv"
                        ? "border-[var(--vtt-bad)] bg-[var(--vtt-bad)]/20 text-[#fca5a5]"
                        : "border-[var(--vtt-brass)] bg-[var(--fvtt-crimson)] text-[var(--vtt-ivory)]"
                      : "border-[var(--vtt-border)] bg-[var(--vtt-surface)] text-[var(--vtt-muted)] hover:border-[var(--vtt-border-hi)] hover:text-[var(--vtt-ivory)]",
                  ].join(" ")}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[11px] text-[var(--vtt-muted)]">
            {activeBuffCount > 0 && (
              <span className="rounded-[2px] border border-[var(--vtt-brass)]/50 bg-[var(--vtt-brass)]/15 px-2 py-0.5 font-bold tabular-nums text-[var(--vtt-brass-hi)]">
                {activeBuffCount} buff{activeBuffCount > 1 ? "s" : ""}
              </span>
            )}

            {/* Compact Floating Quick Roll Icon Trigger */}
            <button
              ref={quickTriggerRef}
              type="button"
              onClick={() => setQuickOpen((v) => !v)}
              aria-expanded={quickOpen}
              aria-label="Open Quick Roll dice pool"
              title="Quick Mixed Dice Roll (Esc to close)"
              className={[
                "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[2px] border shadow-md transition-all",
                quickOpen
                  ? "border-[var(--vtt-brass-hi)] bg-[var(--vtt-brass)] text-[var(--vtt-slate)]"
                  : "border-[var(--vtt-brass)]/75 bg-gradient-to-b from-[var(--fvtt-crimson-bright)] to-[var(--fvtt-crimson-deep)] text-[var(--vtt-ivory)] hover:brightness-110",
              ].join(" ")}
            >
              <Dices className="h-4 w-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
