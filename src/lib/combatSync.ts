"use client";

import OBR from "@owlbear-rodeo/sdk";
import {
  COMBAT_BROADCAST_CHANNEL,
  COMBAT_HOTBAR_POPOVER_ID,
  COMBAT_INIT_POPOVER_ID,
  COMBAT_STATE_META_KEY,
} from "./constants";
import { Combatant, CombatState, TokenVitals } from "./types";

const LOCAL_COMBAT_KEY = "tinyhut_combat_state_v1";
const LOCAL_COMBAT_BC = "tinyhut_combat_bc_v1";

export function createEmptyCombatState(): CombatState {
  return {
    active: false,
    round: 1,
    turnIndex: 0,
    combatants: [],
    reactionPrompt: null,
    updatedAt: Date.now(),
  };
}

export function sortCombatants(list: Combatant[]): Combatant[] {
  return [...list].sort((a, b) => {
    if (b.initiative !== a.initiative) return b.initiative - a.initiative;
    if (b.initBonus !== a.initBonus) return b.initBonus - a.initBonus;
    return a.name.localeCompare(b.name);
  });
}

export function combatantFromTokenVitals(
  v: TokenVitals,
  initBonus = 0,
  initiative = 0
): Combatant {
  const isEnemy = Boolean(v.isEnemy);
  return {
    id: v.tokenId,
    tokenId: v.tokenId,
    name: v.name,
    imageUrl: v.imageUrl,
    initiative,
    initBonus,
    hp: v.hp,
    maxHp: v.maxHp,
    tempHp: v.tempHp,
    ac: v.ac,
    isEnemy,
    hideHpNumbers: isEnemy,
    deathSaves: { successes: 0, failures: 0 },
    conditions: [],
    actionUsed: false,
    bonusUsed: false,
    reactionUsed: false,
    linkedPlayerId: v.linkedPlayerId,
  };
}

export function rollEnemyInitiatives(state: CombatState): CombatState {
  const updated = state.combatants.map((c) => {
    if (!c.isEnemy) return c;
    const d20 = Math.floor(Math.random() * 20) + 1;
    return { ...c, initiative: d20 + c.initBonus };
  });
  return {
    ...state,
    combatants: sortCombatants(updated),
    turnIndex: 0,
    updatedAt: Date.now(),
  };
}

export function advanceCombatTurn(state: CombatState, step: 1 | -1 = 1): CombatState {
  if (state.combatants.length === 0) return state;
  const len = state.combatants.length;
  const nextRaw = state.turnIndex + step;
  let nextRound = state.round;
  let nextIndex = nextRaw;

  if (nextRaw >= len) {
    nextIndex = 0;
    nextRound = state.round + 1;
  } else if (nextRaw < 0) {
    nextIndex = len - 1;
    nextRound = Math.max(1, state.round - 1);
  }

  const nextCombatants = state.combatants.map((c, idx) => {
    if (idx !== nextIndex) return c;
    // Reset turn economy & decrement round-based conditions when advancing forward
    const nextConditions =
      step === 1
        ? c.conditions
            .map((tag) =>
              tag.roundsRemaining === null
                ? tag
                : { ...tag, roundsRemaining: tag.roundsRemaining - 1 }
            )
            .filter((tag) => tag.roundsRemaining === null || tag.roundsRemaining > 0)
        : c.conditions;
    return {
      ...c,
      actionUsed: false,
      bonusUsed: false,
      reactionUsed: false,
      conditions: nextConditions,
    };
  });

  return {
    ...state,
    round: nextRound,
    turnIndex: nextIndex,
    combatants: nextCombatants,
    reactionPrompt: null,
    updatedAt: Date.now(),
  };
}

export function readLocalCombatState(): CombatState {
  if (typeof window === "undefined") return createEmptyCombatState();
  try {
    const raw = window.localStorage.getItem(LOCAL_COMBAT_KEY);
    if (!raw) return createEmptyCombatState();
    const parsed = JSON.parse(raw) as Partial<CombatState>;
    return {
      active: Boolean(parsed.active),
      round: typeof parsed.round === "number" ? parsed.round : 1,
      turnIndex: typeof parsed.turnIndex === "number" ? parsed.turnIndex : 0,
      combatants: Array.isArray(parsed.combatants) ? parsed.combatants : [],
      reactionPrompt: parsed.reactionPrompt ?? null,
      rollInitBannerAt: parsed.rollInitBannerAt,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return createEmptyCombatState();
  }
}

export function saveLocalCombatState(state: CombatState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_COMBAT_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export async function publishCombatState(
  state: CombatState,
  transport: "owlbear" | "local"
): Promise<void> {
  const stamped: CombatState = { ...state, updatedAt: Date.now() };
  saveLocalCombatState(stamped);

  if (transport === "owlbear" && OBR.isAvailable && OBR.isReady) {
    try {
      await OBR.broadcast.sendMessage(COMBAT_BROADCAST_CHANNEL, stamped, {
        destination: "ALL",
      });
    } catch {
      // ignore
    }
    try {
      await OBR.room.setMetadata({ [COMBAT_STATE_META_KEY]: stamped });
    } catch {
      // Non-GM players may lack room metadata write access; GM persists on broadcast.
    }
    return;
  }

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const bc = new BroadcastChannel(LOCAL_COMBAT_BC);
      bc.postMessage(stamped);
      bc.close();
    } catch {
      // ignore
    }
  }
}

export async function panCameraToToken(tokenId?: string): Promise<void> {
  if (!tokenId || !OBR.isAvailable || !OBR.isReady) return;
  try {
    const items = await OBR.scene.items.getItems([tokenId]);
    if (items.length === 0) return;
    const target = items[0];
    const bounds = {
      min: { x: target.position.x - 180, y: target.position.y - 180 },
      max: { x: target.position.x + 180, y: target.position.y + 180 },
      width: 360,
      height: 360,
      center: { x: target.position.x, y: target.position.y },
    };
    await OBR.viewport.animateToBounds(bounds);
  } catch {
    // ignore
  }
}

export async function openCombatPopoversInObr(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;

  // Always read the Owlbear Rodeo HOST viewport size (never window.innerWidth,
  // which is 440px in the extension popover or 0px in /background!).
  let vw = 1280;
  let vh = 720;
  try {
    const [hostW, hostH] = await Promise.all([
      OBR.viewport.getWidth(),
      OBR.viewport.getHeight(),
    ]);
    if (hostW > 0) vw = hostW;
    if (hostH > 0) vh = hostH;
  } catch {
    // fallback to 1280x720
  }

  const centerX = Math.round(vw / 2);

  try {
    await OBR.popover.open({
      id: COMBAT_INIT_POPOVER_ID,
      url: "/combat-bar",
      width: Math.min(820, Math.max(420, vw - 160)),
      height: 118,
      anchorPosition: { left: centerX, top: 12 },
      anchorOrigin: { horizontal: "CENTER", vertical: "TOP" },
      transformOrigin: { horizontal: "CENTER", vertical: "TOP" },
      anchorReference: "POSITION",
      hidePaper: true,
      disableClickAway: true,
      marginThreshold: 0,
    });
  } catch {
    // ignore
  }

  try {
    await OBR.popover.open({
      id: COMBAT_HOTBAR_POPOVER_ID,
      url: "/combat-hotbar",
      width: Math.min(660, Math.max(400, vw - 120)),
      height: 92,
      anchorPosition: { left: centerX, top: Math.max(160, vh - 12) },
      anchorOrigin: { horizontal: "CENTER", vertical: "BOTTOM" },
      transformOrigin: { horizontal: "CENTER", vertical: "BOTTOM" },
      anchorReference: "POSITION",
      hidePaper: true,
      disableClickAway: true,
      marginThreshold: 0,
    });
  } catch {
    // ignore
  }
}

export async function closeCombatPopoversInObr(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.popover.close(COMBAT_INIT_POPOVER_ID);
  } catch {
    // ignore
  }
  try {
    await OBR.popover.close(COMBAT_HOTBAR_POPOVER_ID);
  } catch {
    // ignore
  }
}
