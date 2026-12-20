"use client";

import React, { useEffect, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { Dices, Shield, Sparkles, Swords, X } from "lucide-react";
import {
  COMBAT_BROADCAST_CHANNEL,
  COMBAT_STATE_META_KEY,
  DAMAGE_TYPE_META,
  PLAYER_LAST_ROLL_META_KEY,
  ROLL_BROADCAST_CHANNEL,
} from "@/lib/constants";
import { buildComboRoll, buildD20CheckRoll, RollerIdentity } from "@/lib/diceEngine";
import {
  advanceCombatTurn,
  publishCombatState,
  readLocalCombatState,
  saveLocalCombatState,
} from "@/lib/combatSync";
import { waitForObrReady } from "@/lib/obrSync";
import { loadCharacter, loadPresets, loadSettings } from "@/lib/storage";
import { ActionPreset, CombatState, ParsedCharacter, RollPayload } from "@/lib/types";

async function dispatchQuickRoll(payload: RollPayload): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    try {
      await OBR.broadcast.sendMessage(ROLL_BROADCAST_CHANNEL, payload, {
        destination: "ALL",
      });
    } catch {
      // ignore
    }
    try {
      await OBR.player.setMetadata({ [PLAYER_LAST_ROLL_META_KEY]: payload });
    } catch {
      // ignore
    }
  }
}

export default function CombatHotbarDock() {
  const [state, setState] = useState<CombatState>(() => readLocalCombatState());
  const [presets] = useState<ActionPreset[]>(() => loadPresets().slice(0, 5));
  const [character] = useState<ParsedCharacter | null>(() => loadCharacter());
  const [transport, setTransport] = useState<"owlbear" | "local">("local");
  const [identity, setIdentity] = useState<RollerIdentity>({
    playerId: "local",
    playerName: "Adventurer",
    playerColor: "#C8A25A",
    isSecret: false,
    diceColor: "#9b111e",
    diceTheme: "dragon",
  });

  useEffect(() => {
    let unsubMeta: (() => void) | null = null;
    let unsubBc: (() => void) | null = null;
    let cancelled = false;

    const init = async () => {
      const ready = await waitForObrReady(3500);
      if (cancelled || !ready) return;
      setTransport("owlbear");
      try {
        const [playerId, playerName, playerColor, meta] = await Promise.all([
          OBR.player.getId(),
          OBR.player.getName(),
          OBR.player.getColor(),
          OBR.room.getMetadata(),
        ]);
        const s = loadSettings();
        setIdentity({
          playerId,
          playerName,
          playerColor,
          isSecret: false,
          diceColor: s.diceColor,
          diceTheme: s.diceTheme,
        });
        const remote = (meta as Record<string, unknown>)[
          COMBAT_STATE_META_KEY
        ] as CombatState | undefined;
        if (remote) {
          setState(remote);
          saveLocalCombatState(remote);
        }
      } catch {
        // ignore
      }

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
    };

    void init();

    return () => {
      cancelled = true;
      unsubMeta?.();
      unsubBc?.();
    };
  }, []);

  const active = state.combatants[state.turnIndex];

  const toggleEconomy = async (field: "actionUsed" | "bonusUsed" | "reactionUsed") => {
    if (!active) return;
    const nextCombatants = state.combatants.map((c, i) =>
      i === state.turnIndex ? { ...c, [field]: !c[field] } : c
    );
    const next = { ...state, combatants: nextCombatants };
    setState(next);
    await publishCombatState(next, transport);
  };

  const quickCast = async (preset: ActionPreset) => {
    const settings = loadSettings();
    const fullIdentity: RollerIdentity = {
      ...identity,
      isSecret: false,
      diceColor: settings.diceColor,
      diceTheme: settings.diceTheme,
    };
    const payload = buildComboRoll(
      preset,
      settings.globalHitMode,
      settings.critRule,
      fullIdentity,
      settings.buffs,
      preset.spellLevel
    );
    await dispatchQuickRoll(payload);
  };

  const quickD20 = async () => {
    const settings = loadSettings();
    const fullIdentity: RollerIdentity = {
      ...identity,
      isSecret: false,
      diceColor: settings.diceColor,
      diceTheme: settings.diceTheme,
    };
    const payload = buildD20CheckRoll(
      "Quick d20",
      0,
      settings.globalHitMode,
      "check",
      fullIdentity,
      settings.buffs
    );
    await dispatchQuickRoll(payload);
  };

  const dismissReaction = async () => {
    const next = { ...state, reactionPrompt: null };
    setState(next);
    await publishCombatState(next, transport);
  };

  return (
    <div className="w-full flex flex-col items-center justify-end px-2 pb-1 gap-1.5 select-none">
      {/* Contextual Reaction Prompt Toast */}
      {state.reactionPrompt && (
        <div
          className="flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs"
          style={{
            background: "rgba(20, 24, 28, 0.96)",
            border: "1px solid #8E9EF2",
            color: "#F0EAE0",
            boxShadow: "0 8px 20px rgba(0,0,0,0.5)",
          }}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: "#8E9EF2" }} />
          <span className="font-semibold">{state.reactionPrompt.targetName}:</span>
          <span style={{ color: "#9CA5B0" }}>{state.reactionPrompt.triggerText}</span>
          <span className="px-1.5 py-0.5 rounded font-bold" style={{ background: "#8E9EF2", color: "#14181C" }}>
            {state.reactionPrompt.reactions.join(" / ")}
          </span>
          <button
            onClick={() => void dismissReaction()}
            className="p-0.5 rounded hover:bg-white/10 cursor-pointer"
            aria-label="Dismiss reaction prompt"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* BG3-Style Compact Bottom Combat Hotbar */}
      <div
        className="flex items-center gap-2 px-3 py-2 rounded-lg"
        style={{
          background: "rgba(20, 24, 28, 0.94)",
          backdropFilter: "blur(8px)",
          border: "1px solid #323A44",
          boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)",
          color: "#F0EAE0",
        }}
      >
        {/* Active Character / Sheet Vitals */}
        <div className="flex items-center gap-2 pr-2" style={{ borderRight: "1px solid #323A44" }}>
          <div className="flex flex-col leading-tight tabular-nums">
            <span className="text-xs font-bold truncate max-w-[92px]">
              {active?.name ?? character?.name ?? "Ready"}
            </span>
            <span className="text-[11px] flex items-center gap-1.5" style={{ color: "#9CA5B0" }}>
              <span>
                {active && !(active.isEnemy && active.hideHpNumbers)
                  ? `${active.hp}/${active.maxHp}`
                  : character
                  ? `${character.hpCurrent}/${character.hpMax}`
                  : "—"}
              </span>
              <span className="inline-flex items-center gap-0.5">
                <Shield className="w-2.5 h-2.5" style={{ color: "#C8A25A" }} />
                {active?.ac ?? character?.ac ?? "—"}
              </span>
            </span>
          </div>

          {/* Shape-Coded Action Economy Pips (Click to toggle) */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => void toggleEconomy("actionUsed")}
              title="Action (Circle)"
              className="w-4 h-4 rounded-full cursor-pointer transition-opacity"
              style={{
                background: active?.actionUsed ? "transparent" : "#E5A93C",
                border: "1.5px solid #E5A93C",
                opacity: active?.actionUsed ? 0.45 : 1,
              }}
            />
            <button
              onClick={() => void toggleEconomy("bonusUsed")}
              title="Bonus Action (Diamond)"
              className="w-3.5 h-3.5 rotate-45 cursor-pointer transition-opacity mx-0.5"
              style={{
                background: active?.bonusUsed ? "transparent" : "#3FA7A3",
                border: "1.5px solid #3FA7A3",
                opacity: active?.bonusUsed ? 0.45 : 1,
              }}
            />
            <button
              onClick={() => void toggleEconomy("reactionUsed")}
              title="Reaction (Square)"
              className="w-3.5 h-3.5 rounded-[2px] cursor-pointer transition-opacity"
              style={{
                background: active?.reactionUsed ? "transparent" : "#8E9EF2",
                border: "1.5px solid #8E9EF2",
                opacity: active?.reactionUsed ? 0.45 : 1,
              }}
            />
          </div>
        </div>

        {/* 1-5 Quick Action / Spell Hotbar Slots */}
        <div className="flex items-center gap-1.5">
          {presets.map((p, i) => {
            const firstType = p.groups[0]?.damageType ?? "custom";
            const accent = DAMAGE_TYPE_META[firstType]?.color ?? "#C8A25A";
            return (
              <button
                key={p.id}
                onClick={() => void quickCast(p)}
                title={`${p.name} (${p.range || "Action"})`}
                className="relative w-12 h-12 rounded-md flex flex-col items-center justify-center px-1 cursor-pointer transition-transform hover:-translate-y-0.5"
                style={{
                  background: "#1E242B",
                  border: `1px solid ${accent}88`,
                }}
              >
                <span
                  className="absolute top-0.5 left-1 text-[9px] font-bold tabular-nums"
                  style={{ color: "#9CA5B0" }}
                >
                  {i + 1}
                </span>
                <Swords className="w-3.5 h-3.5 mb-0.5" style={{ color: accent }} />
                <span className="text-[9px] font-semibold truncate w-full text-center leading-tight">
                  {p.name.slice(0, 7)}
                </span>
              </button>
            );
          })}
        </div>

        {/* d20 & End Turn */}
        <div className="flex items-center gap-1.5 pl-2" style={{ borderLeft: "1px solid #323A44" }}>
          <button
            onClick={() => void quickD20()}
            title="Quick d20 Roll"
            className="w-10 h-10 rounded-md flex items-center justify-center cursor-pointer hover:bg-white/10"
            style={{ background: "#1E242B", border: "1px solid #C8A25A", color: "#E6C880" }}
          >
            <Dices className="w-4 h-4" />
          </button>
          <button
            onClick={async () => {
              const next = advanceCombatTurn(state, 1);
              setState(next);
              await publishCombatState(next, transport);
            }}
            className="h-10 px-2.5 rounded-md text-xs font-bold uppercase tracking-wide cursor-pointer"
            style={{ background: "#C8A25A", color: "#14181C" }}
          >
            End Turn
          </button>
        </div>
      </div>
    </div>
  );
}
