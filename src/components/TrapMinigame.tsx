"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { Bell, Eye, Play, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { spawnFloatingDamageLabel } from "@/lib/aoeSync";
import { TRAP_BROADCAST_CHANNEL } from "@/lib/constants";
import { decodeJsonFromUrl, waitForObrReady } from "@/lib/obrSync";
import { subscribeObrTheme } from "@/lib/obrTheme";
import { playNat1Sound, playNat20Sound, playRollSound } from "@/lib/sfx";
import {
  applyDamageWithTempHp,
  extractVitalsFromItems,
  readLocalPartyVitals,
  saveLocalPartyVitals,
  upsertObrTokenVitals,
} from "@/lib/tokenSync";
import {
  broadcastTrapEvent,
  closeTrapModalInObr,
  loadLocalTrap,
  TRAP_GAME_META,
  TrapEvent,
  TrapGameType,
} from "@/lib/trapSync";
import ButtonMashGame from "./traps/ButtonMashGame";
import DinoJumpGame from "./traps/DinoJumpGame";
import FallingTrapGame from "./traps/FallingTrapGame";
import LockpickGame from "./traps/LockpickGame";
import MemoryGame from "./traps/MemoryGame";

export default function TrapMinigame() {
  const [trap, setTrap] = useState<TrapEvent | null>(() => {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("t");
      if (param) {
        const decoded = decodeJsonFromUrl<TrapEvent>(param);
        if (decoded) return decoded;
      }
    }
    return (
      loadLocalTrap() ?? {
        id: "demo-trap",
        trapName: "Swinging Scythe Snare",
        targetName: "Adventurer",
        dexBonus: 3,
        dc: 14,
        damageAmount: 14,
        gameType: "lockpick",
        skillLabel: "Sleight of Hand",
        phase: "briefing",
        timestamp: Date.now(),
      }
    );
  });

  const [myPlayerId, setMyPlayerId] = useState<string>("local");
  const [isGm, setIsGm] = useState<boolean>(true);
  const [spectatorElapsed, setSpectatorElapsed] = useState<number>(0);
  const startBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const autoCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTelemetrySentRef = useRef<number>(0);
  const actionCountRef = useRef<number>(0);
  const activeStartMsRef = useRef<number>(0);

  useEffect(() => {
    return subscribeObrTheme();
  }, []);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;

    const init = async () => {
      const ready = await waitForObrReady(3000);
      if (cancelled || !ready) return;
      let resolvedPid = "local";
      let resolvedIsGm = true;
      try {
        const [pid, role] = await Promise.all([
          OBR.player.getId(),
          OBR.player.getRole(),
        ]);
        resolvedPid = pid;
        resolvedIsGm = role === "GM";
        setMyPlayerId(pid);
        setIsGm(resolvedIsGm);
      } catch {
        // ignore
      }
      unsub = OBR.broadcast.onMessage(TRAP_BROADCAST_CHANNEL, (ev) => {
        const incoming = ev.data as TrapEvent | undefined;
        if (!incoming) return;
        setTrap((prev) => {
          if (
            prev &&
            prev.id === incoming.id &&
            prev.phase === "active" &&
            incoming.phase === "active" &&
            incoming.liveTelemetry &&
            (incoming.targetPlayerId ? incoming.targetPlayerId === resolvedPid : resolvedIsGm)
          ) {
            return prev;
          }
          return incoming;
        });
        if (incoming.phase === "active" && activeStartMsRef.current === 0) {
          activeStartMsRef.current = performance.now();
          playRollSound();
        }
        if (incoming.phase === "disarmed" || incoming.phase === "triggered") {
          if (incoming.phase === "disarmed") playNat20Sound();
          else playNat1Sound();
          if (autoCloseRef.current) clearTimeout(autoCloseRef.current);
          autoCloseRef.current = setTimeout(() => {
            void closeTrapModalInObr();
          }, 2800);
        }
      });
    };

    void init();
    return () => {
      cancelled = true;
      if (autoCloseRef.current) clearTimeout(autoCloseRef.current);
      unsub?.();
    };
  }, []);

  const isActor =
    myPlayerId === "local" ||
    (trap?.targetPlayerId ? trap.targetPlayerId === myPlayerId : isGm);

  useEffect(() => {
    if (trap?.phase !== "active") return;
    if (activeStartMsRef.current === 0) {
      activeStartMsRef.current = performance.now();
    }
    const timer = setInterval(() => {
      setSpectatorElapsed(
        Math.max(0, Math.round((performance.now() - activeStartMsRef.current) / 100) / 10)
      );
    }, 200);
    return () => clearInterval(timer);
  }, [trap?.phase]);

  const handleStartChallenge = useCallback(async () => {
    if (!trap || trap.phase !== "briefing" || !isActor) return;
    actionCountRef.current = 0;
    activeStartMsRef.current = performance.now();
    const started: TrapEvent = {
      ...trap,
      phase: "active",
      startedAt: Date.now(),
      liveTelemetry: {
        actionCount: 0,
        lastAction: "Started!",
        elapsedSec: 0,
        updatedAt: Date.now(),
      },
    };
    setTrap(started);
    playRollSound();
    await broadcastTrapEvent(started);
  }, [isActor, trap]);

  const emitLiveActivity = useCallback(
    (actionLabel: string) => {
      if (!trap || trap.phase !== "active" || !isActor) return;
      const now = performance.now();
      actionCountRef.current += 1;
      if (now - lastTelemetrySentRef.current < 240) return;
      lastTelemetrySentRef.current = now;
      const elapsedSec =
        activeStartMsRef.current > 0
          ? Math.round(((now - activeStartMsRef.current) / 1000) * 10) / 10
          : 0;
      const next: TrapEvent = {
        ...trap,
        liveTelemetry: {
          actionCount: actionCountRef.current,
          lastAction: actionLabel,
          elapsedSec,
          updatedAt: Date.now(),
        },
      };
      void broadcastTrapEvent(next);
    },
    [isActor, trap]
  );

  const handleResolve = useCallback(
    async (success: boolean) => {
      if (!trap || trap.phase !== "active" || !isActor) return;
      const resolved: TrapEvent = {
        ...trap,
        phase: success ? "disarmed" : "triggered",
      };
      setTrap(resolved);
      if (success) {
        playNat20Sound();
      } else {
        playNat1Sound();
        if (trap.tokenId) {
          if (OBR.isAvailable && OBR.isReady) {
            try {
              const items = await OBR.scene.items.getItems([trap.tokenId]);
              const vitals = extractVitalsFromItems(items)[0];
              if (vitals) {
                const { next } = applyDamageWithTempHp(vitals, trap.damageAmount);
                await upsertObrTokenVitals(next);
              }
            } catch {
              // ignore
            }
            void spawnFloatingDamageLabel(trap.tokenId, trap.damageAmount, false);
          } else {
            const list = readLocalPartyVitals();
            const idx = list.findIndex((v) => v.tokenId === trap.tokenId);
            if (idx >= 0) {
              const { next } = applyDamageWithTempHp(list[idx], trap.damageAmount);
              const updated = [...list];
              updated[idx] = next;
              saveLocalPartyVitals(updated);
            }
          }
        }
      }
      await broadcastTrapEvent(resolved);
      if (autoCloseRef.current) clearTimeout(autoCloseRef.current);
      autoCloseRef.current = setTimeout(() => {
        void closeTrapModalInObr();
      }, 2800);
    },
    [isActor, trap]
  );

  // Parent owns Escape ONLY (+ Space/Enter on briefing); child minigames own Space / Arrows / A-D while active!
  useEffect(() => {
    if (trap?.phase === "briefing" && isActor) {
      startBtnRef.current?.focus();
    } else {
      closeBtnRef.current?.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void closeTrapModalInObr();
      } else if (
        trap?.phase === "briefing" &&
        isActor &&
        (e.code === "Space" || e.key === "Enter")
      ) {
        e.preventDefault();
        void handleStartChallenge();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleStartChallenge, isActor, trap?.phase]);

  if (!trap) return null;

  const isBriefing = trap.phase === "briefing";
  const isFailed = trap.phase === "triggered";
  const isDisarmed = trap.phase === "disarmed";
  const gameType: TrapGameType = trap.gameType ?? "lockpick";
  const meta = TRAP_GAME_META[gameType];

  return (
    <div
      className="obr-theme-root fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        background: isFailed
          ? "radial-gradient(circle, rgba(239,83,80,0.3) 0%, rgba(18,20,30,0.9) 78%)"
          : "radial-gradient(circle, rgba(30,34,49,0.55) 0%, rgba(18,20,30,0.88) 80%)",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trap-modal-title"
        className="relative w-full max-w-md select-none rounded-[2px] border bg-[var(--obr-paper)] p-5 text-[var(--obr-text)] shadow-2xl transition-[transform,box-shadow,border-color] duration-300 ease-out"
        style={{
          borderColor: isFailed
            ? "var(--obr-danger)"
            : isDisarmed
            ? "var(--obr-success)"
            : "var(--obr-primary)",
          transform: isFailed ? "scale(1.02)" : "scale(1)",
        }}
      >
        <button
          ref={closeBtnRef}
          type="button"
          onClick={() => void closeTrapModalInObr()}
          className="absolute top-3 right-3 cursor-pointer rounded-md p-1.5 text-[var(--obr-text-muted)] hover:bg-[var(--obr-surface)] hover:text-[var(--obr-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obr-primary)]"
          aria-label="Close trap overlay"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-3 space-y-1.5 text-center">
          <div className="flex justify-center">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider"
              style={{
                borderColor: isFailed
                  ? "var(--obr-danger)"
                  : isDisarmed
                  ? "var(--obr-success)"
                  : isBriefing
                  ? "var(--obr-secondary)"
                  : "var(--obr-primary)",
                color: isFailed
                  ? "var(--obr-danger)"
                  : isDisarmed
                  ? "var(--obr-success)"
                  : isBriefing
                  ? "var(--obr-secondary)"
                  : "var(--obr-primary)",
              }}
            >
              {isBriefing ? (
                <>
                  <Bell className="h-3.5 w-3.5" />
                  <span>Trap Alert · Ready Check</span>
                </>
              ) : isDisarmed ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Trap Disarmed</span>
                </>
              ) : isFailed ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>Trap Sprung!</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>
                    {isActor
                      ? `${meta.label} · Live`
                      : `Spectating ${trap.targetName} · ${meta.label}`}
                  </span>
                </>
              )}
            </span>
          </div>
          <h2 id="trap-modal-title" className="text-xl font-bold tracking-tight">
            {trap.trapName}
          </h2>
          <p className="text-xs tabular-nums text-[var(--obr-text-muted)]">
            <strong className="text-[var(--obr-text)]">{trap.targetName}</strong> ·{" "}
            {trap.skillLabel ?? meta.skill}{" "}
            {trap.dexBonus >= 0 ? `+${trap.dexBonus}` : trap.dexBonus} vs DC {trap.dc} ·{" "}
            {trap.damageAmount} dmg on fail
          </p>
        </div>

        {/* BRIEFING PHASE: Notification + How to Play + Press Start */}
        {isBriefing ? (
          <div className="space-y-3">
            <div className="space-y-2 rounded-[2px] border border-[var(--obr-border)] bg-[var(--obr-bg)] p-3.5 text-xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--obr-primary)]">
                How to Play — {meta.label}
              </div>
              <p className="leading-relaxed text-[var(--obr-text)]">{meta.hint}</p>
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-[var(--obr-text-muted)]">
                <li>Everyone in the room is watching this attempt live.</li>
                <li>
                  Success avoids all damage; failing deals{" "}
                  <strong className="tabular-nums text-[var(--obr-danger)]">
                    -{trap.damageAmount} HP
                  </strong>{" "}
                  to {trap.targetName}.
                </li>
              </ul>
            </div>

            {isActor ? (
              <button
                ref={startBtnRef}
                type="button"
                onClick={() => void handleStartChallenge()}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[2px] py-2.5 text-sm font-bold tracking-wide transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obr-primary)]"
                style={{
                  background: "var(--obr-primary)",
                  color: "var(--obr-primary-contrast)",
                }}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Start Challenge</span>
              </button>
            ) : (
              <div className="flex items-center justify-center gap-2 rounded-[2px] border border-[var(--obr-border)] bg-[var(--obr-surface)] py-2.5 text-xs font-semibold text-[var(--obr-text-muted)]">
                <Eye className="h-4 w-4 text-[var(--obr-primary)]" />
                <span>Waiting for {trap.targetName} to press Start…</span>
              </div>
            )}
          </div>
        ) : trap.phase === "active" ? (
          isActor ? (
            <div
              className="space-y-2"
              onPointerDown={() => emitLiveActivity("Input")}
              onKeyDown={(e) => emitLiveActivity(e.code === "Space" ? "SPACE" : e.key.toUpperCase())}
            >
              <p className="text-center text-[11px] text-[var(--obr-text-muted)]">{meta.hint}</p>
              {gameType === "lockpick" && (
                <LockpickGame
                  dc={trap.dc}
                  skillBonus={trap.dexBonus}
                  onResolve={(ok) => void handleResolve(ok)}
                />
              )}
              {gameType === "memory" && (
                <MemoryGame
                  dc={trap.dc}
                  skillBonus={trap.dexBonus}
                  onResolve={(ok) => void handleResolve(ok)}
                />
              )}
              {gameType === "dino" && (
                <DinoJumpGame
                  dc={trap.dc}
                  skillBonus={trap.dexBonus}
                  onResolve={(ok) => void handleResolve(ok)}
                />
              )}
              {gameType === "falling" && (
                <FallingTrapGame
                  dc={trap.dc}
                  skillBonus={trap.dexBonus}
                  onResolve={(ok) => void handleResolve(ok)}
                />
              )}
              {gameType === "mash" && (
                <ButtonMashGame
                  dc={trap.dc}
                  skillBonus={trap.dexBonus}
                  onResolve={(ok) => void handleResolve(ok)}
                />
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-[2px] border border-[var(--obr-border)] bg-[var(--obr-bg)] p-4 text-center">
              <div className="flex items-center justify-center gap-2 text-xs font-bold text-[var(--obr-primary)]">
                <span className="h-2 w-2 animate-ping rounded-full bg-[var(--obr-primary)]" />
                <span>
                  {trap.targetName} is playing {meta.label} LIVE
                </span>
              </div>
              <p className="text-[11px] text-[var(--obr-text-muted)]">{meta.hint}</p>
              <div className="grid grid-cols-3 gap-2 text-center text-[11px] tabular-nums">
                <div className="rounded-md border border-[var(--obr-border)] bg-[var(--obr-paper)] p-2">
                  <div className="text-[10px] text-[var(--obr-text-muted)]">Elapsed</div>
                  <div className="font-bold text-[var(--obr-text)]">
                    {(trap.liveTelemetry?.elapsedSec ?? spectatorElapsed).toFixed(1)}s
                  </div>
                </div>
                <div className="rounded-md border border-[var(--obr-border)] bg-[var(--obr-paper)] p-2">
                  <div className="text-[10px] text-[var(--obr-text-muted)]">Inputs</div>
                  <div className="font-bold text-[var(--obr-primary)]">
                    {trap.liveTelemetry?.actionCount ?? 0}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--obr-border)] bg-[var(--obr-paper)] p-2">
                  <div className="text-[10px] text-[var(--obr-text-muted)]">Last Move</div>
                  <div className="truncate font-bold text-[var(--obr-secondary)]">
                    {trap.liveTelemetry?.lastAction ?? "Playing…"}
                  </div>
                </div>
              </div>
            </div>
          )
        ) : (
          <div
            className="rounded-[2px] border px-4 py-4 text-center text-base font-bold uppercase tracking-wider"
            style={{
              borderColor: isDisarmed ? "var(--obr-success)" : "var(--obr-danger)",
              background: isDisarmed
                ? "color-mix(in srgb, var(--obr-success) 16%, transparent)"
                : "color-mix(in srgb, var(--obr-danger) 18%, transparent)",
              color: isDisarmed ? "var(--obr-success)" : "var(--obr-danger)",
            }}
          >
            {isDisarmed
              ? "Safe! No damage taken."
              : `Took ${trap.damageAmount} damage!`}
          </div>
        )}
      </div>
    </div>
  );
}
