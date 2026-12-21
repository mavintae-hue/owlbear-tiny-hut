"use client";

import React, { useEffect, useRef, useState } from "react";
import { Dices } from "lucide-react";
import { DAMAGE_TYPE_META } from "@/lib/constants";
import { formatSigned } from "@/lib/diceEngine";
import { readLocalCombatState } from "@/lib/combatSync";
import { loadSavedBanner, loadSavedPortrait } from "@/lib/imageUtils";
import { matchSpellVfx } from "@/lib/jb2aIndex";
import {
  playLandSound,
  playNat1Sound,
  playNat20Sound,
  playRollSound,
  playSpellSound,
} from "@/lib/sfx";
import { RollPayload } from "@/lib/types";
import SpellVfxOverlay from "./SpellVfxOverlay";

interface DiceArenaViewProps {
  payload: RollPayload | null;
  localPlayerId?: string;
  onRollLanded?: (payload: RollPayload) => void;
}

interface DiceBoxInstance {
  initialize: () => Promise<void>;
  roll: (notation: string) => Promise<unknown> | void;
  clearDice?: () => void;
}

export default function DiceArenaView({
  payload,
  localPlayerId,
  onRollLanded,
}: DiceArenaViewProps) {
  const boxRef = useRef<DiceBoxInstance | null>(null);
  const currentStyleRef = useRef<string>("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onRollLandedRef = useRef(onRollLanded);
  const [settledId, setSettledId] = useState<string | null>(null);

  useEffect(() => {
    onRollLandedRef.current = onRollLanded;
  }, [onRollLanded]);

  useEffect(() => {
    if (!payload || typeof window === "undefined") return;

    let cancelled = false;
    let landed = false;
    const styleKey = `${payload.diceColor}|${payload.diceTheme}`;

    const markLanded = () => {
      if (cancelled || landed) return;
      landed = true;
      setSettledId(payload.id);
      if (payload.isNat20) playNat20Sound();
      else if (payload.isNat1) playNat1Sound();
      else if (payload.castLevel) playSpellSound();
      else playLandSound();
      onRollLandedRef.current?.(payload);
    };

    playRollSound();

    const safetyTimer = setTimeout(markLanded, 3400);

    const runRoll = async () => {
      try {
        if (!boxRef.current || currentStyleRef.current !== styleKey) {
          if (boxRef.current) {
            try {
              boxRef.current.clearDice?.();
            } catch {
              // ignore
            }
          }
          if (containerRef.current) {
            containerRef.current.innerHTML = "";
          }

          const mod = await import("@3d-dice/dice-box-threejs");
          const DiceBoxCtor = (mod.default || mod) as new (
            selector: string,
            config: Record<string, unknown>
          ) => DiceBoxInstance;

          if (cancelled) return;

          const scale = window.innerWidth >= 720 ? 118 : 94;

          const box = new DiceBoxCtor("#tinyhut-dice-box", {
            assetPath: "/dice-assets/",
            theme_customColorset: {
              name: `tinyhut_${Date.now()}`,
              foreground: "#ffffff",
              background: payload.diceColor || "#9b111e",
              outline: "#000000",
              texture: payload.diceTheme || "dragon",
              material: "glass",
              description: "Evil DM's Tiny Hut",
            },
            theme_surface: "green-felt",
            gravity_multiplier: 940,
            light_intensity: 1.25,
            baseScale: scale,
            shadows: true,
            strength: 3.6,
            throwForce: 6,
            spinForce: 6,
            settleTimeout: 2000,
            sounds: false,
          });

          await box.initialize();
          if (cancelled) return;

          boxRef.current = box;
          currentStyleRef.current = styleKey;
        }

        const activeBox = boxRef.current;
        if (!activeBox || cancelled) return;

        await activeBox.roll(payload.forcedNotation);
        markLanded();
      } catch (err) {
        console.warn("[TinyHut 3D Arena] WebGL fallback triggered:", err);
        setTimeout(markLanded, 800);
      }
    };

    void runRoll();

    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
    };
  }, [payload]);

  if (!payload) return null;

  const showResult = settledId === payload.id;
  const isOwnRoll = !localPlayerId || payload.playerId === localPlayerId;
  const cutinBanner =
    isOwnRoll && typeof window !== "undefined" ? loadSavedBanner() : null;
  const cutinPortrait =
    isOwnRoll && typeof window !== "undefined" ? loadSavedPortrait() : null;
  const matchedVfx = showResult && !payload.skipVfx ? matchSpellVfx(payload.actionName) : null;
  const combatHudActive =
    typeof window !== "undefined" && readLocalCombatState().active;
  const topOffsetClass = combatHudActive ? "top-[168px]" : "top-10";
  const bottomOffsetClass = "bottom-8";

  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden bg-transparent">
      <div id="tinyhut-dice-box" ref={containerRef} />
      {matchedVfx && (
        <SpellVfxOverlay
          key={`vfx-${payload.id}`}
          spell={matchedVfx}
          playKey={`vfx-${payload.id}`}
        />
      )}

      {!showResult && (
        <div
          className={`pointer-events-none fixed inset-x-0 ${bottomOffsetClass} flex justify-center px-4`}
        >
          <div className="inline-flex items-center gap-2.5 rounded-[2px] border-2 border-[#B89F6B] bg-[#1A1816]/95 px-4 py-2 shadow-2xl backdrop-blur-md">
            <Dices className="h-4 w-4 animate-spin motion-reduce:animate-none text-[#D9A441]" />
            <span className="text-xs font-bold text-[#F9F7F2]">
              {payload.playerName}
            </span>
            <span className="text-xs text-[#D8C5A0]">
              rolling {payload.actionName}…
            </span>
          </div>
        </div>
      )}

      {showResult && (payload.isNat20 || payload.isNat1) && payload.splashMessage && (
        <div
          key={`splash-${payload.id}`}
          className={`animate-splash-pop pointer-events-none fixed inset-x-0 ${topOffsetClass} flex justify-center px-4`}
        >
          <div
            className={[
              "rounded-[2px] border-2 px-6 py-3 text-center shadow-2xl backdrop-blur-md",
              payload.isNat20
                ? "border-[#D9A441] bg-[#1A1816]/95 text-[#FACC15]"
                : "border-[#C82828] bg-[#320B0F]/95 text-[#FCA5A5]",
            ].join(" ")}
          >
            <p className="font-display text-xs font-bold tracking-[0.2em] uppercase">
              {payload.isNat20 ? "Natural 20 — Critical!" : "Natural 1 — Fumble!"}
            </p>
            <p className="mt-0.5 text-2xl font-extrabold text-[#F9F7F2] sm:text-3xl">
              {payload.splashMessage}
            </p>
          </div>
        </div>
      )}

      {showResult && (
        <div
          key={`card-${payload.id}`}
          className={`animate-splash-pop pointer-events-none fixed inset-x-0 ${bottomOffsetClass} flex justify-center px-4`}
        >
          <div
            className={[
              "flex max-w-lg flex-col gap-1.5 overflow-hidden rounded-[2px] border-2 px-5 py-3 shadow-2xl backdrop-blur-md",
              payload.isSecret
                ? "border-[#8B1E2B] bg-[#2C090D]/95"
                : payload.isNat20
                ? "border-[#D9A441] bg-[#1A1816]/95"
                : payload.isNat1
                ? "border-[#C82828] bg-[#320B0F]/95"
                : "border-[#B89F6B] bg-[#2C2825]/95",
            ].join(" ")}
            style={
              cutinBanner
                ? {
                    backgroundImage: `linear-gradient(90deg, rgba(26,24,22,0.95) 0%, rgba(26,24,22,0.72) 100%), url(${cutinBanner})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }
                : undefined
            }
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-2.5">
                {cutinPortrait ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={cutinPortrait}
                    alt={payload.playerName}
                    className="h-9 w-9 shrink-0 rounded-[2px] border border-[#B89F6B] object-cover"
                  />
                ) : (
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: payload.playerColor }}
                  />
                )}
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-xs font-bold text-[#F9F7F2]">
                    {payload.playerName}
                  </span>
                  <span className="truncate text-xs text-[#D8C5A0]">
                    {payload.actionName}
                  </span>
                  {payload.isSecret && (
                    <span className="rounded-[2px] border border-[#8B1E2B] bg-[#5C161D] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#F9F7F2]">
                      GM Secret
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 tabular-nums">
                {payload.hitResult && (
                  <span className="text-sm font-bold text-[#D9A441]">
                    Hit {payload.hitResult.total}
                  </span>
                )}
                {payload.damageTotal !== undefined && (
                  <span className="text-xl font-black text-[#F9F7F2]">
                    {payload.damageTotal}
                  </span>
                )}
                {!payload.hitResult && payload.damageTotal === undefined && (
                  <span className="text-xl font-black text-[#F9F7F2]">
                    {payload.grandTotal}
                  </span>
                )}
              </div>
            </div>

            {payload.damageGroups && payload.damageGroups.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                {payload.damageGroups.map((grp, i) => {
                  const meta = grp.damageType ? DAMAGE_TYPE_META[grp.damageType] : null;
                  return (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 rounded-[2px] border border-white/10 px-2 py-0.5 font-semibold"
                      style={{
                        backgroundColor: meta?.bg ?? "rgba(255,255,255,0.08)",
                        color: meta?.color ?? "#F9F7F2",
                      }}
                    >
                      <span>{grp.label}</span>
                      <strong>{grp.subtotal}</strong>
                      <span className="opacity-75">
                        [{grp.rolls.join(",")}
                        {grp.crunchyBonus > 0 ? `+${grp.crunchyBonus}` : ""}]
                      </span>
                    </span>
                  );
                })}
                {typeof payload.damageFlatModifier === "number" &&
                  payload.damageFlatModifier !== 0 && (
                    <span className="rounded-[2px] bg-white/10 px-2 py-0.5 font-semibold text-[#F9F7F2]">
                      Mod {formatSigned(payload.damageFlatModifier)}
                    </span>
                  )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
