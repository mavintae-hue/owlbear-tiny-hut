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

  return (
    <div className="w-full flex justify-center px-2 pt-1 select-none">
      <div
        className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg max-w-full overflow-x-auto"
        style={{
          background: "rgba(20, 24, 28, 0.93)",
          backdropFilter: "blur(8px)",
          border: "1px solid #323A44",
          boxShadow: "0 10px 28px rgba(0, 0, 0, 0.52)",
          color: "#F0EAE0",
        }}
      >
        {/* Round Badge */}
        <div
          className="shrink-0 flex flex-col items-center justify-center px-2 py-1 rounded text-center tabular-nums"
          style={{
            background: "#1E242B",
            border: "1px solid rgba(200, 162, 90, 0.55)",
            minWidth: 46,
          }}
        >
          <span className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: "#9CA5B0" }}>
            Rnd
          </span>
          <span className="text-sm font-bold leading-none mt-0.5" style={{ color: "#E6C880" }}>
            {String(state.round).padStart(2, "0")}
          </span>
        </div>

        {/* BG3-Style Horizontal Portrait Cards */}
        <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
          {state.combatants.length === 0 ? (
            <div className="px-3 text-xs" style={{ color: "#9CA5B0" }}>
              Add combatants from Tiny Hut → Combat tab
            </div>
          ) : (
            state.combatants.map((c, idx) => {
              const isActive = idx === state.turnIndex;
              const isDowned = c.hp <= 0;
              const enemyStatus = getEnemyHpStatus(c.hp, c.maxHp);
              const pct = c.maxHp > 0 ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : 0;
              const barColor = isDowned
                ? "#C93B3B"
                : pct <= 25
                ? "#C93B3B"
                : pct <= 50
                ? "#D9822B"
                : "#3CA370";
              const hideNumbers = c.isEnemy && c.hideHpNumbers && !isGm;

              return (
                <div
                  key={c.id}
                  onClick={() => void panCameraToToken(c.tokenId)}
                  title="Click to pan camera to token"
                  className="shrink-0 relative flex flex-col rounded-md p-1 cursor-pointer transition-transform"
                  style={{
                    width: 82,
                    background: isActive ? "#232A33" : "#181D22",
                    border: isActive
                      ? "1.5px solid #E6C880"
                      : isDowned
                      ? "1px solid #C93B3B"
                      : "1px solid #323A44",
                    transform: isActive ? "translateY(-2px) scale(1.03)" : "none",
                    boxShadow: isActive ? "0 0 12px rgba(230, 200, 128, 0.28)" : "none",
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div
                      className="w-7 h-7 rounded-sm overflow-hidden flex items-center justify-center text-[11px] font-bold shrink-0"
                      style={{
                        background: c.isEnemy ? "#4A1F1F" : "#1E3A5F",
                        color: "#F0EAE0",
                        filter: isDowned ? "grayscale(1) opacity(0.65)" : "none",
                      }}
                    >
                      {c.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.imageUrl} alt={c.name} className="w-full h-full object-cover" />
                      ) : isDowned ? (
                        <Skull className="w-3.5 h-3.5" style={{ color: "#C93B3B" }} />
                      ) : (
                        c.name.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <span
                      className="text-xs font-bold tabular-nums pr-0.5"
                      style={{ color: isActive ? "#E6C880" : "#9CA5B0" }}
                    >
                      {c.initiative}
                    </span>
                  </div>

                  <div className="text-[11px] font-semibold truncate mt-0.5 leading-tight">
                    {c.name}
                  </div>

                  {isDowned ? (
                    <div
                      className="flex items-center justify-between mt-1 gap-0.5"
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
                    <>
                      <div
                        className="w-full h-1.5 rounded-sm overflow-hidden mt-1"
                        style={{ background: "#0E1115" }}
                      >
                        <div style={{ width: `${pct}%`, height: "100%", background: barColor }} />
                      </div>
                      <div className="flex items-center justify-between text-[10px] tabular-nums mt-0.5" style={{ color: "#9CA5B0" }}>
                        <span>{hideNumbers ? enemyStatus : `${c.hp}/${c.maxHp}`}</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Shield className="w-2.5 h-2.5" />
                          {c.ac}
                        </span>
                      </div>
                    </>
                  )}

                  {c.concentrationSpell && (
                    <span
                      className="absolute -top-1.5 -right-1 px-1 rounded text-[9px] font-bold flex items-center gap-0.5"
                      style={{ background: "#3FA7A3", color: "#0B1115" }}
                      title={`Concentrating: ${c.concentrationSpell}`}
                    >
                      <Sparkles className="w-2.5 h-2.5" />C
                    </span>
                  )}

                  {c.conditions.length > 0 && (
                    <span
                      className="absolute -bottom-1.5 left-1 px-1 rounded text-[9px] font-bold"
                      style={{ background: "#1E242B", border: "1px solid #D9822B", color: "#F0EAE0" }}
                      title={c.conditions
                        .map((t) => (t.roundsRemaining ? `${t.name} (${t.roundsRemaining}r)` : t.name))
                        .join(", ")}
                    >
                      {c.conditions[0].name.slice(0, 3)}
                      {c.conditions[0].roundsRemaining ? c.conditions[0].roundsRemaining : ""}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Turn Controls */}
        <div className="shrink-0 flex items-center gap-1 pl-1" style={{ borderLeft: "1px solid #323A44" }}>
          <button
            onClick={() => void updateState(advanceCombatTurn(state, -1))}
            title="Previous Turn"
            className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => void updateState(advanceCombatTurn(state, 1))}
            title="Next Turn"
            className="p-1.5 rounded cursor-pointer font-semibold text-xs flex items-center gap-0.5"
            style={{ background: "#C8A25A", color: "#14181C" }}
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          {isGm && (
            <button
              onClick={() => void updateState(rollEnemyInitiatives(state))}
              title="Auto-roll monster initiatives"
              className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
              style={{ color: "#E6C880" }}
            >
              <Dices className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => setCollapsed(true)}
            title="Collapse tracker"
            className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
            style={{ color: "#9CA5B0" }}
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          {isGm && (
            <button
              onClick={() => {
                void updateState(createEmptyCombatState());
                void closeCombatPopoversInObr();
              }}
              title="End Combat"
              className="px-1.5 py-1 rounded text-[10px] font-bold uppercase cursor-pointer"
              style={{ background: "rgba(201,59,59,0.22)", color: "#F87171", border: "1px solid #C93B3B" }}
            >
              End
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
