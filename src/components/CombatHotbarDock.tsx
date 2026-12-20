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
        <div className="flex items-center gap-2.5 rounded-lg border border-[#8E9EF2] bg-[#120E0D]/95 px-3 py-1.5 text-xs text-[#F5ECD7] shadow-xl">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#8E9EF2]" />
          <span className="font-semibold">{state.reactionPrompt.targetName}:</span>
          <span className="text-[#B5A48B]">{state.reactionPrompt.triggerText}</span>
          <span className="rounded bg-[#8E9EF2] px-1.5 py-0.5 font-bold text-[#120E0D]">
            {state.reactionPrompt.reactions.join(" / ")}
          </span>
          <button
            type="button"
            onClick={() => void dismissReaction()}
            className="cursor-pointer rounded p-1 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
            aria-label="Dismiss reaction prompt"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* BG3-Style Compact Bottom Combat Hotbar */}
      <div
        className="flex items-center gap-2 rounded-xl border border-[#D9A441]/40 bg-[#120E0D]/95 px-3 py-2 text-[#F5ECD7] shadow-2xl"
        style={{ backdropFilter: "blur(8px)" }}
      >
        {/* Active Character / Sheet Vitals */}
        <div className="flex items-center gap-2 border-r border-[#3E2F25] pr-2">
          <div className="flex flex-col leading-tight tabular-nums">
            <span className="max-w-[96px] truncate text-xs font-bold text-[#F5ECD7]">
              {active?.name ?? character?.name ?? "Ready"}
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-[#B5A48B]">
              <span>
                {active && !(active.isEnemy && active.hideHpNumbers)
                  ? `${active.hp}/${active.maxHp}`
                  : character
                  ? `${character.hpCurrent}/${character.hpMax}`
                  : "—"}
              </span>
              <span className="inline-flex items-center gap-0.5">
                <Shield className="h-3 w-3 text-[#D9A441]" />
                {active?.ac ?? character?.ac ?? "—"}
              </span>
            </span>
          </div>

          {/* Shape-Coded Action Economy Pips (24x24 hitboxes) */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => void toggleEconomy("actionUsed")}
              aria-label="Toggle Action"
              aria-pressed={!active?.actionUsed}
              title="Action (Circle)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
            >
              <span
                className="h-3.5 w-3.5 rounded-full transition-opacity"
                style={{
                  background: active?.actionUsed ? "transparent" : "#D9A441",
                  border: "1.5px solid #D9A441",
                  opacity: active?.actionUsed ? 0.45 : 1,
                }}
              />
            </button>
            <button
              type="button"
              onClick={() => void toggleEconomy("bonusUsed")}
              aria-label="Toggle Bonus Action"
              aria-pressed={!active?.bonusUsed}
              title="Bonus Action (Diamond)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
            >
              <span
                className="h-3 w-3 rotate-45 transition-opacity"
                style={{
                  background: active?.bonusUsed ? "transparent" : "#3FA7A3",
                  border: "1.5px solid #3FA7A3",
                  opacity: active?.bonusUsed ? 0.45 : 1,
                }}
              />
            </button>
            <button
              type="button"
              onClick={() => void toggleEconomy("reactionUsed")}
              aria-label="Toggle Reaction"
              aria-pressed={!active?.reactionUsed}
              title="Reaction (Square)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
            >
              <span
                className="h-3 w-3 rounded-[2px] transition-opacity"
                style={{
                  background: active?.reactionUsed ? "transparent" : "#8E9EF2",
                  border: "1.5px solid #8E9EF2",
                  opacity: active?.reactionUsed ? 0.45 : 1,
                }}
              />
            </button>
          </div>
        </div>

        {/* 1-5 Quick Action / Spell Hotbar Slots */}
        <div className="flex items-center gap-1.5">
          {presets.map((p, i) => {
            const firstType = p.groups[0]?.damageType ?? "custom";
            const accent = DAMAGE_TYPE_META[firstType]?.color ?? "#D9A441";
            return (
              <button
                type="button"
                key={p.id}
                onClick={() => void quickCast(p)}
                title={`${p.name} (${p.range || "Action"})`}
                className="relative flex h-12 w-12 cursor-pointer flex-col items-center justify-center rounded-md bg-[#1C1614] px-1 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
                style={{ border: `1px solid ${accent}88` }}
              >
                <span className="absolute top-0.5 left-1 text-[10px] font-bold tabular-nums text-[#B5A48B]">
                  {i + 1}
                </span>
                <Swords className="mb-0.5 h-3.5 w-3.5" style={{ color: accent }} />
                <span className="w-full truncate text-center text-[10px] font-semibold leading-tight text-[#F5ECD7]">
                  {p.name.slice(0, 7)}
                </span>
              </button>
            );
          })}
        </div>

        {/* d20 & End Turn */}
        <div className="flex items-center gap-1.5 border-l border-[#3E2F25] pl-2">
          <button
            type="button"
            onClick={() => void quickD20()}
            title="Quick d20 Roll"
            aria-label="Quick d20 Roll"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border border-[#D9A441] bg-[#1C1614] text-[#D9A441] hover:bg-[#261E1A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
          >
            <Dices className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={async () => {
              const next = advanceCombatTurn(state, 1);
              setState(next);
              await publishCombatState(next, transport);
            }}
            className="h-10 cursor-pointer rounded-md bg-[#D9A441] px-2.5 text-xs font-bold uppercase tracking-wide text-[#120E0D] hover:bg-[#E7B657] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5ECD7]"
          >
            End Turn
          </button>
        </div>
      </div>
    </div>
  );
}
