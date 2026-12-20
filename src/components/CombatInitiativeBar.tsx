"use client";

import React, { useEffect, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Dices,
  Shield,
  Skull,
  Sparkles,
  Swords,
} from "lucide-react";
import {
  COMBAT_BROADCAST_CHANNEL,
  COMBAT_STATE_META_KEY,
  getEnemyHpStatus,
  PRETTY_SORDID_ROUND_KEY,
} from "@/lib/constants";
import {
  advanceCombatTurn,
  closeCombatPopoversInObr,
  createEmptyCombatState,
  extractPrettySordidCombatants,
  panCameraToToken,
  publishCombatState,
  readLocalCombatState,
  rollEnemyInitiatives,
  saveLocalCombatState,
  syncTurnToPrettySordid,
} from "@/lib/combatSync";
import { waitForObrReady } from "@/lib/obrSync";
import { playInitiativeSound } from "@/lib/sfx";
import { extractVitalsFromItems } from "@/lib/tokenSync";
import { CombatState } from "@/lib/types";

export default function CombatInitiativeBar() {
  const [state, setState] = useState<CombatState>(() => readLocalCombatState());
  const [isGm, setIsGm] = useState(false);
  const [transport, setTransport] = useState<"owlbear" | "local">("local");
  const [collapsed, setCollapsed] = useState(false);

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
        const ps = extractPrettySordidCombatants(items, prev.combatants);
        if (ps) {
          const merged: CombatState = {
            ...prev,
            active: true,
            combatants: ps.combatants,
            turnIndex: ps.turnIndex,
            updatedAt: Date.now(),
          };
          saveLocalCombatState(merged);
          return merged;
        }
        const vitals = extractVitalsFromItems(items);
        if (vitals.length === 0 || prev.combatants.length === 0) return prev;
        const byId = new Map(vitals.map((v) => [v.tokenId, v]));
        let changed = false;
        const updated = prev.combatants.map((c) => {
          const v = c.tokenId ? byId.get(c.tokenId) : undefined;
          if (!v) return c;
          if (
            v.hp === c.hp &&
            v.maxHp === c.maxHp &&
            v.tempHp === c.tempHp &&
            v.ac === c.ac &&
            Boolean(v.hiddenFromPlayers) === c.hideHpNumbers
          ) {
            return c;
          }
          changed = true;
          return {
            ...c,
            hp: v.hp,
            maxHp: v.maxHp,
            tempHp: v.tempHp,
            ac: v.ac,
            hideHpNumbers: Boolean(v.hiddenFromPlayers),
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
          const [role, meta, sceneMeta, items] = await Promise.all([
            OBR.player.getRole(),
            OBR.room.getMetadata(),
            OBR.scene.getMetadata(),
            OBR.scene.items.getItems(),
          ]);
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
            setState((prev) =>
              prev.round === psRound ? prev : { ...prev, round: psRound }
            );
          }
        });

        unsubMeta = OBR.room.onMetadataChange((meta) => {
          const remote = (meta as Record<string, unknown>)[
            COMBAT_STATE_META_KEY
          ] as CombatState | undefined;
          if (remote) {
            setState(remote);
            saveLocalCombatState(remote);
          }
        });

        unsubBc = OBR.broadcast.onMessage(COMBAT_BROADCAST_CHANNEL, (ev) => {
          const remote = ev.data as CombatState | undefined;
          if (remote) {
            setState(remote);
            saveLocalCombatState(remote);
          }
        });
      }
    };

    void init();

    return () => {
      cancelled = true;
      unsubMeta?.();
      unsubBc?.();
      unsubItems?.();
      unsubSceneMeta?.();
    };
  }, []);

  const updateState = async (next: CombatState) => {
    setState(next);
    await publishCombatState(next, transport);
    if (transport === "owlbear") {
      void syncTurnToPrettySordid(next.combatants, next.turnIndex, next.round);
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

  if (collapsed) {
    return (
      <div className="flex justify-center pt-1">
        <button
          onClick={() => setCollapsed(false)}
          className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold tracking-wide cursor-pointer"
          style={{
            background: "rgba(20, 24, 28, 0.94)",
            border: "1px solid #C8A25A",
            color: "#F0EAE0",
            boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
          }}
        >
          <Swords className="w-3.5 h-3.5" style={{ color: "#C8A25A" }} />
          <span className="tabular-nums">RND {state.round}</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const CARD_W = 68;
  const CARD_H = 94;
  const ACTIVE_W = 86;
  const ACTIVE_H = 114;
  const CARD_GAP = 8;
  const clampedTurnIdx =
    state.combatants.length > 0
      ? Math.max(0, Math.min(state.combatants.length - 1, state.turnIndex))
      : 0;
  const activeCenterPx = clampedTurnIdx * (CARD_W + CARD_GAP) + ACTIVE_W / 2;

  return (
    <div className="w-full flex justify-center px-2 pt-1 select-none">
      <div
        className="flex items-center gap-2 px-2.5 py-2 rounded-xl w-full max-w-[900px]"
        style={{
          background:
            "linear-gradient(180deg, rgba(22, 25, 30, 0.94) 0%, rgba(14, 16, 20, 0.96) 100%)",
          backdropFilter: "blur(10px)",
          border: "1px solid rgba(200, 162, 90, 0.42)",
          boxShadow:
            "0 12px 32px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(230, 200, 128, 0.16)",
          color: "#F0EAE0",
        }}
      >
        {/* Left Dock: BG3 Round Crest + GM Roll Init */}
        <div className="shrink-0 flex flex-col items-center gap-1.5 pr-2" style={{ borderRight: "1px solid rgba(200, 162, 90, 0.22)" }}>
          <div
            className="flex flex-col items-center justify-center px-2 py-1 rounded-md text-center tabular-nums"
            style={{
              background: "linear-gradient(180deg, #242932 0%, #161A20 100%)",
              border: "1px solid rgba(200, 162, 90, 0.6)",
              minWidth: 48,
            }}
          >
            <span className="text-[9px] uppercase tracking-widest font-semibold" style={{ color: "#9CA5B0" }}>
              Rnd
            </span>
            <span className="text-base font-bold leading-none mt-0.5" style={{ color: "#E6C880" }}>
              {String(state.round).padStart(2, "0")}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {isGm && (
              <button
                onClick={() => void updateState(rollEnemyInitiatives(state))}
                title="Auto-roll monster initiatives"
                className="p-1 rounded hover:bg-white/10 cursor-pointer"
                style={{ color: "#E6C880", border: "1px solid rgba(200,162,90,0.28)" }}
              >
                <Dices className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={() => setCollapsed(true)}
              title="Collapse tracker"
              className="p-1 rounded hover:bg-white/10 cursor-pointer"
              style={{ color: "#9CA5B0", border: "1px solid rgba(156,165,176,0.22)" }}
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Center-Locked Sliding BG3 Portrait Track */}
        <div
          className="relative flex-1 overflow-hidden"
          style={{
            height: 126,
            maskImage:
              "linear-gradient(to right, transparent 0%, black 26px, black calc(100% - 26px), transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to right, transparent 0%, black 26px, black calc(100% - 26px), transparent 100%)",
          }}
        >
          {state.combatants.length === 0 ? (
            <div className="w-full h-full flex items-center justify-center text-xs" style={{ color: "#9CA5B0" }}>
              Add combatants via Pretty Sordid or Tiny Hut → Party
            </div>
          ) : (
            <div
              className="absolute top-1/2 left-1/2 flex items-center will-change-transform"
              style={{
                gap: CARD_GAP,
                transform: `translate3d(${-activeCenterPx}px, -50%, 0)`,
                transition: "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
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
                  ? "#C93B3B"
                  : pct <= 25
                  ? "#C93B3B"
                  : pct <= 50
                  ? "#D9822B"
                  : "#2E9E63";
                const hideNumbers = c.isEnemy && c.hideHpNumbers && !isGm;
                const frameBorder = isActive
                  ? "#E6C880"
                  : isDowned
                  ? "#C93B3B"
                  : c.isEnemy
                  ? "rgba(201, 59, 59, 0.72)"
                  : "rgba(96, 148, 206, 0.62)";

                return (
                  <div
                    key={c.id}
                    onClick={() => void panCameraToToken(c.tokenId)}
                    title={`${c.name} — Init ${c.initiative} · AC ${c.ac} (Click to pan camera)`}
                    className="shrink-0 relative rounded-md overflow-visible cursor-pointer"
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
                      className="relative w-full h-full rounded-md overflow-hidden"
                      style={{
                        background: c.isEnemy
                          ? "linear-gradient(180deg, #3D1719 0%, #170B0D 100%)"
                          : "linear-gradient(180deg, #1A2F4A 0%, #0E1622 100%)",
                        border: isActive ? `2px solid ${frameBorder}` : `1.5px solid ${frameBorder}`,
                        boxShadow: isActive
                          ? "0 0 18px rgba(230, 200, 128, 0.48), 0 6px 16px rgba(0,0,0,0.7)"
                          : "0 4px 10px rgba(0,0,0,0.45)",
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

                      {/* Top-Left: Initiative Pill */}
                      <span
                        className="absolute top-1 left-1 px-1 py-0.5 rounded text-[10px] font-bold leading-none tabular-nums"
                        style={{
                          background: isActive ? "rgba(230, 200, 128, 0.94)" : "rgba(15, 18, 24, 0.84)",
                          color: isActive ? "#14181C" : "#E6C880",
                          border: "1px solid rgba(230, 200, 128, 0.45)",
                        }}
                      >
                        {c.initiative}
                      </span>

                      {/* Top-Right: AC Shield Badge OVER the portrait */}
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

                      {/* Concentration Badge */}
                      {c.concentrationSpell && (
                        <span
                          className="absolute top-6 right-1 px-1 py-0.5 rounded text-[8px] font-bold leading-none flex items-center gap-0.5"
                          style={{ background: "rgba(63, 167, 163, 0.92)", color: "#0B1115" }}
                          title={`Concentrating: ${c.concentrationSpell}`}
                        >
                          <Sparkles className="w-2 h-2" />C
                        </span>
                      )}

                      {/* Condition Tag */}
                      {c.conditions.length > 0 && (
                        <span
                          className="absolute top-6 left-1 px-1 py-0.5 rounded text-[8px] font-bold leading-none"
                          style={{
                            background: "rgba(20, 24, 28, 0.9)",
                            border: "1px solid #D9822B",
                            color: "#F0EAE0",
                          }}
                          title={c.conditions
                            .map((t) => (t.roundsRemaining ? `${t.name} (${t.roundsRemaining}r)` : t.name))
                            .join(", ")}
                        >
                          {c.conditions[0].name.slice(0, 3)}
                          {c.conditions[0].roundsRemaining ? c.conditions[0].roundsRemaining : ""}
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
                              onClick={() => handleDeathSavePip(c.id, "successes")}
                              title="Cycle Death Save Successes"
                              className="flex items-center gap-0.5 cursor-pointer"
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
                              onClick={() => handleDeathSavePip(c.id, "failures")}
                              title="Cycle Death Save Failures"
                              className="flex items-center gap-0.5 cursor-pointer"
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
                            className="relative w-full h-3.5 rounded-sm overflow-hidden"
                            style={{
                              background: "rgba(10, 12, 16, 0.88)",
                              border: "1px solid rgba(255, 255, 255, 0.14)",
                            }}
                          >
                            {/* HP Fill */}
                            <div
                              className="h-full transition-all duration-300"
                              style={{ width: `${pct}%`, background: barColor }}
                            />
                            {/* Temp HP Cyan Top Stripe */}
                            {tempPct > 0 && !hideNumbers && (
                              <div
                                className="absolute top-0 left-0 h-[3px]"
                                style={{ width: `${tempPct}%`, background: "#38BDF8" }}
                              />
                            )}
                            {/* Centered HP Value Over Bar */}
                            <span
                              className="absolute inset-0 flex items-center justify-center text-[9px] font-bold tabular-nums leading-none"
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

        {/* Right Dock: Prev / Next Turn + End Combat */}
        <div
          className="shrink-0 flex flex-col items-stretch gap-1.5 pl-2"
          style={{ borderLeft: "1px solid rgba(200, 162, 90, 0.22)" }}
        >
          <div className="flex items-center gap-1">
            <button
              onClick={() => void updateState(advanceCombatTurn(state, -1))}
              title="Previous Turn"
              className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
              style={{ border: "1px solid rgba(156,165,176,0.28)" }}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void updateState(advanceCombatTurn(state, 1))}
              title="Next Turn"
              className="px-2 py-1.5 rounded cursor-pointer font-bold text-xs flex items-center gap-0.5"
              style={{
                background: "linear-gradient(180deg, #E6C880 0%, #B88E42 100%)",
                color: "#14181C",
              }}
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {isGm && (
            <button
              onClick={() => {
                void updateState(createEmptyCombatState());
                void closeCombatPopoversInObr();
              }}
              title="End Combat"
              className="w-full py-1 rounded text-[10px] font-bold uppercase tracking-wider cursor-pointer"
              style={{
                background: "rgba(201,59,59,0.22)",
                color: "#F87171",
                border: "1px solid rgba(201,59,59,0.7)",
              }}
            >
              End
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
