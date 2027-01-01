"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { Dices, Plus, Shield, Skull, Swords, Trash2, X, Zap } from "lucide-react";
import {
  COMBAT_BROADCAST_CHANNEL,
  COMBAT_STATE_META_KEY,
  ROLL_BROADCAST_CHANNEL,
  ROLL_LANDED_CHANNEL,
} from "@/lib/constants";
import DiceArenaView from "./DiceArenaView";
import {
  closeCombatCutInModalInObr,
  mergeCombatRollUpdate,
  openCombatPopoversInObr,
  publishCombatState,
  readLocalCombatState,
  saveLocalCombatState,
  sortCombatants,
  syncTurnToPrettySordid,
} from "@/lib/combatSync";
import { buildBatchInitiativeRoll, formatSigned } from "@/lib/diceEngine";
import { loadSavedBanner, loadSavedPortrait } from "@/lib/imageUtils";
import {
  dispatchExternalRoll,
  recordSettledLocalRoll,
  waitForObrReady,
  waitForRollLanded,
} from "@/lib/obrSync";
import { playInitiativeSound, playLandSound, playRollSound } from "@/lib/sfx";
import { loadCharacter, loadSettings } from "@/lib/storage";
import { Combatant, CombatState, RollPayload } from "@/lib/types";

export interface CombatCutInPayload {
  id: string;
  characterName: string;
  imageUrl?: string;
  subtitle?: string;
}

interface CombatCutInOverlayProps {
  onCompleteLocal?: () => void;
}

type Stage = "cutin" | "rolling" | "gm-monsters" | "monsters" | "locked" | "flyup";

/**
 * Full 5-Beat Combat Start Ceremony:
 * 1. Persona 5 / Guilty Gear narrow horizontal anime cut-in banner (local player's eyes / GM party lead)
 * 2. Interactive center-screen player initiative roll (players roll first, live high->low sort)
 * 3a. GM Monster Setup & Modify gate (select/exclude, edit Init bonus, add/remove monsters before rolling)
 * 3b. Staggered monster auto-rolls (~320ms apart), sliding each monster into its sorted slot
 * 4. "ROUND 1 — TURN ORDER LOCKED" hold (1.2s) -> fly up into the compact transparent top BG3 Initiative Bar
 */
export default function CombatCutInOverlay({ onCompleteLocal }: CombatCutInOverlayProps) {
  const [state, setState] = useState<CombatState>(() => readLocalCombatState());
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [stage, setStage] = useState<Stage>("cutin");
  const [transport, setTransport] = useState<"owlbear" | "local">("local");
  const [myPlayerId, setMyPlayerId] = useState<string>("local");
  const [myPlayerColor, setMyPlayerColor] = useState<string>("#D9A441");
  const [isGm, setIsGm] = useState<boolean>(true);
  const [tumblingIds, setTumblingIds] = useState<Record<string, number>>({});
  const [recentInsertedId, setRecentInsertedId] = useState<string | null>(null);
  const [ownedTokenIds, setOwnedTokenIds] = useState<Set<string>>(() => new Set());
  const [heroInitOverrides, setHeroInitOverrides] = useState<Record<string, number>>({});
  const [excludedMonsterIds, setExcludedMonsterIds] = useState<Set<string>>(() => new Set());
  const [newMonName, setNewMonName] = useState("");
  const [newMonBonus, setNewMonBonus] = useState<number>(2);
  const [newMonHp, setNewMonHp] = useState<number>(22);
  const [newMonAc, setNewMonAc] = useState<number>(13);
  const [activeDiceRoll, setActiveDiceRoll] = useState<RollPayload | null>(null);
  const diceLandResolverRef = useRef<((landed: RollPayload) => void) | null>(null);
  const diceClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stateRef = useRef<CombatState>(state);
  const rollCtaRef = useRef<HTMLButtonElement | null>(null);
  const gmMonsterPhaseSentRef = useRef<boolean>(false);
  const monsterSequenceStartedRef = useRef<boolean>(false);
  const lockSequenceStartedRef = useRef<boolean>(false);
  const completionSentRef = useRef<boolean>(false);
  const inFlightRollRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const activeBannerAtRef = useRef<number | undefined>(state.rollInitBannerAt);
  const remoteReceivedRef = useRef<boolean>(false);
  const flyUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (flyUpTimerRef.current) clearTimeout(flyUpTimerRef.current);
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
      if (diceClearTimerRef.current) clearTimeout(diceClearTimerRef.current);
    };
  }, []);

  const handleCeremonyDiceLanded = useCallback(
    (landed: RollPayload) => {
      if (transport === "owlbear" && OBR.isAvailable && OBR.isReady) {
        void OBR.broadcast
          .sendMessage(ROLL_LANDED_CHANNEL, landed, { destination: "LOCAL" })
          .catch(() => {});
      }
      const resolver = diceLandResolverRef.current;
      if (resolver) {
        diceLandResolverRef.current = null;
        resolver(landed);
      }
      if (diceClearTimerRef.current) clearTimeout(diceClearTimerRef.current);
      diceClearTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setActiveDiceRoll((cur) => (cur?.id === landed.id ? null : cur));
        }
      }, 950);
    },
    [transport]
  );

  // Roll actual 3D dice directly inside the ceremony modal and resolve strictly after landing
  const rollCeremonyDice = useCallback(
    async (rawPayload: RollPayload, enable3D: boolean): Promise<void> => {
      const payload: RollPayload = { ...rawPayload, inCeremony: true };

      if (!enable3D) {
        await dispatchExternalRoll(payload, transport);
        await waitForRollLanded(payload.id, transport, false);
        if (transport === "local") {
          recordSettledLocalRoll(payload);
        } else if (OBR.isAvailable && OBR.isReady) {
          void OBR.broadcast
            .sendMessage(ROLL_LANDED_CHANNEL, payload, { destination: "LOCAL" })
            .catch(() => {});
        }
        return;
      }

      // Start listening BEFORE broadcasting so we never miss a fast landing
      const landedPromise = new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(safety);
          diceLandResolverRef.current = null;
          resolve();
        };
        const safety = setTimeout(done, 4600);
        diceLandResolverRef.current = () => done();
      });

      if (diceClearTimerRef.current) clearTimeout(diceClearTimerRef.current);
      setActiveDiceRoll(payload);
      await dispatchExternalRoll(payload, transport);
      await landedPromise;

      // Brief hold so players can see the landed 3D dice face before it registers
      await new Promise((res) => setTimeout(res, 650));

      if (transport === "local") {
        recordSettledLocalRoll(payload);
      }
    },
    [transport]
  );

  useEffect(() => {
    if (state.rollInitBannerAt !== activeBannerAtRef.current) {
      activeBannerAtRef.current = state.rollInitBannerAt;
      gmMonsterPhaseSentRef.current = false;
      monsterSequenceStartedRef.current = false;
      lockSequenceStartedRef.current = false;
      completionSentRef.current = false;
      inFlightRollRef.current = false;
    }
    if (state.active && state.ceremonyPhase && state.ceremonyPhase !== "done") {
      completionSentRef.current = false;
    }
    stateRef.current = state;
  }, [state]);

  // Connect to OBR room metadata + combat broadcasts
  useEffect(() => {
    let unsubMeta: (() => void) | null = null;
    let unsubBc: (() => void) | null = null;
    let unsubRollBc: (() => void) | null = null;
    let cancelled = false;

    const init = async () => {
      const ready = await waitForObrReady(3000);
      if (cancelled) return;
      if (ready) {
        setTransport("owlbear");
        try {
          const [pid, pColor, role, meta, sceneItems] = await Promise.all([
            OBR.player.getId(),
            OBR.player.getColor().catch(() => "#D9A441"),
            OBR.player.getRole(),
            OBR.room.getMetadata(),
            OBR.scene.items.getItems().catch(() => []),
          ]);
          if (cancelled) return;
          setMyPlayerId(pid);
          setMyPlayerColor(pColor || "#D9A441");
          setIsGm(role === "GM");
          const owned = new Set<string>();
          for (const item of sceneItems) {
            if (item.createdUserId === pid) owned.add(item.id);
          }
          setOwnedTokenIds(owned);

          const remote = (meta as Record<string, unknown>)[
            COMBAT_STATE_META_KEY
          ] as CombatState | undefined;
          if (remote) {
            remoteReceivedRef.current = true;
            const merged = mergeCombatRollUpdate(stateRef.current, remote);
            setState(merged);
            saveLocalCombatState(merged);
            setHydrated(true);
          }
        } catch {
          // wait for broadcast
        }

        unsubMeta = OBR.room.onMetadataChange((meta) => {
          const remote = (meta as Record<string, unknown>)[
            COMBAT_STATE_META_KEY
          ] as CombatState | undefined;
          if (remote) {
            remoteReceivedRef.current = true;
            const merged = mergeCombatRollUpdate(stateRef.current, remote);
            setState(merged);
            saveLocalCombatState(merged);
            setHydrated(true);
          }
        });

        unsubBc = OBR.broadcast.onMessage(COMBAT_BROADCAST_CHANNEL, (ev) => {
          const remote = ev.data as CombatState | undefined;
          if (remote) {
            remoteReceivedRef.current = true;
            const merged = mergeCombatRollUpdate(stateRef.current, remote);
            setState(merged);
            saveLocalCombatState(merged);
            setHydrated(true);
          }
        });

        unsubRollBc = OBR.broadcast.onMessage(ROLL_BROADCAST_CHANNEL, (ev) => {
          const incomingRoll = ev.data as RollPayload | undefined;
          if (incomingRoll?.inCeremony && incomingRoll.id) {
            setActiveDiceRoll((cur) => (cur?.id === incomingRoll.id ? cur : incomingRoll));
          }
        });
      } else {
        setHydrated(true);
      }
    };

    void init();
    return () => {
      cancelled = true;
      unsubMeta?.();
      unsubBc?.();
      unsubRollBc?.();
    };
  }, []);

  // Beat 1: Persona 5 / Guilty Gear Anime Cut-In -> transitions into Center Ceremony after 2.35s
  useEffect(() => {
    playInitiativeSound();
    const t = setTimeout(() => {
      setStage((cur) => (cur === "cutin" ? "rolling" : cur));
    }, 2350);
    return () => clearTimeout(t);
  }, []);

  const broadcastAndSave = useCallback(
    async (next: CombatState, writePrettyCounts = false, persistRoomMeta = true) => {
      stateRef.current = next;
      setState(next);
      if (persistRoomMeta) {
        await publishCombatState(next, transport);
      } else {
        saveLocalCombatState(next);
        if (transport === "owlbear" && OBR.isAvailable && OBR.isReady) {
          try {
            await OBR.broadcast.sendMessage(COMBAT_BROADCAST_CHANNEL, next, {
              destination: "ALL",
            });
          } catch {
            // ignore
          }
        }
      }
      if (writePrettyCounts && transport === "owlbear") {
        await syncTurnToPrettySordid(
          next.combatants,
          next.turnIndex,
          next.round,
          true
        );
      }
    },
    [transport]
  );

  // Beat 4: Hold 1.2s on "TURN ORDER LOCKED" -> Fly up to Top BG3 Initiative Bar
  const triggerLockAndFlyUp = useCallback(
    (finalState: CombatState) => {
      if (lockSequenceStartedRef.current) return;
      lockSequenceStartedRef.current = true;
      setStage("locked");
      playInitiativeSound();

      if (flyUpTimerRef.current) clearTimeout(flyUpTimerRef.current);
      flyUpTimerRef.current = setTimeout(() => {
        setStage("flyup");
      }, 1200);

      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
      finishTimerRef.current = setTimeout(async () => {
        completionSentRef.current = true;
        const doneState: CombatState = {
          ...finalState,
          round: 1,
          turnIndex: 0,
          ceremonyPhase: "done",
          updatedAt: Date.now(),
        };
        if (isGm || transport === "local") {
          await broadcastAndSave(doneState, true, true);
        }
        if (transport === "owlbear") {
          await openCombatPopoversInObr();
          await closeCombatCutInModalInObr();
        } else {
          onCompleteLocal?.();
        }
      }, 1720);
    },
    [broadcastAndSave, isGm, onCompleteLocal, transport]
  );

  // Beat 3: Staggered individual monster rolls (~320ms apart), inserting each into sorted high->low
  const runStaggeredMonsterRolls = useCallback(
    async (baseState: CombatState) => {
      if (monsterSequenceStartedRef.current) return;
      monsterSequenceStartedRef.current = true;
      setStage("monsters");

      const unrolledMonsters = baseState.combatants.filter(
        (c) => c.isEnemy && !c.hasRolled
      );

      if (unrolledMonsters.length === 0) {
        const lockedNoMon: CombatState = {
          ...baseState,
          round: 1,
          turnIndex: 0,
          ceremonyPhase: "locked",
          updatedAt: Date.now(),
        };
        await broadcastAndSave(lockedNoMon);
        triggerLockAndFlyUp(lockedNoMon);
        return;
      }

      // Pre-roll all selected monsters, throw 3D dice FIRST, and wait until dice stop
      // before revealing totals, recording logs, or writing Pretty Sordid!
      const preRolled = unrolledMonsters.map((mon) => {
        const d20 = Math.floor(Math.random() * 20) + 1;
        return { mon, d20, total: d20 + mon.initBonus };
      });

      const gmSettings = loadSettings();
      const monsterRollPayload = buildBatchInitiativeRoll(
        preRolled.map((r) => ({
          name: r.mon.name,
          d20: r.d20,
          bonus: r.mon.initBonus,
          total: r.total,
        })),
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

      // Keep monster cards visibly tumbling while the 3D dice are rolling
      playRollSound();
      const monTumbleInterval = setInterval(() => {
        const fake: Record<string, number> = {};
        for (const r of preRolled) {
          fake[r.mon.id] = Math.floor(Math.random() * 20) + 1 + r.mon.initBonus;
        }
        setTumblingIds(fake);
      }, 75);

      await rollCeremonyDice(monsterRollPayload, gmSettings.enable3D);

      clearInterval(monTumbleInterval);
      setTumblingIds({});
      playLandSound();

      let working: CombatState = {
        ...baseState,
        round: 1,
        ceremonyPhase: "monsters",
      };

      for (const { mon, total } of preRolled) {
        const updatedList = working.combatants.map((c) =>
          c.id === mon.id ? { ...c, initiative: total, hasRolled: true } : c
        );
        const rolled = sortCombatants(updatedList.filter((c) => c.hasRolled));
        const unrolled = updatedList.filter((c) => !c.hasRolled);

        working = {
          ...working,
          combatants: [...rolled, ...unrolled],
          round: 1,
          turnIndex: 0,
          updatedAt: Date.now(),
        };
        setRecentInsertedId(mon.id);
        // Lightweight broadcast during stagger; single persistent room-meta + Pretty Sordid write happens after loop
        await broadcastAndSave(working, false, false);
        await new Promise((res) => setTimeout(res, 320));
      }

      setRecentInsertedId(null);
      const lockedFinal: CombatState = {
        ...working,
        round: 1,
        turnIndex: 0,
        ceremonyPhase: "locked",
        updatedAt: Date.now(),
      };
      await broadcastAndSave(lockedFinal, true);
      triggerLockAndFlyUp(lockedFinal);
    },
    [broadcastAndSave, triggerLockAndFlyUp, myPlayerId, rollCeremonyDice]
  );

  // Watch CombatState:
  // 1) After all heroes roll, pause in "gm-monsters" so GM can select/modify monsters before rolling.
  // 2) Sync remote stage transitions ("gm-monsters" -> "monsters" -> "locked" -> "done") for players.
  useEffect(() => {
    if (!hydrated) return;
    if (transport === "owlbear" && !remoteReceivedRef.current) return;

    if (!state.active || state.ceremonyPhase === "done") {
      if (completionSentRef.current) return;
      completionSentRef.current = true;
      if (transport === "owlbear") {
        if (state.active) void openCombatPopoversInObr();
        void closeCombatCutInModalInObr();
      } else {
        onCompleteLocal?.();
      }
      return;
    }

    if (stage === "cutin") return;

    if (state.ceremonyPhase === "locked") {
      const t = setTimeout(() => triggerLockAndFlyUp(state), 0);
      return () => clearTimeout(t);
    }

    if (state.ceremonyPhase === "monsters") {
      if (stage !== "monsters" && stage !== "locked" && stage !== "flyup") {
        const t = setTimeout(() => setStage("monsters"), 0);
        return () => clearTimeout(t);
      }
      return;
    }

    if (state.ceremonyPhase === "gm-monsters") {
      if (stage === "rolling") {
        const t = setTimeout(() => setStage("gm-monsters"), 0);
        return () => clearTimeout(t);
      }
      return;
    }

    const heroes = state.combatants.filter((c) => !c.isEnemy);
    const allHeroesRolled = heroes.every((h) => h.hasRolled);

    if (allHeroesRolled && stage === "rolling") {
      const t = setTimeout(() => {
        setStage("gm-monsters");
        if ((isGm || transport === "local") && !gmMonsterPhaseSentRef.current) {
          gmMonsterPhaseSentRef.current = true;
          void broadcastAndSave({
            ...state,
            ceremonyPhase: "gm-monsters",
            updatedAt: Date.now(),
          });
        }
      }, 0);
      return () => clearTimeout(t);
    }
  }, [hydrated, state, stage, isGm, transport, broadcastAndSave, triggerLockAndFlyUp, onCompleteLocal]);

  // Escape key closes modal + auto-focus primary CTA when entering interactive stages
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (stage === "monsters" || stage === "locked" || stage === "flyup") return;
        if (transport === "owlbear") {
          void closeCombatCutInModalInObr();
        } else {
          onCompleteLocal?.();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [transport, stage, onCompleteLocal]);

  useEffect(() => {
    if (stage === "rolling" || stage === "gm-monsters") {
      rollCtaRef.current?.focus();
    }
  }, [stage]);

  // Identify local player's controlled hero token(s)
  const localSettings = typeof window !== "undefined" ? loadSettings() : null;
  const localChar = typeof window !== "undefined" ? loadCharacter() : null;

  const isLocalPlayersHero = (c: Combatant): boolean => {
    if (c.isEnemy) return false;
    if (c.linkedPlayerId && c.linkedPlayerId === myPlayerId) return true;
    if (localSettings?.linkedTokenId && c.tokenId === localSettings.linkedTokenId) return true;
    if (!isGm && c.tokenId && ownedTokenIds.has(c.tokenId)) return true;
    if (
      localChar?.name &&
      c.name.trim().toLowerCase() === localChar.name.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  };

  const getEffectiveHeroBonus = (c: Combatant): number => {
    if (heroInitOverrides[c.id] !== undefined) return heroInitOverrides[c.id];
    if (localChar && isLocalPlayersHero(c)) {
      return localChar.initiative;
    }
    return c.initBonus;
  };

  const myUnrolledHeroes = state.combatants.filter(
    (c) => !c.isEnemy && !c.hasRolled && isLocalPlayersHero(c)
  );

  // Roll one or more hero combatants: throw 3D dice FIRST, wait until dice stop, THEN record & reveal!
  const handleRollHeroes = async (targets: Combatant[]) => {
    if (targets.length === 0 || inFlightRollRef.current) return;
    if (stateRef.current.ceremonyPhase && stateRef.current.ceremonyPhase !== "rolling") return;
    inFlightRollRef.current = true;
    try {

    const curSettings = loadSettings();
    const rolledEntries = targets.map((t) => {
      const bonus = getEffectiveHeroBonus(t);
      const d20 = Math.floor(Math.random() * 20) + 1;
      return { id: t.id, name: t.name, d20, bonus, total: d20 + bonus };
    });

    const heroRollPayload = buildBatchInitiativeRoll(
      rolledEntries,
      {
        playerId: myPlayerId,
        playerName: rolledEntries[0].name,
        playerColor: myPlayerColor,
        diceColor: curSettings.diceColor || "#9b111e",
        diceTheme: curSettings.diceTheme || "dragon",
        isSecret: false,
      },
      "Party Initiatives"
    );

    playRollSound();
    const tumbleInterval = setInterval(() => {
      const fake: Record<string, number> = {};
      for (const t of targets) {
        const bonus = getEffectiveHeroBonus(t);
        fake[t.id] = Math.floor(Math.random() * 20) + 1 + bonus;
      }
      setTumblingIds(fake);
    }, 75);

    await rollCeremonyDice(heroRollPayload, curSettings.enable3D);

    clearInterval(tumbleInterval);
    if (!mountedRef.current) return;
    setTumblingIds((prev) => {
      const next = { ...prev };
      for (const t of targets) delete next[t.id];
      return next;
    });
    playLandSound();

    const cur = stateRef.current;
    const byId = new Map(rolledEntries.map((e) => [e.id, e]));
    const updatedList = cur.combatants.map((c) => {
      const entry = byId.get(c.id);
      if (!entry) return c;
      return { ...c, initBonus: entry.bonus, initiative: entry.total, hasRolled: true };
    });

    const rolled = sortCombatants(updatedList.filter((c) => c.hasRolled));
    const unrolled = updatedList.filter((c) => !c.hasRolled);
    setRecentInsertedId(targets[0]?.id ?? null);

    await broadcastAndSave(
      {
        ...cur,
        combatants: [...rolled, ...unrolled],
        turnIndex: 0,
        updatedAt: Math.max(Date.now(), cur.updatedAt + 1),
      },
      true
    );
    } finally {
      inFlightRollRef.current = false;
    }
  };

  // GM Force Roll remaining unrolled players: throw 3D dice FIRST, wait until dice stop, THEN enter GM Monster Setup!
  const handleGmForceRollPlayers = async () => {
    const cur = stateRef.current;
    const unrolledHeroes = cur.combatants.filter((c) => !c.isEnemy && !c.hasRolled);

    if (unrolledHeroes.length === 0) {
      gmMonsterPhaseSentRef.current = true;
      setStage("gm-monsters");
      await broadcastAndSave(
        { ...cur, ceremonyPhase: "gm-monsters", turnIndex: 0 },
        true
      );
      return;
    }

    const gmSettings = loadSettings();
    const forcedEntries = unrolledHeroes.map((c) => {
      const bonus = getEffectiveHeroBonus(c);
      const d20 = Math.floor(Math.random() * 20) + 1;
      return { id: c.id, name: c.name, d20, bonus, total: d20 + bonus };
    });

    const forcedPayload = buildBatchInitiativeRoll(
      forcedEntries,
      {
        playerId: myPlayerId,
        playerName: "GM · Party Init",
        playerColor: myPlayerColor,
        diceColor: gmSettings.diceColor || "#9b111e",
        diceTheme: gmSettings.diceTheme || "dragon",
        isSecret: false,
      },
      "Party Initiatives"
    );

    playRollSound();
    const tumbleInterval = setInterval(() => {
      const fake: Record<string, number> = {};
      for (const h of unrolledHeroes) {
        fake[h.id] = Math.floor(Math.random() * 20) + 1 + h.initBonus;
      }
      setTumblingIds(fake);
    }, 75);

    await rollCeremonyDice(forcedPayload, gmSettings.enable3D);

    clearInterval(tumbleInterval);
    setTumblingIds({});
    playLandSound();

    const latest = stateRef.current;
    const byId = new Map(forcedEntries.map((e) => [e.id, e]));
    const updatedList = latest.combatants.map((c) => {
      const entry = byId.get(c.id);
      if (!entry || c.hasRolled) return c;
      return { ...c, initBonus: entry.bonus, initiative: entry.total, hasRolled: true };
    });

    const rolled = sortCombatants(updatedList.filter((c) => c.hasRolled));
    const unrolled = updatedList.filter((c) => !c.hasRolled);

    gmMonsterPhaseSentRef.current = true;
    const next: CombatState = {
      ...latest,
      combatants: [...rolled, ...unrolled],
      ceremonyPhase: "gm-monsters",
      turnIndex: 0,
    };
    setStage("gm-monsters");
    await broadcastAndSave(next, true);
  };

  // GM Monster Setup handlers (Beat 3a: select/exclude, modify init bonus, add/remove before rolling)
  const handleToggleMonsterSelect = (monsterId: string) => {
    setExcludedMonsterIds((prev) => {
      const next = new Set(prev);
      if (next.has(monsterId)) next.delete(monsterId);
      else next.add(monsterId);
      return next;
    });
  };

  const clampInitBonus = (val: number) =>
    Number.isFinite(val) ? Math.max(-10, Math.min(20, Math.trunc(val))) : 0;

  const handleUpdateMonsterBonus = (monsterId: string, bonus: number) => {
    const safeBonus = clampInitBonus(bonus);
    const nextCombatants = stateRef.current.combatants.map((c) =>
      c.id === monsterId ? { ...c, initBonus: safeBonus } : c
    );
    const next = {
      ...stateRef.current,
      combatants: nextCombatants,
      updatedAt: Math.max(Date.now(), stateRef.current.updatedAt + 1),
    };
    stateRef.current = next;
    setState(next);
    saveLocalCombatState(next);
    void broadcastAndSave(next, false, true);
  };

  const handleRemoveCeremonyMonster = (monsterId: string) => {
    const nextCombatants = stateRef.current.combatants.filter((c) => c.id !== monsterId);
    const next = {
      ...stateRef.current,
      combatants: nextCombatants,
      updatedAt: Math.max(Date.now(), stateRef.current.updatedAt + 1),
    };
    stateRef.current = next;
    setState(next);
    saveLocalCombatState(next);
    void broadcastAndSave(next, false, true);
  };

  const handleAddCeremonyMonster = () => {
    const trimmed = newMonName.trim();
    if (!trimmed) return;
    const added: Combatant = {
      id: `mon-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: trimmed,
      initiative: 0,
      initBonus: clampInitBonus(newMonBonus),
      hp: Math.max(1, newMonHp),
      maxHp: Math.max(1, newMonHp),
      tempHp: 0,
      ac: Math.max(1, newMonAc),
      isEnemy: true,
      hideHpNumbers: true,
      hasRolled: false,
      deathSaves: { successes: 0, failures: 0 },
      conditions: [],
      actionUsed: false,
      bonusUsed: false,
      reactionUsed: false,
    };
    setNewMonName("");
    const next = {
      ...stateRef.current,
      combatants: [...stateRef.current.combatants, added],
      updatedAt: Math.max(Date.now(), stateRef.current.updatedAt + 1),
    };
    stateRef.current = next;
    setState(next);
    saveLocalCombatState(next);
    void broadcastAndSave(next, false, true);
  };

  const handleGmConfirmAndRollMonsters = () => {
    const cur = stateRef.current;
    const kept = cur.combatants.filter(
      (c) => !c.isEnemy || !excludedMonsterIds.has(c.id)
    );
    const filteredState: CombatState = {
      ...cur,
      combatants: kept,
      round: 1,
      turnIndex: 0,
      updatedAt: Date.now(),
    };
    void runStaggeredMonsterRolls(filteredState);
  };

  // Resolve local player's eyes/portrait (or party lead for GM) for the Persona 5 / Guilty Gear Cut-In
  const localPortrait = typeof window !== "undefined" ? loadSavedPortrait() : null;
  const localBanner = typeof window !== "undefined" ? loadSavedBanner() : null;
  const myHeroToken = state.combatants.find(
    (c) =>
      !c.isEnemy &&
      ((c.linkedPlayerId && c.linkedPlayerId === myPlayerId) ||
        (localSettings?.linkedTokenId && c.tokenId === localSettings.linkedTokenId))
  );
  const partyLead = state.combatants.find((c) => !c.isEnemy) ?? state.combatants[0];
  const cutinHero = isGm ? partyLead ?? myHeroToken : myHeroToken ?? partyLead;
  const cutinArtUrl = !isGm
    ? localBanner || localPortrait || cutinHero?.imageUrl || null
    : cutinHero?.imageUrl || localBanner || localPortrait || null;
  const isWideBanner = Boolean(!isGm && localBanner);
  const cutinLabel = cutinHero?.name || localChar?.name || "PARTY AMBUSH";

  // BEAT 1: Persona 5 / Guilty Gear Narrow Horizontal Anime Cut-In Banner
  if (stage === "cutin") {
    return (
      <div className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center overflow-hidden bg-transparent select-none">
        <div className="animate-anime-cutin relative w-full">
          <div className="h-2.5 w-full border-y-[3px] border-black bg-[#FACC15]" />

          <div
            className="relative flex h-[142px] w-full items-center justify-center overflow-hidden border-y-[6px] border-black sm:h-[164px]"
            style={{
              background:
                "linear-gradient(100deg, #09090B 0%, #9E1B1B 24%, #DC2626 52%, #18181B 82%, #09090B 100%)",
              boxShadow: "0 14px 0 #000000, 0 -10px 0 #000000",
            }}
          >
            {/* Vibrant Cel-Shaded Speed Lines & Energy Sparks */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1400 180"
              preserveAspectRatio="none"
              className="animate-anime-speed absolute inset-0 h-full w-[125%] opacity-90"
            >
              <polygon points="0,12 1400,2 1400,16 0,24" fill="#000000" opacity="0.55" />
              <polygon points="80,36 1400,28 1400,34 80,44" fill="#FACC15" opacity="0.9" />
              <polygon points="0,58 1400,52 1400,66 0,70" fill="#FFFFFF" opacity="0.22" />
              <polygon points="140,86 1400,82 1400,90 140,94" fill="#000000" opacity="0.7" />
              <polygon points="0,118 1400,110 1400,117 0,126" fill="#FACC15" opacity="0.85" />
              <polygon points="60,146 1400,138 1400,152 60,158" fill="#000000" opacity="0.65" />
              <polygon points="0,164 1400,160 1400,170 0,172" fill="#FFFFFF" opacity="0.35" />
              <polygon
                points="180,30 265,52 240,66 340,96 225,84 248,68 165,42"
                fill="#FACC15"
                stroke="#000000"
                strokeWidth="3"
              />
              <polygon
                points="1080,140 1190,104 1165,92 1275,54 1148,74 1172,90 1055,126"
                fill="#FEF08A"
                stroke="#000000"
                strokeWidth="3"
              />
            </svg>

            <div className="relative z-10 flex h-full w-full max-w-5xl items-center justify-between gap-4 px-6 sm:px-12">
              {/* Extreme Close-Up on Fierce Glowing Eyes */}
              <div
                className="relative h-[126px] w-[260px] shrink-0 overflow-hidden border-[5px] border-black bg-[#09090B] sm:h-[144px] sm:w-[340px]"
                style={{
                  clipPath: "polygon(6% 0%, 100% 0%, 94% 100%, 0% 100%)",
                  boxShadow: "8px 8px 0 #000000",
                }}
              >
                {cutinArtUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={cutinArtUrl}
                    alt={cutinLabel}
                    className={[
                      "h-full w-full object-cover",
                      isWideBanner ? "scale-110 object-center" : "scale-[2.3] object-[50%_24%]",
                    ].join(" ")}
                    style={{ filter: "contrast(1.32) saturate(1.35) brightness(1.06)" }}
                  />
                ) : (
                  <svg viewBox="0 0 340 144" className="h-full w-full bg-[#120E0D]" aria-hidden="true">
                    <polygon points="0,0 340,0 340,144 0,144" fill="#181214" />
                    <polygon points="0,18 340,0 340,46 0,68" fill="#000000" />
                    <polygon points="64,62 146,78 134,94 76,84" fill="#FACC15" stroke="#000" strokeWidth="4" />
                    <polygon points="276,58 194,78 206,94 264,82" fill="#FACC15" stroke="#000" strokeWidth="4" />
                    <circle cx="112" cy="80" r="6" fill="#FFFFFF" />
                    <circle cx="228" cy="79" r="6" fill="#FFFFFF" />
                  </svg>
                )}

                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(115deg, rgba(0,0,0,0.45) 0%, transparent 32%, rgba(250,204,21,0.24) 52%, transparent 72%, rgba(0,0,0,0.6) 100%)",
                  }}
                />
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 100"
                  className="pointer-events-none absolute top-4 right-10 h-14 w-14 drop-shadow-[0_0_8px_#FACC15]"
                >
                  <polygon
                    points="50,2 56,44 98,50 56,56 50,98 44,56 2,50 44,44"
                    fill="#FEF08A"
                    stroke="#000000"
                    strokeWidth="2.5"
                  />
                </svg>
              </div>

              <div className="flex min-w-0 flex-1 flex-col items-start justify-center -skew-x-12">
                <span
                  className="inline-block border-[3px] border-black bg-[#D9A441] px-3 py-0.5 text-xs font-black uppercase tracking-[0.22em] text-black"
                  style={{ boxShadow: "4px 4px 0 #000000" }}
                >
                  ROLL FOR INITIATIVE
                </span>
                <h2
                  className="font-display mt-1 inline-block border-[3px] border-black bg-[#09090B]/90 px-3 py-0.5 text-3xl font-black uppercase italic leading-none tracking-wider text-[#F5ECD7] sm:text-5xl"
                  style={{
                    textShadow: "4px 4px 0 #000000",
                    boxShadow: "6px 6px 0 #000000",
                  }}
                >
                  BATTLE START!
                </h2>
                <div
                  className="mt-1.5 inline-block max-w-full truncate border-[3px] border-black bg-black px-3 py-0.5 text-xs font-extrabold uppercase tracking-[0.18em] text-[#D9A441] sm:text-sm"
                  style={{ boxShadow: "4px 4px 0 #9E1B1B" }}
                >
                  {cutinLabel}
                </div>
              </div>
            </div>
          </div>

          <div className="h-2 w-full border-b-[3px] border-black bg-[#DC2626]" />
        </div>
      </div>
    );
  }

  // BEATS 2, 3a, 3b, 4: Player Roll -> GM Monster Select & Modify -> Staggered Monsters -> Round 1 Start
  const rolledCards = sortCombatants(state.combatants.filter((c) => c.hasRolled));
  const pendingHeroes = state.combatants.filter((c) => !c.isEnemy && !c.hasRolled);
  const allEnemies = state.combatants.filter((c) => c.isEnemy);
  const selectedEnemies = allEnemies.filter((e) => !excludedMonsterIds.has(e.id));
  const pendingEnemies = state.combatants.filter((c) => c.isEnemy && !c.hasRolled);
  // During rolling & gm-monsters, players only see heroes (no monster stat spoilers before GM rolls!)
  const displayCards: Combatant[] =
    stage === "rolling" || stage === "gm-monsters"
      ? [...rolledCards.filter((c) => !c.isEnemy), ...pendingHeroes]
      : [...rolledCards, ...pendingHeroes, ...pendingEnemies];

  return (
    <>
    {activeDiceRoll && (
      <DiceArenaView
        payload={activeDiceRoll}
        localPlayerId={myPlayerId}
        zIndexClass="z-[90]"
        onRollLanded={handleCeremonyDiceLanded}
      />
    )}
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Combat Initiative Ceremony"
      className={[
        "fixed inset-0 z-[70] flex flex-col items-center justify-center p-2.5 transition-opacity duration-500 select-none",
        stage === "flyup" ? "pointer-events-none opacity-0" : "opacity-100",
      ].join(" ")}
    >
      <div
        className={[
          "relative flex max-h-full w-full max-w-4xl flex-col items-center gap-3 overflow-hidden rounded-[2px] border border-[#D9A441]/70 bg-[#120E0D]/96 px-4 py-4 shadow-2xl transition-all duration-500 ease-in-out",
          stage === "flyup" ? "-translate-y-24 scale-75 opacity-0" : "translate-y-0 scale-100 opacity-100",
        ].join(" ")}
      >
        <button
          type="button"
          onClick={() => {
            if (transport === "owlbear") {
              void closeCombatCutInModalInObr();
            } else {
              onCompleteLocal?.();
            }
          }}
          aria-label="Close initiative ceremony"
          className="absolute top-2.5 right-2.5 cursor-pointer rounded-[2px] border border-[#3E2F25] bg-[#1C1614] p-1.5 text-[#F5ECD7] shadow hover:border-[#D9A441] hover:bg-[#261E1A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
        >
          <X className="h-4 w-4" />
        </button>
        {/* Ceremony Phase Header */}
        <div className="flex flex-col items-center gap-1.5 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#D9A441]/70 bg-[#120E0D]/95 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-[#D9A441] shadow-lg">
            <Swords className="h-3.5 w-3.5" />
            {stage === "rolling"
              ? "Step 1 · Players Roll Initiative"
              : stage === "gm-monsters"
              ? isGm
                ? "Step 2 · Select & Modify Monsters"
                : "All Heroes Rolled!"
              : stage === "monsters"
              ? "Enemies Entering Battle…"
              : "Round 1 · Turn Order Locked!"}
          </span>
          <p className="rounded-[2px] bg-[#1C1614]/90 px-3 py-0.5 text-xs font-medium text-[#F5ECD7]">
            {stage === "rolling"
              ? pendingHeroes.length > 0
                ? `Waiting on ${pendingHeroes.map((h) => h.name).join(", ")} (${pendingHeroes.length} left)`
                : "All heroes rolled — preparing monsters…"
              : stage === "gm-monsters"
              ? isGm
                ? "Select enemies, tweak Init bonuses, or add monsters — then roll to start Round 1."
                : "Waiting for GM to ready and roll monsters for Round 1…"
              : stage === "monsters"
              ? "Inserting monsters into initiative order (High → Low)…"
              : "Starting Round 1 — moving lineup to top initiative bar…"}
          </p>
        </div>

        {/* GM Monster Select & Modify Panel (Beat 3a, GM Only) */}
        {stage === "gm-monsters" && isGm ? (
          <div className="flex w-full max-w-2xl flex-col gap-2.5">
            {/* Compact Rolled Heroes Summary Strip */}
            {rolledCards.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {rolledCards.map((h, i) => (
                  <span
                    key={h.id}
                    className="inline-flex items-center gap-1 rounded-[2px] border border-[#D9A441]/45 bg-[#1C1614] px-2.5 py-0.5 text-[11px] font-semibold text-[#F5ECD7] tabular-nums"
                  >
                    <span className="font-black text-[#D9A441]">#{i + 1}</span>
                    <span className="max-w-[96px] truncate">{h.name}</span>
                    <span className="rounded bg-[#D9A441]/20 px-1 text-[10px] font-black text-[#FACC15]">
                      {h.initiative}
                    </span>
                  </span>
                ))}
              </div>
            )}

            {/* Scrollable Monster Selection & Modifier List */}
            <div className="flex max-h-[168px] flex-col gap-1.5 overflow-y-auto rounded-[2px] border border-[#3E2F25] bg-[#1C1614]/90 p-2">
              {allEnemies.length === 0 ? (
                <p className="py-3 text-center text-xs text-[#B5A48B]">
                  No monsters queued yet — add monsters below or start Round 1 with heroes only.
                </p>
              ) : (
                allEnemies.map((m) => {
                  const isSelected = !excludedMonsterIds.has(m.id);
                  return (
                    <div
                      key={m.id}
                      className={[
                        "flex items-center justify-between gap-2 rounded-[2px] border px-2.5 py-1.5 text-xs transition-opacity",
                        isSelected
                          ? "border-[#C82828]/60 bg-[#261616]/90 text-[#F5ECD7]"
                          : "border-[#3E2F25] bg-[#120E0D]/70 text-[#B5A48B] opacity-55",
                      ].join(" ")}
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleMonsterSelect(m.id)}
                          aria-label={`Include ${m.name}`}
                          className="h-3.5 w-3.5 accent-[#D9A441]"
                        />
                        <Skull className="h-3.5 w-3.5 shrink-0 text-[#C82828]" />
                        <span className="truncate font-bold">{m.name}</span>
                        <span className="shrink-0 text-[10px] text-[#B5A48B] tabular-nums">
                          HP {m.hp}/{m.maxHp} · AC {m.ac}
                        </span>
                      </label>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <label className="inline-flex items-center gap-1 rounded border border-[#3E2F25] bg-[#120E0D] px-1.5 py-0.5 text-[11px] text-[#B5A48B]">
                          <span>Init</span>
                          <input
                            type="number"
                            min={-10}
                            max={20}
                            value={m.initBonus}
                            onChange={(e) =>
                              handleUpdateMonsterBonus(
                                m.id,
                                parseInt(e.target.value, 10) || 0
                              )
                            }
                            aria-label={`${m.name} Initiative Modifier`}
                            className="w-10 bg-transparent text-center font-bold tabular-nums text-[#FACC15] focus:outline-none"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleRemoveCeremonyMonster(m.id)}
                          aria-label={`Remove ${m.name}`}
                          className="cursor-pointer rounded p-1 text-[#B5A48B] hover:bg-[#3A1A1A] hover:text-[#FCA5A5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Quick-Add Custom Monster Row */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-[#3E2F25] bg-[#1C1614]/85 p-2 text-xs">
              <input
                type="text"
                placeholder="Add monster name…"
                value={newMonName}
                onChange={(e) => setNewMonName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCeremonyMonster();
                  }
                }}
                aria-label="New monster name"
                className="min-w-[130px] flex-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-xs text-[#F5ECD7] placeholder:text-[#8E7D68] focus:border-[#D9A441] focus:outline-none"
              />
              <label className="inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[11px] text-[#B5A48B]">
                <span>Init</span>
                <input
                  type="number"
                  min={-10}
                  max={20}
                  value={newMonBonus}
                  onChange={(e) => setNewMonBonus(parseInt(e.target.value, 10) || 0)}
                  aria-label="New monster initiative modifier"
                  className="w-9 bg-transparent text-center font-bold tabular-nums text-[#FACC15] focus:outline-none"
                />
              </label>
              <label className="inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[11px] text-[#B5A48B]">
                <span>HP</span>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={newMonHp}
                  onChange={(e) => setNewMonHp(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  aria-label="New monster HP"
                  className="w-10 bg-transparent text-center font-bold tabular-nums text-[#F5ECD7] focus:outline-none"
                />
              </label>
              <label className="inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[11px] text-[#B5A48B]">
                <span>AC</span>
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={newMonAc}
                  onChange={(e) => setNewMonAc(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  aria-label="New monster AC"
                  className="w-8 bg-transparent text-center font-bold tabular-nums text-[#D9A441] focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={handleAddCeremonyMonster}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#D9A441]/70 bg-[#261E1A] px-2.5 py-1 text-xs font-bold text-[#D9A441] hover:bg-[#382C26] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>

            {/* GM Confirm & Roll Monsters CTA */}
            <div className="flex shrink-0 items-center justify-center pt-0.5">
              <button
                ref={rollCtaRef}
                type="button"
                onClick={handleGmConfirmAndRollMonsters}
                className="inline-flex cursor-pointer items-center gap-2 rounded-[2px] border-2 border-[#D9A441] bg-gradient-to-b from-[#D9A441] to-[#9E7328] px-6 py-2 text-sm font-black uppercase tracking-wider text-[#120E0D] shadow-2xl transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5ECD7]"
              >
                <Dices className="h-4 w-4" />
                <span>
                  {selectedEnemies.length > 0
                    ? `Roll ${selectedEnemies.length} Monster${selectedEnemies.length === 1 ? "" : "s"} & Start Round 1`
                    : "Start Round 1 (No Monsters)"}
                </span>
              </button>
            </div>
          </div>
        ) : (
        /* Center-Screen Sorted Portrait Lineup (High -> Low, scrollable for 8+ combatants) */
        <div className="flex max-h-[196px] min-h-0 w-full flex-wrap items-center justify-center gap-2.5 overflow-y-auto px-2 py-1">
          {displayCards.map((c, idx) => {
            const isTumbling = tumblingIds[c.id] !== undefined;
            const isJustInserted = recentInsertedId === c.id;
            const rolled = Boolean(c.hasRolled);

            return (
              <div
                key={c.id}
                className={[
                  "relative flex h-[116px] w-[84px] flex-col overflow-hidden rounded-[2px] border-2 transition-all duration-300",
                  isJustInserted ? "scale-110 ring-2 ring-[#FACC15]" : "",
                  rolled
                    ? c.isEnemy
                      ? "border-[#C82828] opacity-100 shadow-xl"
                      : "border-[#D9A441] opacity-100 shadow-xl"
                    : "border-[#3E2F25] opacity-55 grayscale-[0.4]",
                ].join(" ")}
                style={{
                  background: c.isEnemy
                    ? "linear-gradient(180deg, #3D1719 0%, #170B0D 100%)"
                    : "linear-gradient(180deg, #1A2F4A 0%, #0E1622 100%)",
                }}
              >
                {c.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={c.imageUrl}
                    alt={c.name}
                    className="absolute inset-0 h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center text-lg font-black text-[#F5ECD7]/80">
                    {c.isEnemy ? <Skull className="h-7 w-7 text-[#C82828]" /> : c.name.slice(0, 2).toUpperCase()}
                  </div>
                )}

                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(180deg, rgba(10,12,16,0.55) 0%, transparent 38%, rgba(10,12,16,0.92) 100%)",
                  }}
                />

                {/* Top-Left: Rolled Initiative Number, Tumbling Roll, or Signed Sheet Modifier */}
                <span
                  className={[
                    "absolute top-1 left-1 rounded px-1.5 py-0.5 text-xs font-black leading-none tabular-nums",
                    isTumbling
                      ? "animate-pulse bg-[#FACC15] text-[#120E0D]"
                      : rolled
                      ? c.isEnemy
                        ? "bg-[#C82828] text-white"
                        : "bg-[#D9A441] text-[#120E0D]"
                      : "bg-[#120E0D]/85 text-[#FACC15]",
                  ].join(" ")}
                >
                  {isTumbling
                    ? tumblingIds[c.id]
                    : rolled
                    ? c.initiative
                    : formatSigned(getEffectiveHeroBonus(c))}
                </span>

                {/* Top-Right: Rank # or AC */}
                <span className="absolute top-1 right-1 inline-flex items-center gap-0.5 rounded bg-[#120E0D]/85 px-1 py-0.5 text-[10px] font-bold tabular-nums text-[#F5ECD7]">
                  {rolled ? `#${idx + 1}` : <><Shield className="h-2.5 w-2.5 text-[#D9A441]" />{c.ac}</>}
                </span>

                {/* Bottom Name */}
                <div className="absolute inset-x-0 bottom-0 px-1.5 pb-1.5 pt-2 text-center">
                  <div className="truncate text-[11px] font-bold text-[#F5ECD7] drop-shadow">
                    {c.name}
                  </div>
                  <div className="text-[10px] font-semibold text-[#B5A48B]">
                    {rolled ? (c.isEnemy ? "Enemy" : "Ready") : c.isEnemy ? "Pending" : "Roll!"}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}

        {/* Action Bar: Player Roll CTA + Claim Fallback + GM Force Roll Remaining Players */}
        {stage === "rolling" && (
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
            {myUnrolledHeroes.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {myUnrolledHeroes.length === 1 && (
                  <label className="inline-flex items-center gap-1 rounded-[2px] border border-[#D9A441]/60 bg-[#1C1614] px-3 py-1.5 text-xs font-semibold text-[#B5A48B]">
                    <span>Init</span>
                    <input
                      type="number"
                      min={-10}
                      max={20}
                      value={getEffectiveHeroBonus(myUnrolledHeroes[0])}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10) || 0;
                        const heroId = myUnrolledHeroes[0].id;
                        setHeroInitOverrides((prev) => ({ ...prev, [heroId]: val }));
                      }}
                      aria-label={`${myUnrolledHeroes[0].name} Initiative Modifier`}
                      className="w-10 bg-transparent text-center font-black tabular-nums text-[#FACC15] focus:outline-none"
                    />
                  </label>
                )}
                <button
                  ref={rollCtaRef}
                  type="button"
                  onClick={() => handleRollHeroes(myUnrolledHeroes)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-[2px] border-2 border-[#D9A441] bg-gradient-to-b from-[#D9A441] to-[#9E7328] px-6 py-2 text-sm font-black uppercase tracking-wider text-[#120E0D] shadow-2xl transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5ECD7]"
                >
                  <Dices className="h-4 w-4" />
                  <span>
                    {myUnrolledHeroes.length === 1 ? (
                      <>
                        Roll Initiative ({myUnrolledHeroes[0].name} ·{" "}
                        <span className="tabular-nums">
                          d20 {formatSigned(getEffectiveHeroBonus(myUnrolledHeroes[0]))}
                        </span>
                        )
                      </>
                    ) : (
                      `Roll Initiative (${myUnrolledHeroes.map((h) => h.name).join(", ")})`
                    )}
                  </span>
                </button>
              </div>
            )}

            {myUnrolledHeroes.length === 0 && !isGm && pendingHeroes.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {pendingHeroes.map((hero, hIdx) => (
                  <button
                    key={hero.id}
                    ref={hIdx === 0 ? rollCtaRef : undefined}
                    type="button"
                    onClick={() => handleRollHeroes([hero])}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[2px] border border-[#D9A441] bg-[#261E1A] px-3.5 py-1.5 text-xs font-bold text-[#F5ECD7] shadow hover:bg-[#382C26] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
                  >
                    <Dices className="h-3.5 w-3.5 text-[#D9A441]" />
                    <span>Roll for {hero.name}</span>
                  </button>
                ))}
              </div>
            )}

            {isGm && (
              <button
                ref={myUnrolledHeroes.length === 0 ? rollCtaRef : undefined}
                type="button"
                onClick={() => void handleGmForceRollPlayers()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[2px] border border-[#D9A441]/70 bg-[#120E0D]/92 px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#D9A441] shadow-lg hover:bg-[#261E1A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>
                  {pendingHeroes.length > 0
                    ? "Force Roll Remaining Players"
                    : "Continue to Monster Setup"}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
    </>
  );
}
