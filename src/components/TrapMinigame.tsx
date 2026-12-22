"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { ShieldAlert, ShieldCheck, X } from "lucide-react";
import { spawnFloatingDamageLabel } from "@/lib/aoeSync";
import { TRAP_BROADCAST_CHANNEL } from "@/lib/constants";
import { decodeJsonFromUrl, waitForObrReady } from "@/lib/obrSync";
import { playNat1Sound, playNat20Sound } from "@/lib/sfx";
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
        phase: "active",
        timestamp: Date.now(),
      }
    );
  });

  const [myPlayerId, setMyPlayerId] = useState<string>("local");
  const [isGm, setIsGm] = useState<boolean>(true);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const autoCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;

    const init = async () => {
      const ready = await waitForObrReady(3000);
      if (cancelled || !ready) return;
      try {
        const [pid, role] = await Promise.all([
          OBR.player.getId(),
          OBR.player.getRole(),
        ]);
        setMyPlayerId(pid);
        setIsGm(role === "GM");
      } catch {
        // ignore
      }
      unsub = OBR.broadcast.onMessage(TRAP_BROADCAST_CHANNEL, (ev) => {
        const incoming = ev.data as TrapEvent | undefined;
        if (!incoming) return;
        setTrap(incoming);
        if (incoming.phase === "disarmed" || incoming.phase === "triggered") {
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

  // Parent owns Escape ONLY; child minigames own Space / Arrows / A-D to avoid double triggers!
  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void closeTrapModalInObr();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!trap) return null;

  const isFailed = trap.phase === "triggered";
  const isDisarmed = trap.phase === "disarmed";
  const gameType: TrapGameType = trap.gameType ?? "lockpick";
  const meta = TRAP_GAME_META[gameType];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        background: isFailed
          ? "radial-gradient(circle, rgba(122,22,22,0.55) 0%, rgba(11,9,10,0.92) 78%)"
          : "radial-gradient(circle, rgba(20,16,14,0.45) 0%, rgba(11,9,10,0.88) 80%)",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trap-modal-title"
        className="relative w-full max-w-md select-none rounded-[2px] border-2 bg-[#120E0D] p-4 text-[#F5ECD7] shadow-2xl transition-[transform,box-shadow] duration-300 ease-out"
        style={{
          borderColor: isFailed ? "#C82828" : isDisarmed ? "#2E9B4B" : "#B89F6B",
          transform: isFailed ? "scale(1.02)" : "scale(1)",
        }}
      >
        <button
          ref={closeBtnRef}
          type="button"
          onClick={() => void closeTrapModalInObr()}
          className="absolute top-3 right-3 cursor-pointer rounded-[2px] p-1 text-[#B5A48B] hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
          aria-label="Close trap overlay"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-3 space-y-1 text-center">
          <div className="flex justify-center">
            {isDisarmed ? (
              <ShieldCheck className="h-8 w-8 text-[#34A853]" />
            ) : (
              <ShieldAlert
                className="h-8 w-8"
                style={{ color: isFailed ? "#C82828" : "#D9A441" }}
              />
            )}
          </div>
          <div className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-[#D9A441]">
            {isFailed
              ? "TRAP SPRUNG!"
              : isDisarmed
              ? "TRAP DISARMED"
              : `${meta.label} · ${trap.skillLabel ?? meta.skill}`}
          </div>
          <h2 id="trap-modal-title" className="font-display text-xl font-bold tracking-wide">
            {trap.trapName}
          </h2>
          <p className="text-[11px] tabular-nums text-[#B5A48B]">
            {trap.targetName} · Skill {trap.dexBonus >= 0 ? `+${trap.dexBonus}` : trap.dexBonus} vs
            DC {trap.dc} · {trap.damageAmount} dmg on fail
          </p>
        </div>

        {/* Active Minigame or Outcome / Spectator */}
        {trap.phase === "active" ? (
          isActor ? (
            <div className="space-y-2">
              <p className="text-center text-[10.5px] text-[#D8C5A0]">{meta.hint}</p>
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
            <div className="rounded-[2px] border border-[#B89F6B]/50 bg-[#1C1614] px-4 py-6 text-center text-xs text-[#D8C5A0]">
              Spectating <strong className="text-[#F5ECD7]">{trap.targetName}</strong> attempting{" "}
              <strong className="text-[#D9A441]">{meta.label}</strong>…
            </div>
          )
        ) : (
          <div
            className={[
              "rounded-[2px] border px-4 py-4 text-center font-display text-base font-bold uppercase tracking-wider",
              isDisarmed
                ? "border-[#2E9B4B] bg-[#2E9B4B]/20 text-[#86EFAC]"
                : "border-[#C82828] bg-[#9E1B1B]/25 text-[#FCA5A5]",
            ].join(" ")}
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
