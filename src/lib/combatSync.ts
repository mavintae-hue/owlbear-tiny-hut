"use client";

import OBR, { Image, Item } from "@owlbear-rodeo/sdk";
import {
  COMBAT_BROADCAST_CHANNEL,
  COMBAT_CUTIN_MODAL_ID,
  COMBAT_HOTBAR_POPOVER_ID,
  COMBAT_INIT_POPOVER_ID,
  COMBAT_STATE_META_KEY,
  PRETTY_SORDID_META_KEY,
  PRETTY_SORDID_ROUND_KEY,
} from "./constants";
import { encodeJsonForUrl } from "./obrSync";
import { extractVitalsFromItems } from "./tokenSync";
import { Combatant, CombatState, TokenVitals } from "./types";

const LOCAL_COMBAT_KEY = "tinyhut_combat_state_v1";
export const LOCAL_COMBAT_BC = "tinyhut_combat_bc_v1";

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
    const ai = Number.isFinite(a.initiative) ? a.initiative : 0;
    const bi = Number.isFinite(b.initiative) ? b.initiative : 0;
    if (bi !== ai) return bi - ai;
    const ab = Number.isFinite(a.initBonus) ? a.initBonus : 0;
    const bb = Number.isFinite(b.initBonus) ? b.initBonus : 0;
    if (bb !== ab) return bb - ab;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Concurrency-safe merge for CombatState updates during the interactive initiative ceremony.
 * Prevents two simultaneous player rolls from clobbering each other's `hasRolled` / `initiative`.
 */
export function mergeCombatRollUpdate(
  base: CombatState,
  incoming: CombatState
): CombatState {
  // If combat turned off, only adopt if incoming is not older than current active state.
  if (!incoming.active) {
    if (base.active && incoming.updatedAt < base.updatedAt) {
      return base;
    }
    return incoming;
  }

  // If a different ceremony banner timestamp arrives, only adopt it if it is newer (or base has none).
  if (incoming.rollInitBannerAt !== base.rollInitBannerAt) {
    if (
      base.rollInitBannerAt &&
      incoming.rollInitBannerAt &&
      incoming.rollInitBannerAt < base.rollInitBannerAt
    ) {
      return base;
    }
    return incoming;
  }

  const phaseRank: Record<string, number> = {
    rolling: 1,
    "gm-monsters": 2,
    monsters: 3,
    locked: 4,
    done: 5,
  };
  const ceremonyPhases = new Set(["rolling", "gm-monsters", "monsters"]);
  if (
    base.ceremonyPhase &&
    incoming.ceremonyPhase &&
    ceremonyPhases.has(base.ceremonyPhase) &&
    ceremonyPhases.has(incoming.ceremonyPhase)
  ) {
    const baseById = new Map(base.combatants.map((c) => [c.id, c]));
    const incIds = new Set(incoming.combatants.map((c) => c.id));
    const isBaseNewer = base.updatedAt > incoming.updatedAt;
    const mergedList = incoming.combatants.map((inc) => {
      const prev = baseById.get(inc.id);
      if (!prev) return inc;
      const keepPrevRoll = prev.hasRolled && !inc.hasRolled;
      return {
        ...inc,
        hasRolled: keepPrevRoll ? true : inc.hasRolled,
        initiative: keepPrevRoll ? prev.initiative : inc.initiative,
        initBonus: keepPrevRoll || isBaseNewer ? prev.initBonus : inc.initBonus,
        // Preserve newer local HP/conditions/deathSaves when incoming is older
        ...(isBaseNewer
          ? {
              hp: prev.hp,
              tempHp: prev.tempHp,
              conditions: prev.conditions,
              deathSaves: prev.deathSaves,
              concentrationSpell: prev.concentrationSpell,
            }
          : {}),
      };
    });

    // Preserve combatants added locally during active ceremony if missing from stale incoming snapshot
    if (base.updatedAt >= incoming.updatedAt) {
      for (const prev of base.combatants) {
        if (!incIds.has(prev.id)) {
          mergedList.push(prev);
        }
      }
    }

    const rolled = sortCombatants(mergedList.filter((c) => c.hasRolled));
    const unrolled = mergedList.filter((c) => !c.hasRolled);
    const mergedPhase =
      (phaseRank[base.ceremonyPhase] ?? 0) > (phaseRank[incoming.ceremonyPhase] ?? 0)
        ? base.ceremonyPhase
        : incoming.ceremonyPhase;

    return {
      ...incoming,
      ceremonyPhase: mergedPhase,
      combatants: [...rolled, ...unrolled],
      updatedAt: Math.max(base.updatedAt, incoming.updatedAt),
    };
  }

  return incoming.updatedAt >= base.updatedAt ? incoming : base;
}

export function combatantFromTokenVitals(
  v: TokenVitals,
  initBonus?: number,
  initiative = 0
): Combatant {
  const isEnemy = Boolean(v.isEnemy);
  const resolvedInitBonus =
    typeof initBonus === "number" ? initBonus : v.initBonus ?? 0;
  return {
    id: v.tokenId,
    tokenId: v.tokenId,
    name: v.name,
    imageUrl: v.imageUrl,
    initiative,
    initBonus: resolvedInitBonus,
    hp: v.hp,
    maxHp: v.maxHp,
    tempHp: v.tempHp,
    ac: v.ac,
    isEnemy,
    hideHpNumbers: Boolean(isEnemy || v.hiddenFromPlayers),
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
    return { ...c, initiative: d20 + c.initBonus, hasRolled: true };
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
  const safeTurnIndex = Math.max(0, Math.min(len - 1, Number.isFinite(state.turnIndex) ? state.turnIndex : 0));
  const nextRaw = safeTurnIndex + step;
  let nextRound = Math.max(1, Number.isFinite(state.round) ? state.round : 1);
  let nextIndex = nextRaw;

  if (nextRaw >= len) {
    nextIndex = 0;
    nextRound += 1;
  } else if (nextRaw < 0) {
    nextIndex = len - 1;
    nextRound = Math.max(1, nextRound - 1);
  }

  const nextCombatants = state.combatants.map((c, idx) => {
    if (idx !== nextIndex || step !== 1) return c;
    // Reset turn economy & decrement round-based conditions only when advancing forward
    const nextConditions = c.conditions
      .map((tag) =>
        tag.roundsRemaining === null
          ? tag
          : { ...tag, roundsRemaining: tag.roundsRemaining - 1 }
      )
      .filter((tag) => tag.roundsRemaining === null || tag.roundsRemaining > 0);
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
      ceremonyPhase: parsed.ceremonyPhase,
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
    // Persist room metadata BEFORE broadcasting so newly opened /combat-cutin modals
    // never read stale inactive/"done" room metadata on mount.
    try {
      await OBR.room.setMetadata({ [COMBAT_STATE_META_KEY]: stamped });
    } catch {
      // Non-GM players may lack room metadata write access; GM persists on broadcast.
    }
    try {
      await OBR.broadcast.sendMessage(COMBAT_BROADCAST_CHANNEL, stamped, {
        destination: "ALL",
      });
    } catch {
      // ignore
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

  // Always read the Owlbear Rodeo HOST viewport width (never window.innerWidth,
  // which is 440px in the extension popover or 0px in /background!).
  let vw = 1280;
  try {
    const hostW = await OBR.viewport.getWidth();
    if (hostW > 0) vw = hostW;
  } catch {
    // fallback to 1280
  }

  const centerX = Math.round(vw / 2);
  // Give the portrait track generous width across all resolutions (never crush to 300px),
  // and position below Owlbear's top-center toolbar pill so buttons never overlap.
  const safeWidth = Math.min(920, Math.max(360, vw - 160));
  const safeTop = vw < 1400 ? 64 : 12;

  try {
    await OBR.popover.open({
      id: COMBAT_INIT_POPOVER_ID,
      url: "/combat-bar",
      width: safeWidth,
      height: 122,
      anchorPosition: { left: centerX, top: safeTop },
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

  // Ensure any previously opened legacy bottom hotbar is closed
  try {
    await OBR.popover.close(COMBAT_HOTBAR_POPOVER_ID);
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
  try {
    await OBR.modal.close(COMBAT_CUTIN_MODAL_ID);
  } catch {
    // ignore
  }
}

export async function openCombatCutInModalInObr(payload?: {
  id: string;
  characterName: string;
  imageUrl?: string;
  subtitle?: string;
}, bannerAt?: number): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;

  // Dedupe double-opens from both TinyHutApp and BackgroundClient for the same Start Combat click
  if (typeof window !== "undefined" && bannerAt) {
    const lockKey = `tinyhut_cutin_lock_${bannerAt}`;
    try {
      if (window.sessionStorage.getItem(lockKey)) return;
      window.sessionStorage.setItem(lockKey, "1");
    } catch {
      // ignore storage errors
    }
  }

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
    // fallback
  }

  const query = payload ? `?c=${encodeURIComponent(encodeJsonForUrl(payload))}` : "";
  try {
    // Use a bounded centered modal (NEVER fullScreen: true with pointer events enabled)
    // so Owlbear's top-left extension dock (Tiny Hut tab) remains 100% clickable!
    await OBR.modal.open({
      id: COMBAT_CUTIN_MODAL_ID,
      url: `/combat-cutin${query}`,
      width: Math.min(820, Math.max(380, vw - 260)),
      height: Math.min(500, Math.max(360, vh - 120)),
      fullScreen: false,
      hideBackdrop: true,
      hidePaper: true,
      disablePointerEvents: false,
    });
  } catch {
    // ignore
  }
}

export async function closeCombatCutInModalInObr(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.modal.close(COMBAT_CUTIN_MODAL_ID);
  } catch {
    // ignore
  }
}

/**
 * Extract combatants directly from Pretty Sordid (`com.pretty-initiative/metadata`)
 * merged live with Stat Bubbles (`com.owlbear-rodeo-bubbles-extension/metadata`) and Tiny Hut vitals.
 */
export function extractPrettySordidCombatants(
  items: Item[],
  existingCombatants: Combatant[] = []
): { combatants: Combatant[]; turnIndex: number } | null {
  const vitalsById = new Map<string, TokenVitals>();
  for (const v of extractVitalsFromItems(items)) {
    vitalsById.set(v.tokenId, v);
  }
  const existingById = new Map<string, Combatant>();
  for (const c of existingCombatants) {
    existingById.set(c.id, c);
  }

  const rawList: { combatant: Combatant; isActive: boolean }[] = [];

  for (const item of items) {
    const metaObj = item.metadata as Record<string, unknown> | undefined;
    const ps = metaObj?.[PRETTY_SORDID_META_KEY] as
      | { count?: unknown; active?: unknown }
      | undefined;
    if (!ps || typeof ps.count !== "string" || typeof ps.active !== "boolean") {
      continue;
    }

    const parsedInit = parseFloat(ps.count);
    const initiative = Number.isFinite(parsedInit) ? parsedInit : 0;
    const vitals = vitalsById.get(item.id);
    const prev = existingById.get(item.id);
    const imgUrl =
      item.type === "IMAGE" && "image" in item ? (item as Image).image?.url : undefined;
    const textLabel =
      "text" in item &&
      item.text &&
      typeof (item.text as { plainText?: string }).plainText === "string" &&
      (item.text as { plainText: string }).plainText.trim().length > 0
        ? (item.text as { plainText: string }).plainText.trim()
        : undefined;

    const isEnemy = vitals?.isEnemy ?? prev?.isEnemy ?? false;

    rawList.push({
      isActive: ps.active,
      combatant: {
        id: item.id,
        tokenId: item.id,
        name: vitals?.name || textLabel || item.name || "Combatant",
        imageUrl: vitals?.imageUrl || imgUrl || prev?.imageUrl,
        initiative,
        initBonus: vitals?.initBonus ?? prev?.initBonus ?? 0,
        hp: vitals?.hp ?? prev?.hp ?? 10,
        maxHp: vitals?.maxHp ?? prev?.maxHp ?? 10,
        tempHp: vitals?.tempHp ?? prev?.tempHp ?? 0,
        ac: vitals?.ac ?? prev?.ac ?? 10,
        isEnemy,
        hideHpNumbers: Boolean(isEnemy || vitals?.hiddenFromPlayers),
        deathSaves: prev?.deathSaves ?? { successes: 0, failures: 0 },
        conditions: prev?.conditions ?? [],
        concentrationSpell: prev?.concentrationSpell,
        actionUsed: prev?.actionUsed ?? false,
        bonusUsed: prev?.bonusUsed ?? false,
        reactionUsed: prev?.reactionUsed ?? false,
        linkedPlayerId: vitals?.linkedPlayerId ?? prev?.linkedPlayerId,
      },
    });
  }

  if (rawList.length === 0) return null;

  rawList.sort((a, b) => {
    const ai = Number.isFinite(a.combatant.initiative) ? a.combatant.initiative : 0;
    const bi = Number.isFinite(b.combatant.initiative) ? b.combatant.initiative : 0;
    if (bi !== ai) return bi - ai;
    const ab = Number.isFinite(a.combatant.initBonus) ? a.combatant.initBonus : 0;
    const bb = Number.isFinite(b.combatant.initBonus) ? b.combatant.initBonus : 0;
    if (bb !== ab) return bb - ab;
    return a.combatant.name.localeCompare(b.combatant.name);
  });

  const activeIdx = rawList.findIndex((entry) => entry.isActive);
  return {
    combatants: rawList.map((entry) => entry.combatant),
    turnIndex: activeIdx >= 0 ? activeIdx : 0,
  };
}

/**
 * Fallback helper: extract `CHARACTER`-layer IMAGE tokens from the Owlbear map
 * when neither Pretty Sordid nor Tiny Hut Party Vitals has any tokens yet.
 */
export function extractCharacterLayerCombatants(items: Item[]): Combatant[] {
  const vitalsById = new Map<string, TokenVitals>();
  for (const v of extractVitalsFromItems(items)) {
    vitalsById.set(v.tokenId, v);
  }

  const results: Combatant[] = [];
  for (const item of items) {
    if (item.type !== "IMAGE" || item.layer !== "CHARACTER") continue;
    const vitals = vitalsById.get(item.id);
    if (vitals) {
      results.push(combatantFromTokenVitals(vitals, vitals.initBonus ?? 0, 0));
      continue;
    }
    const imgUrl = "image" in item ? (item as Image).image?.url : undefined;
    const textLabel =
      "text" in item &&
      item.text &&
      typeof (item.text as { plainText?: string }).plainText === "string" &&
      (item.text as { plainText: string }).plainText.trim().length > 0
        ? (item.text as { plainText: string }).plainText.trim()
        : undefined;
    results.push({
      id: item.id,
      tokenId: item.id,
      name: textLabel || item.name || "Combatant",
      imageUrl: imgUrl,
      initiative: 0,
      initBonus: 0,
      hp: 10,
      maxHp: 10,
      tempHp: 0,
      ac: 10,
      isEnemy: false,
      hideHpNumbers: false,
      hasRolled: false,
      deathSaves: { successes: 0, failures: 0 },
      conditions: [],
      actionUsed: false,
      bonusUsed: false,
      reactionUsed: false,
    });
  }
  return results;
}

/**
 * Mirror turn advances, round updates, and rolled initiative counts back into Pretty Sordid
 * (`com.pretty-initiative/metadata`) so both trackers stay in lockstep.
 */
export async function syncTurnToPrettySordid(
  combatants: Combatant[],
  activeIndex: number,
  round: number,
  writeCounts = false
): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady || combatants.length === 0) return;
  const byTokenId = new Map<string, Combatant>();
  for (const c of combatants) {
    if (c.tokenId) byTokenId.set(c.tokenId, c);
  }
  const ids = Array.from(byTokenId.keys());
  if (ids.length === 0) return;
  const activeId = combatants[activeIndex]?.tokenId;

  try {
    await OBR.scene.items.updateItems(ids, (drafts) => {
      for (const item of drafts) {
        const c = byTokenId.get(item.id);
        if (!c) continue;
        const ps = item.metadata[PRETTY_SORDID_META_KEY] as
          | { count?: string; active?: boolean }
          | undefined;
        const shouldWriteCount = writeCounts || Boolean(c.hasRolled);
        if (shouldWriteCount) {
          item.metadata[PRETTY_SORDID_META_KEY] = {
            ...(ps ?? {}),
            count: String(c.initiative),
            active: item.id === activeId,
          };
        } else if (ps && typeof ps.count === "string") {
          item.metadata[PRETTY_SORDID_META_KEY] = {
            ...ps,
            active: item.id === activeId,
          };
        }
      }
    });
    await OBR.scene.setMetadata({ [PRETTY_SORDID_ROUND_KEY]: round });
  } catch {
    // ignore
  }
}

/**
 * Sync a single rolled Initiative total (e.g. from the Character Sheet tab)
 * directly to Pretty Sordid (`com.pretty-initiative/metadata`) on that token,
 * without overwriting the active turn or other combatants.
 */
export async function syncSingleInitiativeToPrettySordid(
  tokenId: string,
  initiative: number
): Promise<void> {
  if (!tokenId || !OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.scene.items.updateItems([tokenId], (drafts) => {
      for (const item of drafts) {
        const ps = item.metadata[PRETTY_SORDID_META_KEY] as
          | { count?: string; active?: boolean }
          | undefined;
        item.metadata[PRETTY_SORDID_META_KEY] = {
          ...(ps ?? {}),
          count: String(initiative),
          active: Boolean(ps?.active),
        };
      }
    });
  } catch {
    // ignore
  }
}
