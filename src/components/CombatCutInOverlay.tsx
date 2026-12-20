"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { Dices, Shield, Skull, Swords, X, Zap } from "lucide-react";
import { COMBAT_BROADCAST_CHANNEL, COMBAT_STATE_META_KEY } from "@/lib/constants";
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
import { loadSavedBanner, loadSavedPortrait } from "@/lib/imageUtils";
import { waitForObrReady } from "@/lib/obrSync";
import { playInitiativeSound, playLandSound, playRollSound } from "@/lib/sfx";
import { loadCharacter, loadSettings } from "@/lib/storage";
import { Combatant, CombatState } from "@/lib/types";

export interface CombatCutInPayload {
  id: string;
  characterName: string;
  imageUrl?: string;
  subtitle?: string;
}

interface CombatCutInOverlayProps {
  onCompleteLocal?: () => void;
}

type Stage = "cutin" | "rolling" | "monsters" | "locked" | "flyup";

/**
 * Full 4-Beat Combat Start Ceremony:
 * 1. Persona 5 / Guilty Gear narrow horizontal anime cut-in banner (local player's eyes / GM party lead)
 * 2. Interactive center-screen initiative roll (players roll their controlled tokens, live high->low sort)
 * 3. Staggered monster auto-rolls (~320ms apart), sliding each monster into its sorted slot
 * 4. "TURN ORDER LOCKED" hold (1.2s) -> fly up into the compact transparent top BG3 Initiative Bar
 */
export default function CombatCutInOverlay({ onCompleteLocal }: CombatCutInOverlayProps) {
  const [state, setState] = useState<CombatState>(() => readLocalCombatState());
  const [stage, setStage] = useState<Stage>("cutin");
  const [transport, setTransport] = useState<"owlbear" | "local">("local");
  const [myPlayerId, setMyPlayerId] = useState<string>("local");
  const [isGm, setIsGm] = useState<boolean>(true);
  const [tumblingIds, setTumblingIds] = useState<Record<string, number>>({});
  const [recentInsertedId, setRecentInsertedId] = useState<string | null>(null);
  const [ownedTokenIds, setOwnedTokenIds] = useState<Set<string>>(() => new Set());

  const stateRef = useRef<CombatState>(state);
  const rollCtaRef = useRef<HTMLButtonElement | null>(null);
  const monsterSequenceStartedRef = useRef<boolean>(false);
  const lockSequenceStartedRef = useRef<boolean>(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Connect to OBR room metadata + combat broadcasts
  useEffect(() => {
    let unsubMeta: (() => void) | null = null;
    let unsubBc: (() => void) | null = null;
    let cancelled = false;

    const init = async () => {
      const ready = await waitForObrReady(3000);
      if (cancelled) return;
      if (ready) {
        setTransport("owlbear");
        try {
          const [pid, role, meta, sceneItems] = await Promise.all([
            OBR.player.getId(),
            OBR.player.getRole(),
            OBR.room.getMetadata(),
            OBR.scene.items.getItems().catch(() => []),
          ]);
          if (cancelled) return;
          setMyPlayerId(pid);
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
            const merged = mergeCombatRollUpdate(stateRef.current, remote);
            setState(merged);
            saveLocalCombatState(merged);
          }
        } catch {
          // ignore
        }

        unsubMeta = OBR.room.onMetadataChange((meta) => {
          const remote = (meta as Record<string, unknown>)[
            COMBAT_STATE_META_KEY
          ] as CombatState | undefined;
          if (remote) {
            const merged = mergeCombatRollUpdate(stateRef.current, remote);
            setState(merged);
            saveLocalCombatState(merged);
          }
        });

        unsubBc = OBR.broadcast.onMessage(COMBAT_BROADCAST_CHANNEL, (ev) => {
          const remote = ev.data as CombatState | undefined;
          if (remote) {
            const merged = mergeCombatRollUpdate(stateRef.current, remote);
            setState(merged);
            saveLocalCombatState(merged);
          }
        });
      }
    };

    void init();
    return () => {
      cancelled = true;
      unsubMeta?.();
      unsubBc?.();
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
    async (next: CombatState) => {
      stateRef.current = next;
      setState(next);
      await publishCombatState(next, transport);
      if (transport === "owlbear") {
        void syncTurnToPrettySordid(next.combatants, next.turnIndex, next.round);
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

      setTimeout(() => {
        setStage("flyup");
      }, 1200);

      setTimeout(async () => {
        const doneState: CombatState = {
          ...finalState,
          turnIndex: 0,
          ceremonyPhase: "done",
          updatedAt: Date.now(),
        };
        if (isGm || transport === "local") {
          await broadcastAndSave(doneState);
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
        triggerLockAndFlyUp(baseState);
        return;
      }

      let working = { ...baseState, ceremonyPhase: "monsters" as const };

      for (const mon of unrolledMonsters) {
        playRollSound();
        const d20 = Math.floor(Math.random() * 20) + 1;
        const total = d20 + mon.initBonus;

        const updatedList = working.combatants.map((c) =>
          c.id === mon.id ? { ...c, initiative: total, hasRolled: true } : c
        );
        const rolled = sortCombatants(updatedList.filter((c) => c.hasRolled));
        const unrolled = updatedList.filter((c) => !c.hasRolled);

        working = {
          ...working,
          combatants: [...rolled, ...unrolled],
          turnIndex: 0,
          updatedAt: Date.now(),
        };
        setRecentInsertedId(mon.id);
        await broadcastAndSave(working);
        await new Promise((res) => setTimeout(res, 320));
      }

      setRecentInsertedId(null);
      triggerLockAndFlyUp({ ...working, ceremonyPhase: "locked" });
    },
    [broadcastAndSave, triggerLockAndFlyUp]
  );

  // Watch CombatState: auto-trigger monster rolls once all players have rolled (GM/local drives),
  // and sync remote stage transitions for players!
  useEffect(() => {
    if (stage === "cutin") return;
    if (state.ceremonyPhase === "done") {
      if (transport === "owlbear") {
        void openCombatPopoversInObr();
        void closeCombatCutInModalInObr();
      } else {
        onCompleteLocal?.();
      }
      return;
    }

    const heroes = state.combatants.filter((c) => !c.isEnemy);
    const enemies = state.combatants.filter((c) => c.isEnemy);
    const allHeroesRolled = heroes.every((h) => h.hasRolled);
    const allRolled = state.combatants.length > 0 && state.combatants.every((c) => c.hasRolled);

    if (allRolled) {
      const t = setTimeout(() => triggerLockAndFlyUp(state), 0);
      return () => clearTimeout(t);
    }

    if (allHeroesRolled && enemies.some((e) => !e.hasRolled)) {
      const t = setTimeout(() => {
        if (isGm || transport === "local") {
          void runStaggeredMonsterRolls(state);
        } else {
          setStage("monsters");
        }
      }, 0);
      return () => clearTimeout(t);
    }
  }, [state, stage, isGm, transport, runStaggeredMonsterRolls, triggerLockAndFlyUp, onCompleteLocal]);

  // Escape key closes modal + auto-focus primary Roll CTA when entering interactive stage
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (transport === "owlbear") {
          void closeCombatCutInModalInObr();
        } else {
          onCompleteLocal?.();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [transport, onCompleteLocal]);

  useEffect(() => {
    if (stage === "rolling") {
      rollCtaRef.current?.focus();
    }
  }, [stage]);

  // Identify local player's controlled hero token(s)
  const localSettings = typeof window !== "undefined" ? loadSettings() : null;
  const localChar = typeof window !== "undefined" ? loadCharacter() : null;

  const myUnrolledHeroes = state.combatants.filter((c) => {
    if (c.isEnemy || c.hasRolled) return false;
    if (c.linkedPlayerId && c.linkedPlayerId === myPlayerId) return true;
    if (c.tokenId && ownedTokenIds.has(c.tokenId)) return true;
    if (localSettings?.linkedTokenId && c.tokenId === localSettings.linkedTokenId) return true;
    if (
      localChar?.name &&
      c.name.trim().toLowerCase() === localChar.name.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  });

  // Roll one or more hero combatants (with crisp 420ms tumbling animation)
  const handleRollHeroes = (targets: Combatant[]) => {
    if (targets.length === 0) return;

    playRollSound();
    let ticks = 0;
    const interval = setInterval(() => {
      ticks += 1;
      if (ticks < 6) {
        const fake: Record<string, number> = {};
        for (const t of targets) {
          fake[t.id] = Math.floor(Math.random() * 20) + 1 + t.initBonus;
        }
        setTumblingIds(fake);
      } else {
        clearInterval(interval);
        setTumblingIds({});
        playLandSound();

        const cur = stateRef.current;
        const targetIds = new Set(targets.map((t) => t.id));
        const updatedList = cur.combatants.map((c) => {
          if (!targetIds.has(c.id)) return c;
          const bonus =
            localChar &&
            (c.tokenId === localSettings?.linkedTokenId ||
              c.name.trim().toLowerCase() === localChar.name.trim().toLowerCase())
              ? localChar.initiative
              : c.initBonus;
          const d20 = Math.floor(Math.random() * 20) + 1;
          return { ...c, initBonus: bonus, initiative: d20 + bonus, hasRolled: true };
        });

        const rolled = sortCombatants(updatedList.filter((c) => c.hasRolled));
        const unrolled = updatedList.filter((c) => !c.hasRolled);
        setRecentInsertedId(targets[0]?.id ?? null);

        void broadcastAndSave({
          ...cur,
          combatants: [...rolled, ...unrolled],
          turnIndex: 0,
          updatedAt: Date.now(),
        });
      }
    }, 70);
  };

  // GM Force Roll remaining unrolled players (if AFK or unlinked) -> then monsters auto-trigger!
  const handleGmForceRollPlayers = async () => {
    const cur = stateRef.current;
    const unrolledHeroes = cur.combatants.filter((c) => !c.isEnemy && !c.hasRolled);
    if (unrolledHeroes.length === 0) {
      void runStaggeredMonsterRolls(cur);
      return;
    }

    playRollSound();
    const updatedList = cur.combatants.map((c) => {
      if (c.isEnemy || c.hasRolled) return c;
      const d20 = Math.floor(Math.random() * 20) + 1;
      return { ...c, initiative: d20 + c.initBonus, hasRolled: true };
    });
    const rolled = sortCombatants(updatedList.filter((c) => c.hasRolled));
    const unrolled = updatedList.filter((c) => !c.hasRolled);

    const next: CombatState = {
      ...cur,
      combatants: [...rolled, ...unrolled],
      turnIndex: 0,
      updatedAt: Date.now(),
    };
    await broadcastAndSave(next);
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
                  className="inline-block border-[3px] border-black bg-[#FACC15] px-3 py-0.5 text-xs font-black uppercase tracking-[0.22em] text-black"
                  style={{ boxShadow: "4px 4px 0 #000000" }}
                >
                  ROLL FOR INITIATIVE
                </span>
                <h2
                  className="font-display mt-1 text-3xl font-black uppercase italic leading-none tracking-wider text-white sm:text-5xl"
                  style={{
                    WebkitTextStroke: "2.5px #000000",
                    textShadow: "5px 5px 0 #000000, -2px -2px 0 #000000",
                  }}
                >
                  BATTLE START!
                </h2>
                <div
                  className="mt-1.5 inline-block max-w-full truncate border-[3px] border-black bg-black px-3 py-0.5 text-xs font-extrabold uppercase tracking-[0.18em] text-[#FACC15] sm:text-sm"
                  style={{ boxShadow: "4px 4px 0 #DC2626" }}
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

  // BEATS 2, 3, 4: Interactive Center-Screen Initiative Lineup -> Staggered Monsters -> Fly Up to Top Bar
  const rolledCards = sortCombatants(state.combatants.filter((c) => c.hasRolled));
  const pendingHeroes = state.combatants.filter((c) => !c.isEnemy && !c.hasRolled);
  const pendingEnemies = state.combatants.filter((c) => c.isEnemy && !c.hasRolled);
  const displayCards: Combatant[] = [...rolledCards, ...pendingHeroes, ...pendingEnemies];

  return (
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
          "relative flex max-h-full w-full max-w-4xl flex-col items-center gap-3 overflow-hidden rounded-2xl border border-[#D9A441]/60 bg-[#120E0D]/95 px-4 py-4 shadow-2xl backdrop-blur-md transition-all duration-500 ease-in-out",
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
          className="absolute top-2.5 right-2.5 cursor-pointer rounded-full border border-[#3E2F25] bg-[#1C1614] p-1.5 text-[#F5ECD7] shadow hover:border-[#D9A441] hover:bg-[#261E1A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
        >
          <X className="h-4 w-4" />
        </button>
        {/* Ceremony Phase Header */}
        <div className="flex flex-col items-center gap-1.5 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D9A441]/70 bg-[#120E0D]/95 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-[#D9A441] shadow-lg">
            <Swords className="h-3.5 w-3.5" />
            {stage === "rolling"
              ? "Roll For Initiative"
              : stage === "monsters"
              ? "Enemies Entering Battle…"
              : "Turn Order Locked!"}
          </span>
          <p className="rounded-full bg-[#1C1614]/90 px-3 py-0.5 text-xs font-medium text-[#F5ECD7]">
            {stage === "rolling"
              ? pendingHeroes.length > 0
                ? `Waiting on ${pendingHeroes.map((h) => h.name).join(", ")} (${pendingHeroes.length} left)`
                : "All heroes rolled — monsters rolling next!"
              : stage === "monsters"
              ? "Inserting monsters into initiative order (High → Low)…"
              : "Moving lineup to top initiative bar…"}
          </p>
        </div>

        {/* Center-Screen Sorted Portrait Lineup (High -> Low, scrollable for 8+ combatants) */}
        <div className="flex max-h-[196px] min-h-0 w-full flex-wrap items-center justify-center gap-2.5 overflow-y-auto px-2 py-1">
          {displayCards.map((c, idx) => {
            const isTumbling = tumblingIds[c.id] !== undefined;
            const isJustInserted = recentInsertedId === c.id;
            const rolled = Boolean(c.hasRolled);

            return (
              <div
                key={c.id}
                className={[
                  "relative flex h-[116px] w-[84px] flex-col overflow-hidden rounded-lg border-2 transition-all duration-300",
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

                {/* Top-Left: Rolled Initiative Number or Tumbling Roll */}
                <span
                  className={[
                    "absolute top-1 left-1 rounded px-1.5 py-0.5 text-xs font-black leading-none tabular-nums",
                    isTumbling
                      ? "animate-pulse bg-[#FACC15] text-[#120E0D]"
                      : rolled
                      ? c.isEnemy
                        ? "bg-[#C82828] text-white"
                        : "bg-[#D9A441] text-[#120E0D]"
                      : "bg-[#120E0D]/85 text-[#B5A48B]",
                  ].join(" ")}
                >
                  {isTumbling ? tumblingIds[c.id] : rolled ? c.initiative : "…"}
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

        {/* Action Bar: Player Roll CTA + Claim Fallback + GM Force Roll */}
        {stage === "rolling" && (
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
            {myUnrolledHeroes.length > 0 && (
              <button
                ref={rollCtaRef}
                type="button"
                onClick={() => handleRollHeroes(myUnrolledHeroes)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border-2 border-[#FEF08A] bg-gradient-to-b from-[#E6C880] to-[#B88E42] px-6 py-2 text-sm font-black uppercase tracking-wider text-[#120E0D] shadow-2xl transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5ECD7]"
              >
                <Dices className="h-4 w-4" />
                <span>
                  Roll Initiative ({myUnrolledHeroes.map((h) => h.name).join(", ")})
                </span>
              </button>
            )}

            {myUnrolledHeroes.length === 0 && !isGm && pendingHeroes.length > 0 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {pendingHeroes.map((hero, hIdx) => (
                  <button
                    key={hero.id}
                    ref={hIdx === 0 ? rollCtaRef : undefined}
                    type="button"
                    onClick={() => handleRollHeroes([hero])}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D9A441] bg-[#261E1A] px-3.5 py-1.5 text-xs font-bold text-[#F5ECD7] shadow hover:bg-[#382C26] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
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
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D9A441]/70 bg-[#120E0D]/92 px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#D9A441] shadow-lg hover:bg-[#261E1A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>
                  {pendingHeroes.length > 0
                    ? "Force Roll Remaining & Monsters"
                    : "Roll Monsters Now"}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
