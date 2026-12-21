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
  computeSweetSpotWidthPct,
  isNeedleInSweetSpot,
  loadLocalTrap,
  TrapEvent,
} from "@/lib/trapSync";

export default function TrapMinigame() {
  const [trap, setTrap] = useState<TrapEvent | null>(() => {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("t");
      if (param) {
        const decoded = decodeJsonFromUrl<TrapEvent>(param);
        if (decoded) return decoded;
      }
    }
    return loadLocalTrap() ?? {
      id: "demo-trap",
      trapName: "Swinging Scythe Snare",
      targetName: "Adventurer",
      dexBonus: 3,
      dc: 14,
      damageAmount: 14,
      phase: "active",
      timestamp: Date.now(),
    };
  });

  const [myPlayerId, setMyPlayerId] = useState<string>("local");
  const [isGm, setIsGm] = useState<boolean>(true);
  const dirRef = useRef<number>(1);
  const needleRef = useRef<number>(12);
  const needleElRef = useRef<HTMLDivElement | null>(null);
  const strikeBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const autoCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const syncNeedleDom = useCallback((pos: number) => {
    needleRef.current = pos;
    if (needleElRef.current) {
      needleElRef.current.style.left = `calc(${pos}% - 3px)`;
    }
  }, []);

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
        if (typeof incoming.finalNeedlePos === "number") {
          syncNeedleDom(incoming.finalNeedlePos);
        }
        // Auto-close spectators as well once the trap resolves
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
  }, [syncNeedleDom]);

  // Smooth 60fps needle sweep via direct DOM mutation (zero React re-renders)
  useEffect(() => {
    if (!trap || trap.phase !== "active") return;
    let raf = 0;
    let last = performance.now();
    const speed = 78 + Math.max(0, trap.dc - 10) * 5; // % per second

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let next = needleRef.current + dirRef.current * speed * dt;
      if (next >= 96) {
        next = 96;
        dirRef.current = -1;
      } else if (next <= 4) {
        next = 4;
        dirRef.current = 1;
      }
      syncNeedleDom(next);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [trap, syncNeedleDom]);

  const sweetWidth = trap ? computeSweetSpotWidthPct(trap.dexBonus, trap.dc) : 22;
  // Unlinked traps are GM-only in OBR mode so every spectator cannot click at once
  const isActor =
    myPlayerId === "local" ||
    (trap?.targetPlayerId ? trap.targetPlayerId === myPlayerId : isGm);

  const handleStrike = useCallback(async () => {
    if (!trap || trap.phase !== "active" || !isActor) return;
    const pos = Math.round(needleRef.current);
    const success = isNeedleInSweetSpot(pos, sweetWidth);
    const resolved: TrapEvent = {
      ...trap,
      phase: success ? "disarmed" : "triggered",
      finalNeedlePos: pos,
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
  }, [isActor, sweetWidth, trap]);

  useEffect(() => {
    if (trap?.phase === "active" && isActor) {
      strikeBtnRef.current?.focus();
    } else {
      closeBtnRef.current?.focus();
    }
  }, [trap?.phase, isActor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        void handleStrike();
      } else if (e.key === "Escape") {
        e.preventDefault();
        void closeTrapModalInObr();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleStrike]);

  if (!trap) return null;

  const isFailed = trap.phase === "triggered";
  const isDisarmed = trap.phase === "disarmed";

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
        className="relative w-full max-w-md select-none p-5 transition-[transform,box-shadow] duration-300 ease-out"
        style={{
          background: "#120E0D",
          border: "3px solid #000000",
          transform: isFailed ? "scale(1.02)" : isDisarmed ? "scale(0.99)" : "scale(1)",
          boxShadow: isFailed
            ? "0 0 0 2px #9E1B1B, 10px 10px 0px #000000"
            : "0 0 0 2px #D9A441, 10px 10px 0px #000000",
          color: "#F5ECD7",
        }}
      >
          <button
          ref={closeBtnRef}
          type="button"
          onClick={() => void closeTrapModalInObr()}
          className="absolute top-3 right-3 cursor-pointer rounded-[2px] p-1 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
          aria-label="Close trap overlay"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Darkest Dungeon Iron Crown Header */}
        <div className="text-center space-y-1">
          <div className="flex justify-center">
            {isDisarmed ? (
              <ShieldCheck className="w-9 h-9" style={{ color: "#3CA370" }} />
            ) : (
              <ShieldAlert
                className="w-9 h-9"
                style={{ color: isFailed ? "#C93B3B" : "#E09F3E" }}
              />
            )}
          </div>
          <div className="text-[11px] font-bold uppercase tracking-[0.25em]" style={{ color: "#E09F3E" }}>
            {isFailed
              ? "STRESS · TRAP SPRUNG!"
              : isDisarmed
              ? "TRAP DISARMED"
              : "AMBUSH · TRAP TRIGGERED"}
          </div>
          <h2 id="trap-modal-title" className="font-display text-2xl font-extrabold tracking-wide">
            {trap.trapName}
          </h2>
          <p className="text-xs tabular-nums" style={{ color: "#B5A48B" }}>
            {trap.targetName} · DEX {trap.dexBonus >= 0 ? `+${trap.dexBonus}` : trap.dexBonus} vs DC{" "}
            {trap.dc} · {trap.damageAmount} dmg on fail
          </p>
        </div>

        {/* Timing Bar */}
        <div className="mt-5 space-y-2">
          <div
            className="relative h-9 w-full overflow-hidden"
            style={{
              background: "#0B090A",
              border: "2px solid #000",
              boxShadow: "inset 0 0 12px rgba(0,0,0,0.9)",
            }}
          >
            {/* Sweet Spot */}
            <div
              className="absolute top-0 bottom-0"
              style={{
                left: `${50 - sweetWidth / 2}%`,
                width: `${sweetWidth}%`,
                background: isDisarmed
                  ? "rgba(60,163,112,0.55)"
                  : "rgba(224,159,62,0.38)",
                borderLeft: "2px solid #E09F3E",
                borderRight: "2px solid #E09F3E",
              }}
            />

            {/* Moving Needle */}
            <div
              ref={needleElRef}
              className="absolute top-0 bottom-0 w-1.5 will-change-[left]"
              style={{
                left: `calc(${trap.finalNeedlePos ?? 12}% - 3px)`,
                background: isFailed ? "#C82828" : "#F5ECD7",
                boxShadow: "0 0 10px rgba(245,236,215,0.9)",
              }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#B5A48B]">
            <span>{isActor ? "Hit SPACE or click Disarm inside the amber zone" : "Spectating party member…"}</span>
            <span className="tabular-nums">Zone {sweetWidth}%</span>
          </div>
        </div>

        {/* Action Button or Result Banner */}
        <div className="mt-5">
          {trap.phase === "active" ? (
            <button
              ref={strikeBtnRef}
              type="button"
              disabled={!isActor}
              onClick={() => void handleStrike()}
              className="w-full cursor-pointer py-2.5 text-sm font-black uppercase tracking-[0.18em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441] disabled:opacity-45"
              style={{
                background: "#9E1B1B",
                color: "#F5ECD7",
                border: "2px solid #000",
                boxShadow: "4px 4px 0px #000",
              }}
            >
              {isActor ? "Disarm / Dodge Now!" : "Spectator Mode"}
            </button>
          ) : (
            <div
              className="w-full py-2.5 text-center text-sm font-black uppercase tracking-widest transition-all duration-300 ease-out"
              style={{
                background: isDisarmed ? "rgba(60,163,112,0.2)" : "rgba(201,59,59,0.28)",
                border: `2px solid ${isDisarmed ? "#3CA370" : "#C93B3B"}`,
                color: isDisarmed ? "#3CA370" : "#FCA5A5",
              }}
            >
              {isDisarmed
                ? "Click! Mechanism safely disabled."
                : `SNAP! ${trap.targetName} takes -${trap.damageAmount} HP!`}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
