"use client";

import React, { useEffect, useRef, useState } from "react";
import { Dices } from "lucide-react";
import { DAMAGE_TYPE_META } from "@/lib/constants";
import { formatSigned } from "@/lib/diceEngine";
import { RollPayload } from "@/lib/types";

interface DiceArenaViewProps {
  payload: RollPayload | null;
  /** Fired the exact moment the 3D physics dice stop bouncing (or fallback timeout) */
  onRollLanded?: (payload: RollPayload) => void;
}

interface DiceBoxInstance {
  initialize: () => Promise<void>;
  roll: (notation: string) => Promise<unknown> | void;
  clearDice?: () => void;
}

export default function DiceArenaView({ payload, onRollLanded }: DiceArenaViewProps) {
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
      onRollLandedRef.current?.(payload);
    };

    // Safety fallback so a WebGL failure never hides results forever
    const safetyTimer = setTimeout(markLanded, 4800);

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
            gravity_multiplier: 620,
            light_intensity: 1.25,
            baseScale: scale,
            shadows: true,
            strength: 2.8,
            sounds: false,
          });

          await box.initialize();
          if (cancelled) return;

          boxRef.current = box;
          currentStyleRef.current = styleKey;
        }

        const activeBox = boxRef.current;
        if (!activeBox || cancelled) return;

        // Await actual physics completion — dice stop bouncing BEFORE result & notification appear!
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

  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden bg-transparent">
      {/* Transparent 3D Three.js Dice Canvas */}
      <div id="tinyhut-dice-box" ref={containerRef} />

      {/* Suspense Rolling Banner (shown while 3D dice are tumbling — no spoilers!) */}
      {!showResult && (
        <div className="pointer-events-none fixed inset-x-0 bottom-8 flex justify-center px-4">
          <div className="inline-flex items-center gap-2.5 rounded-full border border-[#E8A838]/60 bg-[#0F1117]/90 px-4 py-2 shadow-2xl backdrop-blur-md">
            <Dices className="h-4 w-4 animate-spin text-[#E8A838]" />
            <span className="text-xs font-bold text-[#F2EFE9]">
              {payload.playerName}
            </span>
            <span className="text-xs text-[#939CAE]">
              rolling {payload.actionName}…
            </span>
          </div>
        </div>
      )}

      {/* Thai Nat 20 / Nat 1 Splash Banter — ONLY after dice stop! */}
      {showResult && (payload.isNat20 || payload.isNat1) && payload.splashMessage && (
        <div
          key={`splash-${payload.id}`}
          className="animate-splash-pop pointer-events-none fixed inset-x-0 top-10 flex justify-center px-4"
        >
          <div
            className={[
              "rounded-2xl border px-6 py-3 text-center shadow-2xl backdrop-blur-md",
              payload.isNat20
                ? "border-[#E8A838] bg-[#0F1117]/92 text-[#FACC15]"
                : "border-[#E0533C] bg-[#0F1117]/92 text-[#FCA5A5]",
            ].join(" ")}
          >
            <p className="font-display text-xs font-bold tracking-[0.2em] uppercase">
              {payload.isNat20 ? "Natural 20 — Critical!" : "Natural 1 — Fumble!"}
            </p>
            <p className="mt-0.5 text-2xl font-extrabold text-[#F2EFE9] sm:text-3xl">
              {payload.splashMessage}
            </p>
          </div>
        </div>
      )}

      {/* Bottom-center Result Pill — ONLY after dice stop! */}
      {showResult && (
        <div
          key={`card-${payload.id}`}
          className="animate-splash-pop pointer-events-none fixed inset-x-0 bottom-8 flex justify-center px-4"
        >
          <div
            className={[
              "flex max-w-lg flex-col gap-1.5 rounded-2xl border px-5 py-3 shadow-2xl backdrop-blur-md",
              payload.isSecret
                ? "border-[#8B6CE8] bg-[#0F1117]/92"
                : payload.isNat20
                ? "border-[#E8A838] bg-[#0F1117]/92"
                : payload.isNat1
                ? "border-[#E0533C] bg-[#0F1117]/92"
                : "border-[#283042] bg-[#0F1117]/90",
            ].join(" ")}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: payload.playerColor }}
                />
                <span className="text-xs font-bold text-[#F2EFE9]">
                  {payload.playerName}
                </span>
                <span className="text-xs text-[#939CAE]">{payload.actionName}</span>
                {payload.isSecret && (
                  <span className="rounded bg-[#8B6CE8]/25 px-1.5 py-0.5 text-[10px] font-bold text-[#C4B5FD]">
                    GM Secret
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 tabular-nums">
                {payload.hitResult && (
                  <span className="text-sm font-bold text-[#E8A838]">
                    Hit {payload.hitResult.total}
                  </span>
                )}
                {payload.damageTotal !== undefined && (
                  <span className="text-xl font-black text-[#F2EFE9]">
                    {payload.damageTotal}
                  </span>
                )}
                {!payload.hitResult && payload.damageTotal === undefined && (
                  <span className="text-xl font-black text-[#F2EFE9]">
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
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold"
                      style={{
                        backgroundColor: meta?.bg ?? "rgba(255,255,255,0.08)",
                        color: meta?.color ?? "#F2EFE9",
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
                    <span className="rounded-md bg-white/10 px-2 py-0.5 font-semibold text-[#F2EFE9]">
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
