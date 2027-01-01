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
import { readLocalPartyVitals } from "@/lib/tokenSync";
import { RollPayload } from "@/lib/types";
import SpellVfxOverlay from "./SpellVfxOverlay";

interface DiceArenaViewProps {
  payload: RollPayload | null;
  localPlayerId?: string;
  onRollLanded?: (payload: RollPayload) => void;
  zIndexClass?: string;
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
  zIndexClass = "z-50",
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

  // Resolve roller's portrait for room-wide Nat 20 / Nat 1 Cut-In (own banner/portrait or synced token art)
  const matchedTokenPortrait = (() => {
    if (typeof window === "undefined") return null;
    const norm = (s: string) => s.trim().toLowerCase();
    const targetName = norm(payload.playerName);
    const vitals = readLocalPartyVitals();
    const byVitals =
      vitals.find((v) => v.linkedPlayerId && v.linkedPlayerId === payload.playerId) ??
      vitals.find(
        (v) =>
          (!v.linkedPlayerId || v.linkedPlayerId === payload.playerId) &&
          norm(v.name) === targetName
      );
    if (byVitals?.imageUrl) return byVitals.imageUrl;
    const combat = readLocalCombatState();
    const byCombat =
      combat.combatants.find(
        (c) => c.linkedPlayerId && c.linkedPlayerId === payload.playerId
      ) ??
      combat.combatants.find(
        (c) =>
          (!c.linkedPlayerId || c.linkedPlayerId === payload.playerId) &&
          norm(c.name) === targetName
      );
    return byCombat?.imageUrl ?? null;
  })();

  const cutinArtUrl = cutinBanner || cutinPortrait || matchedTokenPortrait;
  const isWideCutinBanner = Boolean(cutinBanner);
  const matchedVfx = showResult && !payload.skipVfx ? matchSpellVfx(payload.actionName) : null;
  const bottomOffsetClass = "bottom-8";

  return (
    <div className={`pointer-events-none fixed inset-0 ${zIndexClass} overflow-hidden bg-transparent`}>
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

      {/* Game-Style Portrait Cut-In Banner for Nat 20 (Critical!) & Nat 1 (Fumble!) */}
      {showResult && (payload.isNat20 || payload.isNat1) && (
        <div
          key={`cutin-${payload.id}`}
          className="pointer-events-none fixed inset-0 z-[55] flex items-center justify-center overflow-hidden bg-transparent select-none"
        >
          <div className="animate-anime-cutin relative w-full">
            {/* Top Accent Slash Strip */}
            <div
              className="h-2 w-full border-y-[3px] border-black"
              style={{
                background: payload.isNat20 ? "#FACC15" : "#EF4444",
              }}
            />

            {/* Main Angled Cut-In Ribbon */}
            <div
              className="relative flex h-[132px] w-full items-center justify-center overflow-hidden border-y-[5px] border-black sm:h-[156px]"
              style={{
                background: payload.isNat20
                  ? "linear-gradient(100deg, #09090B 0%, #78350F 22%, #D97706 48%, #1C1917 80%, #09090B 100%)"
                  : "linear-gradient(100deg, #09090B 0%, #7F1D1D 24%, #B91C1C 50%, #18181B 82%, #09090B 100%)",
                boxShadow: "0 14px 0 #000000, 0 -10px 0 #000000",
              }}
            >
              {/* Animated Speed Lines & Energy / Shatter FX */}
              <svg
                aria-hidden="true"
                viewBox="0 0 1400 180"
                preserveAspectRatio="none"
                className="animate-anime-speed absolute inset-0 h-full w-[125%] opacity-90"
              >
                <polygon points="0,10 1400,2 1400,15 0,24" fill="#000000" opacity="0.55" />
                <polygon
                  points="80,34 1400,26 1400,33 80,42"
                  fill={payload.isNat20 ? "#FACC15" : "#FCA5A5"}
                  opacity="0.9"
                />
                <polygon points="0,58 1400,52 1400,66 0,70" fill="#FFFFFF" opacity="0.2" />
                <polygon points="140,86 1400,82 1400,90 140,94" fill="#000000" opacity="0.72" />
                <polygon
                  points="0,118 1400,110 1400,117 0,126"
                  fill={payload.isNat20 ? "#FDE047" : "#EF4444"}
                  opacity="0.85"
                />
                <polygon points="60,146 1400,138 1400,152 60,158" fill="#000000" opacity="0.65" />
                {payload.isNat20 ? (
                  <>
                    <polygon
                      points="180,28 265,50 240,64 340,94 225,82 248,66 165,40"
                      fill="#FEF08A"
                      stroke="#000000"
                      strokeWidth="3"
                    />
                    <polygon
                      points="1080,140 1190,104 1165,92 1275,54 1148,74 1172,90 1055,126"
                      fill="#FACC15"
                      stroke="#000000"
                      strokeWidth="3"
                    />
                  </>
                ) : (
                  <>
                    <polyline
                      points="190,20 245,62 215,96 290,150"
                      fill="none"
                      stroke="#000000"
                      strokeWidth="6"
                    />
                    <polyline
                      points="190,20 245,62 215,96 290,150"
                      fill="none"
                      stroke="#FCA5A5"
                      strokeWidth="2.5"
                    />
                    <polyline
                      points="1140,18 1095,70 1130,108 1065,158"
                      fill="none"
                      stroke="#000000"
                      strokeWidth="6"
                    />
                    <polyline
                      points="1140,18 1095,70 1130,108 1065,158"
                      fill="none"
                      stroke="#EF4444"
                      strokeWidth="2.5"
                    />
                  </>
                )}
              </svg>

              {/* Inner Cut-In Composition: Skewed Portrait Close-Up + Impact Title */}
              <div className="relative z-10 flex h-full w-full max-w-4xl items-center justify-between gap-4 px-5 sm:px-10">
                {/* Close-Up Portrait Frame */}
                <div
                  className="relative h-[116px] w-[220px] shrink-0 overflow-hidden border-[4px] border-black bg-[#09090B] sm:h-[136px] sm:w-[300px]"
                  style={{
                    clipPath: "polygon(7% 0%, 100% 0%, 93% 100%, 0% 100%)",
                    boxShadow: "8px 8px 0 #000000",
                  }}
                >
                  {cutinArtUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cutinArtUrl}
                      alt={payload.playerName}
                      className={[
                        "h-full w-full object-cover",
                        isWideCutinBanner
                          ? "scale-110 object-center"
                          : "scale-[2.2] object-[50%_24%]",
                      ].join(" ")}
                      style={{
                        filter: payload.isNat20
                          ? "contrast(1.3) saturate(1.35) brightness(1.08)"
                          : "grayscale(0.75) contrast(1.45) brightness(0.85)",
                      }}
                    />
                  ) : (
                    <svg
                      viewBox="0 0 300 136"
                      className="h-full w-full bg-[#120E0D]"
                      aria-hidden="true"
                    >
                      <polygon points="0,0 300,0 300,136 0,136" fill="#141218" />
                      <polygon points="0,16 300,0 300,44 0,64" fill="#000000" />
                      <polygon
                        points="56,58 130,74 118,88 68,80"
                        fill={payload.isNat20 ? "#FACC15" : "#EF4444"}
                        stroke="#000"
                        strokeWidth="4"
                      />
                      <polygon
                        points="244,54 170,74 182,88 232,78"
                        fill={payload.isNat20 ? "#FACC15" : "#EF4444"}
                        stroke="#000"
                        strokeWidth="4"
                      />
                      <circle cx="98" cy="75" r="5" fill="#FFFFFF" />
                      <circle cx="202" cy="74" r="5" fill="#FFFFFF" />
                    </svg>
                  )}

                  {/* Dramatic Rim-Light Scrim */}
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: payload.isNat20
                        ? "linear-gradient(115deg, rgba(0,0,0,0.4) 0%, transparent 32%, rgba(250,204,21,0.28) 54%, transparent 74%, rgba(0,0,0,0.6) 100%)"
                        : "linear-gradient(115deg, rgba(0,0,0,0.55) 0%, transparent 35%, rgba(239,68,68,0.28) 54%, transparent 74%, rgba(0,0,0,0.7) 100%)",
                    }}
                  />

                  {/* Lens Sparkle on Crit */}
                  {payload.isNat20 && (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 100 100"
                      className="pointer-events-none absolute top-3 right-8 h-12 w-12 drop-shadow-[0_0_8px_#FACC15]"
                    >
                      <polygon
                        points="50,2 56,44 98,50 56,56 50,98 44,56 2,50 44,44"
                        fill="#FEF08A"
                        stroke="#000000"
                        strokeWidth="2.5"
                      />
                    </svg>
                  )}
                </div>

                {/* Bold Skewed Impact Typography */}
                <div className="flex min-w-0 flex-1 flex-col items-start justify-center -skew-x-12">
                  <span
                    className="inline-block border-[3px] border-black px-3 py-0.5 text-xs font-black uppercase tracking-[0.22em] tabular-nums"
                    style={{
                      background: payload.isNat20 ? "#FACC15" : "#EF4444",
                      color: payload.isNat20 ? "#09090B" : "#FFFFFF",
                      boxShadow: "4px 4px 0 #000000",
                    }}
                  >
                    {payload.isNat20 ? "NATURAL 20" : "NATURAL 1"}
                  </span>
                  <h2
                    className="font-display mt-1 inline-block border-[3px] border-black bg-[#09090B]/92 px-3 py-0.5 text-2xl font-black uppercase italic leading-none tracking-wider sm:text-4xl"
                    style={{
                      color: payload.isNat20 ? "#FEF08A" : "#FCA5A5",
                      textShadow: "4px 4px 0 #000000",
                      boxShadow: "6px 6px 0 #000000",
                    }}
                  >
                    {payload.isNat20 ? "CRITICAL HIT!" : "CRITICAL FAIL!"}
                  </h2>
                  <div
                    className="mt-1.5 inline-block max-w-full truncate border-[3px] border-black bg-black px-3 py-0.5 text-xs font-extrabold uppercase tracking-[0.16em] text-[#F5ECD7]"
                    style={{
                      boxShadow: payload.isNat20
                        ? "4px 4px 0 #D97706"
                        : "4px 4px 0 #B91C1C",
                    }}
                  >
                    {payload.playerName} · {payload.actionName}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Accent Slash Strip */}
            <div
              className="h-2 w-full border-b-[3px] border-black"
              style={{
                background: payload.isNat20 ? "#D97706" : "#7F1D1D",
              }}
            />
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
