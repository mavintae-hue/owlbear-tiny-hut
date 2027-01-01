"use client";

import React, { useEffect, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Dices,
  Plus,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Trash2,
  X,
} from "lucide-react";
import {
  COMBAT_BROADCAST_CHANNEL,
  COMBAT_INIT_POPOVER_ID,
  COMBAT_STATE_META_KEY,
  getEnemyHpStatus,
  PRETTY_SORDID_ROUND_KEY,
} from "@/lib/constants";
import {
  advanceCombatTurn,
  closeCombatPopoversInObr,
  combatantFromTokenVitals,
  createEmptyCombatState,
  extractCharacterLayerCombatants,
  extractPrettySordidCombatants,
  LOCAL_COMBAT_BC,
  mergeCombatRollUpdate,
  panCameraToToken,
  publishCombatState,
  readLocalCombatState,
  saveLocalCombatState,
  sortCombatants,
  syncTurnToPrettySordid,
} from "@/lib/combatSync";
import { buildBatchInitiativeRoll } from "@/lib/diceEngine";
import {
  dispatchExternalRoll,
  recordSettledLocalRoll,
  waitForObrReady,
  waitForRollLanded,
} from "@/lib/obrSync";
import { subscribeObrTheme } from "@/lib/obrTheme";
import { playInitiativeSound, playRollSound } from "@/lib/sfx";
import { loadSettings } from "@/lib/storage";
import { extractVitalsFromItems } from "@/lib/tokenSync";
import { Combatant, CombatState } from "@/lib/types";

export default function CombatInitiativeBar() {
  const [state, setState] = useState<CombatState>(() => readLocalCombatState());
  const [isGm, setIsGm] = useState(false);
  const [myPlayerId, setMyPlayerId] = useState<string>("local");
  const [transport, setTransport] = useState<"owlbear" | "local">("local");
  const [collapsed, setCollapsed] = useState(false);
  const [monsterModalOpen, setMonsterModalOpen] = useState(false);
  const [newMonsterName, setNewMonsterName] = useState("");
  const [newMonsterBonus, setNewMonsterBonus] = useState<number>(2);
  const [newMonsterHp, setNewMonsterHp] = useState<number>(22);
  const [newMonsterAc, setNewMonsterAc] = useState<number>(13);
  const [rollingInitMap, setRollingInitMap] = useState<Record<string, number> | null>(null);
  const rollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const trackViewportRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<CombatState>(state);
  const lastRollWriteAtRef = useRef<number>(0);
  const [trackWidth, setTrackWidth] = useState<number>(560);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    return subscribeObrTheme();
  }, []);

  useEffect(() => {
    return () => {
      if (rollIntervalRef.current) clearInterval(rollIntervalRef.current);
    };
  }, []);

  useEffect(() => {
    const el = trackViewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === "number" && w > 0) setTrackWidth(w);
    });
    ro.observe(el);
    setTrackWidth(el.clientWidth || 560);
    return () => ro.disconnect();
  }, [state.combatants.length, collapsed]);

  // Dynamically expand/shrink OBR popover height when monster modifier drawer toggles
  useEffect(() => {
    if (transport !== "owlbear" || !OBR.isAvailable || !OBR.isReady) return;
    const targetH = collapsed ? 48 : monsterModalOpen ? 356 : 122;
    void OBR.popover.setHeight(COMBAT_INIT_POPOVER_ID, targetH).catch(() => {
      // ignore
    });
  }, [monsterModalOpen, collapsed, transport]);

  useEffect(() => {
    if (state.active && state.rollInitBannerAt) {
      playInitiativeSound();
    }
  }, [state.active, state.rollInitBannerAt]);

  useEffect(() => {
    let unsubMeta: (() => void) | null = null;
    let unsubBc: (() => void) | null = null;
    let unsubItems: (() => void) | null = null;
    let unsubSceneMeta: (() => void) | null = null;
    let cancelled = false;

    const syncFromSceneItems = (items: Awaited<ReturnType<typeof OBR.scene.items.getItems>>) => {
      setState((prev) => {
        // Never resurrect combat after "End Combat" just because Pretty Sordid tokens exist on the map
        if (!prev.active) return prev;
        // Briefly ignore stale Pretty Sordid counts right after Tiny Hut writes newly rolled initiatives
        const protectNewRolls = Date.now() - lastRollWriteAtRef.current < 2500;
        const ps = extractPrettySordidCombatants(items, prev.combatants);
        if (ps) {
          const prevById = new Map(prev.combatants.map((c) => [c.id, c]));
          const psNormalized = protectNewRolls
            ? ps.combatants.map((c) => {
                const existing = prevById.get(c.id);
                if (existing?.hasRolled) {
                  return {
                    ...c,
                    initiative: existing.initiative,
                    hasRolled: true,
                  };
                }
                return c;
              })
            : ps.combatants;
          const psIds = new Set(psNormalized.map((c) => c.id));
          // Preserve GM-added custom monsters and any existing combatants not yet tagged by Pretty Sordid
          const extras = prev.combatants.filter((c) => !c.tokenId || !psIds.has(c.id));
          const activeId = psNormalized[ps.turnIndex]?.id;
          const combined =
            extras.length > 0 || protectNewRolls
              ? sortCombatants([...psNormalized, ...extras])
              : psNormalized;
          const nextTurnIdx = activeId
            ? Math.max(0, combined.findIndex((c) => c.id === activeId))
            : ps.turnIndex;
          const sameOrderAndStats =
            nextTurnIdx === prev.turnIndex &&
            combined.length === prev.combatants.length &&
            combined.every((c, i) => {
              const p = prev.combatants[i];
              return (
                p &&
                p.id === c.id &&
                p.initiative === c.initiative &&
                p.hp === c.hp &&
                p.maxHp === c.maxHp &&
                p.tempHp === c.tempHp &&
                p.ac === c.ac &&
                p.hideHpNumbers === c.hideHpNumbers
              );
            });
          if (sameOrderAndStats) return prev;
          const merged: CombatState = {
            ...prev,
            active: true,
            combatants: combined,
            turnIndex: nextTurnIdx,
            updatedAt: Date.now(),
          };
          saveLocalCombatState(merged);
          return merged;
        }
        const vitals = extractVitalsFromItems(items);
        if (vitals.length === 0 && prev.combatants.length === 0) {
          const autoTokens = extractCharacterLayerCombatants(items);
          if (autoTokens.length > 0) {
            const autoState: CombatState = {
              ...prev,
              active: true,
              combatants: autoTokens,
              turnIndex: 0,
              updatedAt: Date.now(),
            };
            saveLocalCombatState(autoState);
            return autoState;
          }
          return prev;
        }
        if (prev.combatants.length === 0) {
          const autoTokens = vitals.map((v) => ({
            ...combatantFromTokenVitals(v, v.initBonus ?? 0, 0),
            hasRolled: false,
          }));
          const autoState: CombatState = {
            ...prev,
            active: true,
            combatants: autoTokens,
            turnIndex: 0,
            updatedAt: Date.now(),
          };
          saveLocalCombatState(autoState);
          return autoState;
        }
        if (vitals.length === 0) return prev;
        const byId = new Map(vitals.map((v) => [v.tokenId, v]));
        let changed = false;
        const updated = prev.combatants.map((c) => {
          const v = c.tokenId ? byId.get(c.tokenId) : undefined;
          if (!v) return c;
          const nextHideHp = c.isEnemy || Boolean(v.hiddenFromPlayers);
          if (
            v.hp === c.hp &&
            v.maxHp === c.maxHp &&
            v.tempHp === c.tempHp &&
            v.ac === c.ac &&
            nextHideHp === c.hideHpNumbers
          ) {
            return c;
          }
          changed = true;
          const healedFromDowned = c.hp <= 0 && v.hp > 0;
          return {
            ...c,
            hp: v.hp,
            maxHp: v.maxHp,
            tempHp: v.tempHp,
            ac: v.ac,
            hideHpNumbers: nextHideHp,
            deathSaves: healedFromDowned
              ? { successes: 0, failures: 0 }
              : c.deathSaves,
          };
        });
        if (!changed) return prev;
        const next = { ...prev, combatants: updated, updatedAt: Date.now() };
        saveLocalCombatState(next);
        return next;
      });
    };

    const init = async () => {
      const ready = await waitForObrReady(3500);
      if (cancelled) return;
      if (ready) {
        setTransport("owlbear");
        try {
          const [pid, role, meta, sceneMeta, items] = await Promise.all([
            OBR.player.getId(),
            OBR.player.getRole(),
            OBR.room.getMetadata(),
            OBR.scene.getMetadata(),
            OBR.scene.items.getItems(),
          ]);
          if (cancelled) return;
          setMyPlayerId(pid);
          setIsGm(role === "GM");
          const remote = (meta as Record<string, unknown>)[
            COMBAT_STATE_META_KEY
          ] as CombatState | undefined;
          const psRound = (sceneMeta as Record<string, unknown>)[
            PRETTY_SORDID_ROUND_KEY
          ];
          if (remote) {
            const withRound =
              typeof psRound === "number" && psRound > 0
                ? { ...remote, round: psRound }
                : remote;
            setState(withRound);
            saveLocalCombatState(withRound);
          } else if (typeof psRound === "number" && psRound > 0) {
            setState((prev) => ({ ...prev, round: psRound }));
          }
          syncFromSceneItems(items);
        } catch {
          // ignore
        }

        unsubItems = OBR.scene.items.onChange((items) => {
          syncFromSceneItems(items);
        });

        unsubSceneMeta = OBR.scene.onMetadataChange((sceneMeta) => {
          const psRound = (sceneMeta as Record<string, unknown>)[
            PRETTY_SORDID_ROUND_KEY
          ];
          if (typeof psRound === "number" && psRound > 0) {
            setState((prev) => {
              if (prev.round === psRound) return prev;
              const next = { ...prev, round: psRound };
              saveLocalCombatState(next);
              return next;
            });
          }
        });

        unsubMeta = OBR.room.onMetadataChange((meta) => {
          const remote = (meta as Record<string, unknown>)[
            COMBAT_STATE_META_KEY
          ] as CombatState | undefined;
          if (remote) {
            if (remote.combatants.some((c) => c.hasRolled)) {
              lastRollWriteAtRef.current = Date.now();
            }
            setState((prev) => {
              const merged = mergeCombatRollUpdate(prev, remote);
              saveLocalCombatState(merged);
              return merged;
            });
          }
        });

        unsubBc = OBR.broadcast.onMessage(COMBAT_BROADCAST_CHANNEL, (ev) => {
          const remote = ev.data as CombatState | undefined;
          if (remote) {
            if (remote.combatants.some((c) => c.hasRolled)) {
              lastRollWriteAtRef.current = Date.now();
            }
            setState((prev) => {
              const merged = mergeCombatRollUpdate(prev, remote);
              saveLocalCombatState(merged);
              return merged;
            });
          }
        });
      } else {
        setIsGm(true);
        const latestLocal = readLocalCombatState();
        setState(latestLocal);
        if (typeof BroadcastChannel !== "undefined") {
          try {
            localBc = new BroadcastChannel(LOCAL_COMBAT_BC);
            localBc.onmessage = (ev) => {
              const remote = ev.data as CombatState | undefined;
              if (remote) {
                setState((prev) => {
                  const merged = mergeCombatRollUpdate(prev, remote);
                  saveLocalCombatState(merged);
                  return merged;
                });
              }
            };
          } catch {
            // ignore
          }
        }
      }
    };

    let localBc: BroadcastChannel | null = null;
    void init();

    return () => {
      cancelled = true;
      localBc?.close();
      unsubMeta?.();
      unsubBc?.();
      unsubItems?.();
      unsubSceneMeta?.();
    };
  }, []);

  const updateState = async (next: CombatState, writePrettyCounts = false) => {
    setState(next);
    await publishCombatState(next, transport);
    if (transport === "owlbear") {
      await syncTurnToPrettySordid(
        next.combatants,
        next.turnIndex,
        next.round,
        writePrettyCounts
      );
    }
  };

  const handleDeathSavePip = (
    combatantId: string,
    kind: "successes" | "failures"
  ) => {
    const nextCombatants = state.combatants.map((c) => {
      if (c.id !== combatantId) return c;
      const cur = c.deathSaves[kind];
      const nextVal = cur >= 3 ? 0 : cur + 1;
      return { ...c, deathSaves: { ...c.deathSaves, [kind]: nextVal } };
    });
    void updateState({ ...state, combatants: nextCombatants });
  };

  const handleUpdateMonsterBonus = (combatantId: string, initBonus: number) => {
    const nextCombatants = state.combatants.map((c) =>
      c.id === combatantId ? { ...c, initBonus } : c
    );
    void updateState({ ...state, combatants: nextCombatants });
  };

  const handleRemoveMonster = (combatantId: string) => {
    const nextCombatants = state.combatants.filter((c) => c.id !== combatantId);
    const nextTurn = Math.min(state.turnIndex, Math.max(0, nextCombatants.length - 1));
    void updateState({ ...state, combatants: nextCombatants, turnIndex: nextTurn });
  };

  const handleAddMonster = () => {
    const trimmed = newMonsterName.trim();
    if (!trimmed) return;
    const added: Combatant = {
      id: `mon-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: trimmed,
      initiative: 0,
      initBonus: newMonsterBonus,
      hp: Math.max(1, newMonsterHp),
      maxHp: Math.max(1, newMonsterHp),
      tempHp: 0,
      ac: Math.max(1, newMonsterAc),
      isEnemy: true,
      hideHpNumbers: true,
      deathSaves: { successes: 0, failures: 0 },
      conditions: [],
      actionUsed: false,
      bonusUsed: false,
      reactionUsed: false,
    };
    setNewMonsterName("");
    void updateState({ ...state, combatants: [...state.combatants, added] });
  };

  const handleAnimatedMonsterRoll = async () => {
    const enemies = state.combatants.filter((c) => c.isEnemy);
    if (enemies.length === 0) {
      setMonsterModalOpen(false);
      return;
    }

    setMonsterModalOpen(false);
    playRollSound();

    // Precompute final rolls + throw 3D dice FIRST, then wait until dice stop before revealing!
    const finalRolls = new Map<string, number>();
    const monsterRollEntries: { name: string; d20: number; bonus: number; total: number }[] = [];
    for (const e of enemies) {
      const d20 = Math.floor(Math.random() * 20) + 1;
      const total = d20 + e.initBonus;
      finalRolls.set(e.id, total);
      monsterRollEntries.push({ name: e.name, d20, bonus: e.initBonus, total });
    }

    const gmSettings = loadSettings();
    const monsterPayload = buildBatchInitiativeRoll(
      monsterRollEntries,
      {
        playerId: myPlayerId,
        playerName: "GM · Enemies",
        playerColor: "#C82828",
        diceColor: gmSettings.diceColor || "#9b111e",
        diceTheme: gmSettings.diceTheme || "dragon",
        isSecret: false,
      },
      "Monster Initiatives"
    );

    if (rollIntervalRef.current) clearInterval(rollIntervalRef.current);
    const tumble = () => {
      const fake: Record<string, number> = {};
      for (const e of enemies) {
        fake[e.id] = Math.floor(Math.random() * 20) + 1 + e.initBonus;
      }
      setRollingInitMap(fake);
    };
    tumble();
    rollIntervalRef.current = setInterval(tumble, 75);

    await dispatchExternalRoll(monsterPayload, transport);
    await waitForRollLanded(monsterPayload.id, transport, gmSettings.enable3D);

    if (rollIntervalRef.current) {
      clearInterval(rollIntervalRef.current);
      rollIntervalRef.current = null;
    }
    setRollingInitMap(null);
    playInitiativeSound();
    if (transport === "local") {
      recordSettledLocalRoll(monsterPayload);
    }

    const latestState = stateRef.current;
    const updated = latestState.combatants.map((c) =>
      finalRolls.has(c.id)
        ? { ...c, initiative: finalRolls.get(c.id)!, hasRolled: true }
        : c
    );
    await updateState(
      {
        ...latestState,
        combatants: sortCombatants(updated),
        turnIndex: 0,
        updatedAt: Date.now(),
      },
      true
    );
  };

  if (collapsed) {
    return (
      <div className="flex justify-center pt-1">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="flex cursor-pointer items-center gap-2 rounded-[2px] border border-[#D9A441] bg-[#120E0D]/95 px-3 py-1.5 text-xs font-semibold tracking-wide text-[#F5ECD7] shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
        >
          <Swords className="h-3.5 w-3.5 text-[#D9A441]" />
          <span className="tabular-nums">RND {state.round}</span>
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const CARD_W = 62;
  const CARD_H = 78;
  const ACTIVE_W = 78;
  const ACTIVE_H = 92;
  const CARD_GAP = 6;
  const clampedTurnIdx =
    state.combatants.length > 0
      ? Math.max(0, Math.min(state.combatants.length - 1, state.turnIndex))
      : 0;
  const useCarousel = state.combatants.length > 7;
  const totalTrackPx =
    state.combatants.length > 0
      ? (state.combatants.length - 1) * (CARD_W + CARD_GAP) + ACTIVE_W
      : 0;
  const activeCenterPx = clampedTurnIdx * (CARD_W + CARD_GAP) + ACTIVE_W / 2;
  const maxScrollPx = Math.max(0, totalTrackPx - trackWidth + 16);
  const clampedScrollPx = Math.max(
    0,
    Math.min(maxScrollPx, activeCenterPx - trackWidth / 2)
  );

  const enemies = state.combatants.filter((c) => c.isEnemy);
  const localLinkedTokenId =
    typeof window !== "undefined" ? loadSettings().linkedTokenId : null;
  const isOwnedCombatant = (c: Combatant | undefined): boolean => {
    if (!c || c.isEnemy) return false;
    if (c.linkedPlayerId && c.linkedPlayerId === myPlayerId) return true;
    if (localLinkedTokenId && c.tokenId === localLinkedTokenId) return true;
    return false;
  };
  const activeCombatant = state.combatants[clampedTurnIdx];
  const isMyTurn = isOwnedCombatant(activeCombatant);

  return (
    <div className="flex w-full flex-col items-center px-2 pt-1 select-none">
      {/* Compact, Background-Free Floating BG3 Initiative Strip */}
      <div
        className={[
          "flex items-center justify-center gap-2 py-1 text-[#F5ECD7]",
          "w-full max-w-[900px]",
        ].join(" ")}
      >
        {/* Left Compact Crest Cluster: Sharp Iron Round Plaque + Dice/Collapse Controls */}
        <div className="flex shrink-0 flex-col items-center gap-1">
          <div
            className="flex h-11 w-12 flex-col items-center justify-center rounded-[2px] border-2 border-[#D9A441] bg-gradient-to-b from-[#261E1A] to-[#120E0D] text-center tabular-nums"
            style={{
              boxShadow:
                "0 4px 10px rgba(0,0,0,0.85), inset 0 1px 0 rgba(217,164,65,0.28)",
            }}
            title={`Combat Round ${state.round}`}
          >
            <span className="text-[9px] font-bold uppercase leading-none tracking-widest text-[#B5A48B]">
              Rnd
            </span>
            <span className="mt-0.5 text-sm font-black leading-none text-[#D9A441]">
              {String(state.round).padStart(2, "0")}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {isGm && (
              <button
                type="button"
                onClick={() => setMonsterModalOpen((v) => !v)}
                title="Configure & Roll Monster Initiatives"
                aria-label="Configure & Roll Monster Initiatives"
                aria-expanded={monsterModalOpen}
                className={[
                  "flex h-6 w-6 cursor-pointer items-center justify-center rounded-[2px] border shadow transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]",
                  monsterModalOpen
                    ? "border-[#D9A441] bg-[#D9A441] text-[#120E0D]"
                    : "border-[#D9A441]/75 bg-[#120E0D]/95 text-[#D9A441] hover:bg-[#261E1A]",
                ].join(" ")}
              >
                <Dices className={["h-3.5 w-3.5", rollingInitMap ? "animate-spin" : ""].join(" ")} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMonsterModalOpen(false);
                setCollapsed(true);
              }}
              title="Collapse tracker"
              aria-label="Collapse initiative tracker"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[2px] border border-[#3E2F25] bg-[#120E0D]/95 text-[#B5A48B] shadow transition-all hover:border-[#D9A441]/60 hover:text-[#F5ECD7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Portrait Track: Tight centered when it fits, horizontally scrollable when narrower than viewport */}
        <div
          ref={trackViewportRef}
          className={
            useCarousel
              ? "relative min-w-[140px] flex-1 overflow-hidden"
              : "relative flex min-w-0 items-center justify-start overflow-x-auto overflow-y-visible px-1 sm:justify-center"
          }
          style={
            useCarousel
              ? {
                  height: 108,
                  maskImage:
                    "linear-gradient(to right, black 0%, black calc(100% - 20px), transparent 100%)",
                  WebkitMaskImage:
                    "linear-gradient(to right, black 0%, black calc(100% - 20px), transparent 100%)",
                }
              : { height: 108, scrollbarWidth: "none" }
          }
        >
          {state.combatants.length === 0 ? (
            <div className="flex h-full items-center justify-center gap-2 rounded-[2px] border border-[#3E2F25] bg-[#120E0D]/90 px-4 text-xs text-[#B5A48B] shadow-lg">
              <span>No Character tokens found on this map</span>
              {isGm && transport === "owlbear" && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const items = await OBR.scene.items.getItems();
                      const ps = extractPrettySordidCombatants(items);
                      const list =
                        ps && ps.combatants.length > 0
                          ? ps.combatants
                          : extractCharacterLayerCombatants(items);
                      if (list.length > 0) {
                        await updateState(
                          {
                            ...state,
                            active: true,
                            combatants: list,
                            turnIndex: ps?.turnIndex ?? 0,
                          },
                          true
                        );
                      }
                    } catch {
                      // ignore
                    }
                  }}
                  className="shrink-0 cursor-pointer rounded-[2px] border border-[#D9A441] bg-[#261E1A] px-2.5 py-1 text-[11px] font-bold text-[#D9A441] hover:bg-[#D9A441] hover:text-[#120E0D]"
                >
                  Refresh
                </button>
              )}
            </div>
          ) : (
            <div
              className={
                useCarousel
                  ? "absolute inset-y-0 left-1 flex items-center pt-2 will-change-transform"
                  : "flex items-center pt-2"
              }
              style={
                useCarousel
                  ? {
                      gap: CARD_GAP,
                      transform: `translate3d(${-clampedScrollPx}px, 0, 0)`,
                      transition: "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }
                  : { gap: CARD_GAP }
              }
            >
              {state.combatants.map((c, idx) => {
                const isActive = idx === clampedTurnIdx;
                const isDowned = c.hp <= 0;
                const enemyStatus = getEnemyHpStatus(c.hp, c.maxHp);
                const pct = c.maxHp > 0 ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : 0;
                const tempPct =
                  c.tempHp > 0 && c.maxHp > 0
                    ? Math.max(12, Math.min(100, (c.tempHp / c.maxHp) * 100))
                    : 0;
                const barColor = isDowned
                  ? "#9E1B1B"
                  : pct <= 25
                  ? "#9E1B1B"
                  : pct <= 50
                  ? "#B87A2E"
                  : "#4D6B45";
                const hideNumbers = (c.isEnemy || Boolean(c.hideHpNumbers)) && !isGm;
                const frameBorder = isActive
                  ? "#D9A441"
                  : isDowned
                  ? "#9E1B1B"
                  : c.isEnemy
                  ? "rgba(158, 27, 27, 0.85)"
                  : "rgba(107, 82, 62, 0.85)";

                return (
                  <div
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void panCameraToToken(c.tokenId)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        void panCameraToToken(c.tokenId);
                      }
                    }}
                    title={`${c.name} — Init ${c.initiative} · AC ${c.ac} (Click to pan camera)`}
                    className="relative shrink-0 cursor-pointer overflow-visible rounded-[2px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
                    style={{
                      width: isActive ? ACTIVE_W : CARD_W,
                      height: isActive ? ACTIVE_H : CARD_H,
                      transition:
                        "width 360ms cubic-bezier(0.22,1,0.36,1), height 360ms cubic-bezier(0.22,1,0.36,1), transform 360ms cubic-bezier(0.22,1,0.36,1), box-shadow 360ms ease, opacity 320ms ease",
                      transform: isActive ? "scale(1.03)" : "scale(0.96)",
                      opacity: isActive ? 1 : 0.84,
                      zIndex: isActive ? 10 : 1,
                    }}
                  >
                    {/* Top Golden Active Turn Diamond Pointer (BG3 signature) */}
                    {isActive && (
                      <div
                        className="absolute -top-2 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rotate-45 z-20"
                        style={{
                          background: "#E6C880",
                          boxShadow: "0 0 8px rgba(230, 200, 128, 0.9)",
                          border: "1px solid #14181C",
                        }}
                      />
                    )}

                    {/* Full-Bleed Rectangular Portrait Frame */}
                    <div
                      className="relative w-full h-full rounded-[2px] overflow-hidden"
                      style={{
                        background: c.isEnemy
                          ? "linear-gradient(180deg, #321315 0%, #120E0D 100%)"
                          : "linear-gradient(180deg, #261E1A 0%, #120E0D 100%)",
                        border: isActive ? `2px solid ${frameBorder}` : `1.5px solid ${frameBorder}`,
                        boxShadow: isActive
                          ? "0 0 14px rgba(217, 164, 65, 0.45), 0 4px 12px rgba(0,0,0,0.85)"
                          : "0 3px 8px rgba(0,0,0,0.65)",
                      }}
                    >
                      {/* Full Portrait Artwork */}
                      {c.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.imageUrl}
                          alt={c.name}
                          className="absolute inset-0 w-full h-full object-cover object-top"
                          style={{
                            filter: isDowned ? "grayscale(1) brightness(0.55)" : "none",
                          }}
                        />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center font-bold text-lg tracking-wider" style={{ color: "rgba(240,234,224,0.85)" }}>
                          {isDowned ? (
                            <Skull className="w-7 h-7" style={{ color: "#C93B3B" }} />
                          ) : (
                            c.name.slice(0, 2).toUpperCase()
                          )}
                        </div>
                      )}

                      {/* Subtle Dark Bottom & Top Readability Scrim */}
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          background:
                            "linear-gradient(180deg, rgba(10,12,16,0.52) 0%, rgba(10,12,16,0.02) 32%, rgba(10,12,16,0.22) 58%, rgba(10,12,16,0.92) 100%)",
                        }}
                      />

                      {/* Top-Left: Initiative Pill (shows tumbling roll animation when rolling monsters) */}
                      <span
                        className={[
                          "absolute top-1 left-1 rounded px-1 py-0.5 text-[10px] font-bold leading-none tabular-nums transition-transform",
                          rollingInitMap && rollingInitMap[c.id] !== undefined
                            ? "scale-125 animate-pulse bg-[#D9A441] text-[#120E0D] ring-2 ring-[#F5ECD7]"
                            : "",
                        ].join(" ")}
                        style={
                          rollingInitMap && rollingInitMap[c.id] !== undefined
                            ? undefined
                            : {
                                background: isActive ? "rgba(230, 200, 128, 0.94)" : "rgba(15, 18, 24, 0.84)",
                                color: isActive ? "#14181C" : "#E6C880",
                                border: "1px solid rgba(230, 200, 128, 0.45)",
                              }
                        }
                      >
                        {rollingInitMap && rollingInitMap[c.id] !== undefined
                          ? rollingInitMap[c.id]
                          : c.initiative}
                      </span>

                      {/* Top-Right: AC Shield Badge OVER the portrait (hidden on enemies/hidden NPCs for players) */}
                      {!hideNumbers && (
                        <span
                          className="absolute top-1 right-1 px-1 py-0.5 rounded inline-flex items-center gap-0.5 text-[10px] font-bold leading-none tabular-nums"
                          style={{
                            background: "rgba(15, 18, 24, 0.86)",
                            color: "#F5ECD7",
                            border: "1px solid rgba(200, 162, 90, 0.55)",
                          }}
                        >
                          <Shield className="w-2.5 h-2.5 shrink-0" style={{ color: "#E6C880" }} />
                          {c.ac}
                        </span>
                      )}

                      {/* Concentration Badge */}
                      {c.concentrationSpell && (
                        <span
                          className="absolute top-6 right-1 flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-bold leading-none"
                          style={{ background: "rgba(63, 167, 163, 0.92)", color: "#0B1115" }}
                          title={`Concentrating: ${c.concentrationSpell}`}
                        >
                          <Sparkles className="h-2.5 w-2.5" />C
                        </span>
                      )}

                      {/* Condition Tag */}
                      {c.conditions.length > 0 && (
                        <span
                          className="absolute top-6 left-1 rounded border border-[#D9822B] bg-[#120E0D]/90 px-1 py-0.5 text-[10px] font-bold leading-none text-[#F5ECD7]"
                          title={c.conditions
                            .map((t) =>
                              t.roundsRemaining !== null
                                ? `${t.name} (${t.roundsRemaining}r)`
                                : t.name
                            )
                            .join(", ")}
                        >
                          {c.conditions[0].name.slice(0, 3)}
                          {c.conditions[0].roundsRemaining !== null
                            ? c.conditions[0].roundsRemaining
                            : ""}
                          {c.conditions.length > 1 ? ` +${c.conditions.length - 1}` : ""}
                        </span>
                      )}

                      {/* Bottom Overlay: Name + Temp HP + HP Bar right over the icon */}
                      <div className="absolute inset-x-0 bottom-0 px-1 pb-1 pt-2 flex flex-col gap-0.5">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="font-bold truncate leading-tight"
                            style={{
                              fontSize: isActive ? 11 : 10,
                              color: isActive ? "#FFF7E2" : "#F0EAE0",
                              textShadow: "0 1px 3px rgba(0,0,0,0.95)",
                            }}
                          >
                            {c.name}
                          </span>
                          {!hideNumbers && c.tempHp > 0 && (
                            <span
                              className="shrink-0 px-1 rounded text-[9px] font-bold leading-tight tabular-nums"
                              style={{
                                background: "rgba(14, 165, 233, 0.9)",
                                color: "#082032",
                              }}
                              title={`Temp HP: +${c.tempHp}`}
                            >
                              +{c.tempHp}
                            </span>
                          )}
                        </div>

                        {isDowned ? (
                          <div
                            className="flex items-center justify-between px-0.5 py-0.5 rounded"
                            style={{ background: "rgba(14, 16, 20, 0.88)" }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={!isGm && !isOwnedCombatant(c)}
                              onClick={() => handleDeathSavePip(c.id, "successes")}
                              title={
                                isGm || isOwnedCombatant(c)
                                  ? "Cycle Death Save Successes"
                                  : "Death Save Successes"
                              }
                              className="flex items-center gap-0.5 cursor-pointer disabled:cursor-default"
                            >
                              {[0, 1, 2].map((i) => (
                                <span
                                  key={i}
                                  className="w-2 h-2 rounded-full inline-block"
                                  style={{
                                    background: i < c.deathSaves.successes ? "#3CA370" : "transparent",
                                    border: "1px solid #3CA370",
                                  }}
                                />
                              ))}
                            </button>
                            <button
                              type="button"
                              disabled={!isGm && !isOwnedCombatant(c)}
                              onClick={() => handleDeathSavePip(c.id, "failures")}
                              title={
                                isGm || isOwnedCombatant(c)
                                  ? "Cycle Death Save Failures"
                                  : "Death Save Failures"
                              }
                              className="flex items-center gap-0.5 cursor-pointer disabled:cursor-default"
                            >
                              {[0, 1, 2].map((i) => (
                                <span
                                  key={i}
                                  className="w-2 h-2 rounded-full inline-block"
                                  style={{
                                    background: i < c.deathSaves.failures ? "#C93B3B" : "transparent",
                                    border: "1px solid #C93B3B",
                                  }}
                                />
                              ))}
                            </button>
                          </div>
                        ) : (
                          <div
                            role="progressbar"
                            aria-label={`${c.name} HP`}
                            aria-valuenow={hideNumbers ? undefined : c.hp}
                            aria-valuemin={0}
                            aria-valuemax={hideNumbers ? undefined : c.maxHp}
                            aria-valuetext={hideNumbers ? enemyStatus : `${c.hp}/${c.maxHp}`}
                            className="relative h-3.5 w-full overflow-hidden rounded-[1px] border border-[#3E2F25] bg-[#120E0D]/95"
                          >
                            {/* HP Fill */}
                            <div
                              className="h-full transition-all duration-300"
                              style={{ width: `${pct}%`, background: barColor }}
                            />
                            {/* Temp HP Muted Steel Top Stripe */}
                            {tempPct > 0 && !hideNumbers && (
                              <div
                                className="absolute top-0 left-0 h-[2px]"
                                style={{ width: `${tempPct}%`, background: "#D9A441" }}
                              />
                            )}
                            {/* Centered HP Value Over Bar */}
                            <span
                              className="absolute inset-0 flex items-center justify-center text-[10px] font-bold tabular-nums leading-none"
                              style={{
                                color: "#FFFFFF",
                                textShadow: "0 1px 2px rgba(0,0,0,0.98)",
                              }}
                            >
                              {hideNumbers ? enemyStatus : `${c.hp}/${c.maxHp}`}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Compact Crest Cluster: GM sees Prev/Next/End; Player sees Next only on their turn */}
        {(isGm || isMyTurn) && (
          <div className="flex shrink-0 flex-col items-center gap-1">
            <div className="flex items-center gap-1">
              {isGm && (
                <button
                  type="button"
                  onClick={() => void updateState(advanceCombatTurn(state, -1))}
                  title="Previous Turn"
                  aria-label="Previous Turn"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[2px] border border-[#3E2F25] bg-[#120E0D]/95 text-[#F5ECD7] shadow transition-all hover:border-[#D9A441]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void updateState(advanceCombatTurn(state, 1))}
                title={isGm ? "Next Turn" : "End My Turn"}
                aria-label={isGm ? "Next Turn" : "End My Turn"}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[2px] border-2 border-[#D9A441] bg-gradient-to-b from-[#D9A441] to-[#9E7328] text-[#120E0D] shadow transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5ECD7]"
              >
                <ChevronRight className="h-5 w-5 stroke-[2.5]" />
              </button>
            </div>
            {isGm && (
              <button
                type="button"
                onClick={async () => {
                  await updateState(createEmptyCombatState());
                  await closeCombatPopoversInObr();
                }}
                title="End Combat"
                className="cursor-pointer rounded-[2px] border border-[#9E1B1B] bg-[#120E0D]/95 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FCA5A5] shadow transition-colors hover:bg-[#9E1B1B]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
              >
                End
              </button>
            )}
          </div>
        )}
      </div>

      {/* GM Monster Initiative Modifier List & Animated Roll Drawer */}
      {isGm && monsterModalOpen && (
        <div className="mt-1.5 w-full max-w-[540px] rounded-[2px] border border-[#D9A441]/70 bg-[#120E0D]/96 p-3 text-xs text-[#F5ECD7] shadow-2xl">
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#3E2F25] pb-1.5">
            <div className="flex items-center gap-1.5 font-display text-xs font-bold text-[#D9A441]">
              <Dices className="h-3.5 w-3.5" />
              <span>Monster Initiative Roller ({enemies.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setMonsterModalOpen(false)}
              aria-label="Close monster initiative setup"
              className="cursor-pointer rounded p-1 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#F5ECD7]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="max-h-[112px] space-y-1 overflow-y-auto pr-1">
            {enemies.length === 0 ? (
              <p className="py-2 text-center text-[11px] text-[#B5A48B]">
                No enemies in combat yet — add one below or link an enemy token.
              </p>
            ) : (
              enemies.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-2 py-1 tabular-nums"
                >
                  <span className="min-w-0 flex-1 truncate font-semibold text-[#F5ECD7]">
                    {m.name}
                  </span>
                  <label className="flex items-center gap-1 text-[11px] text-[#B5A48B]">
                    <span>Mod</span>
                    <input
                      type="number"
                      min={-5}
                      max={15}
                      value={m.initBonus}
                      onChange={(e) =>
                        handleUpdateMonsterBonus(m.id, parseInt(e.target.value, 10) || 0)
                      }
                      aria-label={`${m.name} initiative modifier`}
                      className="w-11 rounded border border-[#3E2F25] bg-[#120E0D] px-1 py-0.5 text-center font-bold text-[#D9A441] focus:border-[#D9A441] focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => handleRemoveMonster(m.id)}
                    aria-label={`Remove ${m.name}`}
                    className="cursor-pointer rounded p-1 text-[#B5A48B] hover:bg-[#9E1B1B]/30 hover:text-[#FCA5A5]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Quick Add Monster Row */}
          <div className="mt-2 flex items-center gap-1.5 border-t border-[#3E2F25] pt-2">
            <input
              type="text"
              placeholder="Add monster (e.g. Goblin)"
              value={newMonsterName}
              onChange={(e) => setNewMonsterName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAddMonster();
              }}
              className="min-w-0 flex-1 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-2 py-1 text-xs text-[#F5ECD7] placeholder-[#B5A48B]/60 focus:border-[#D9A441] focus:outline-none"
            />
            <label className="flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1 text-[11px] text-[#B5A48B]">
              <span>Init</span>
              <input
                type="number"
                value={newMonsterBonus}
                onChange={(e) => setNewMonsterBonus(parseInt(e.target.value, 10) || 0)}
                className="w-9 bg-transparent text-center font-bold tabular-nums text-[#D9A441] focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1 text-[11px] text-[#B5A48B]">
              <span>HP</span>
              <input
                type="number"
                min={1}
                value={newMonsterHp}
                onChange={(e) => setNewMonsterHp(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-10 bg-transparent text-center font-bold tabular-nums text-[#F5ECD7] focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1 text-[11px] text-[#B5A48B]">
              <span>AC</span>
              <input
                type="number"
                min={1}
                value={newMonsterAc}
                onChange={(e) => setNewMonsterAc(Math.max(1, parseInt(e.target.value, 10) || 10))}
                className="w-9 bg-transparent text-center font-bold tabular-nums text-[#F5ECD7] focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={handleAddMonster}
              aria-label="Add monster"
              className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#D9A441]/60 bg-[#261E1A] px-2 py-1 text-xs font-bold text-[#D9A441] hover:bg-[#D9A441]/20"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={enemies.length === 0}
            onClick={handleAnimatedMonsterRoll}
            className="mt-2.5 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[2px] bg-[#D9A441] py-1.5 text-xs font-black uppercase tracking-wider text-[#120E0D] hover:bg-[#E7B657] disabled:opacity-45"
          >
            <Dices className="h-3.5 w-3.5" />
            <span>Roll All Monster Initiatives</span>
          </button>
        </div>
      )}
    </div>
  );
}
