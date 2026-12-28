"use client";

import OBR, { Image, Item } from "@owlbear-rodeo/sdk";
import {
  STAT_BUBBLES_META_KEY,
  TOKEN_OVERLAY_META_KEY,
  TOKEN_VITALS_META_KEY,
} from "./constants";
import { waitForObrReady } from "./obrSync";
import { AbilitySaveMap, HealthBarTheme, SaveAbility, TokenVitals } from "./types";

const SAVE_ABILITIES: readonly SaveAbility[] = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];

const SAVE_NAME_MAP: Record<string, SaveAbility> = {
  str: "STR",
  strength: "STR",
  dex: "DEX",
  dexterity: "DEX",
  con: "CON",
  constitution: "CON",
  int: "INT",
  intelligence: "INT",
  wis: "WIS",
  wisdom: "WIS",
  cha: "CHA",
  charisma: "CHA",
};

export function sanitizeAbilitySaves(raw: unknown): AbilitySaveMap | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: AbilitySaveMap = {};
  let hasAny = false;
  for (const ab of SAVE_ABILITIES) {
    const v = obj[ab];
    if (typeof v === "number" && Number.isFinite(v)) {
      out[ab] = Math.round(v);
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export function extractSavesFromCharacter(
  saves: { name: string; modifier: number }[] | undefined
): AbilitySaveMap | undefined {
  if (!saves || saves.length === 0) return undefined;
  const out: AbilitySaveMap = {};
  let hasAny = false;
  for (const s of saves) {
    const key = SAVE_NAME_MAP[s.name.trim().toLowerCase()];
    if (key && typeof s.modifier === "number" && Number.isFinite(s.modifier)) {
      out[key] = Math.round(s.modifier);
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export function abilitySavesEqual(
  a: AbilitySaveMap | undefined,
  b: AbilitySaveMap | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  for (const ab of SAVE_ABILITIES) {
    if (a[ab] !== b[ab]) return false;
  }
  return true;
}

export function getTokenSaveBonus(
  vitals: Pick<TokenVitals, "saves" | "initBonus">,
  ability: SaveAbility
): number {
  const mapped = vitals.saves?.[ability];
  if (typeof mapped === "number" && Number.isFinite(mapped)) return mapped;
  return ability === "DEX" ? vitals.initBonus ?? 0 : 0;
}

const LOCAL_PARTY_KEY = "tinyhut_local_party_vitals_v1";
const LOCAL_PARTY_BC = "tinyhut_local_party_bc_v1";

// Serialize redraws per token so rapid AC / HP edits NEVER race or invert z-index!
const tokenQueues = new Map<string, Promise<void>>();

function enqueueTokenOp(tokenId: string, fn: () => Promise<void>): Promise<void> {
  const prev = tokenQueues.get(tokenId) ?? Promise.resolve();
  const next = prev.then(fn, fn).finally(() => {
    if (tokenQueues.get(tokenId) === next) {
      tokenQueues.delete(tokenId);
    }
  });
  tokenQueues.set(tokenId, next);
  return next;
}

function isImageItem(item: Item): item is Image {
  return item.type === "IMAGE" && "image" in item;
}

export function resolveBarFillColor(
  theme: HealthBarTheme | undefined,
  hp: number,
  maxHp: number
): string {
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  switch (theme ?? "dynamic") {
    case "crimson":
      return "#C82828";
    case "emerald":
      return "#16A34A";
    case "gold":
      return "#D9A441";
    case "arcane":
      return "#8B5CF6";
    case "frost":
      return "#0EA5E9";
    case "dynamic":
    default:
      return ratio > 0.5 ? "#16A34A" : ratio > 0.25 ? "#D9A441" : "#C82828";
  }
}

export function extractVitalsFromItems(items: Item[]): TokenVitals[] {
  const list: TokenVitals[] = [];
  for (const item of items) {
    const metaObj = item.metadata as Record<string, unknown> | undefined;
    const raw = metaObj?.[TOKEN_VITALS_META_KEY] as Partial<TokenVitals> | undefined;
    const bubbles = metaObj?.[STAT_BUBBLES_META_KEY] as Record<string, unknown> | undefined;

    const hasBubbles =
      bubbles !== undefined &&
      typeof bubbles === "object" &&
      bubbles !== null &&
      (typeof bubbles["max health"] === "number" ||
        typeof bubbles["health"] === "number" ||
        typeof bubbles["armor class"] === "number");

    if (!raw?.maxHp && !hasBubbles) continue;

    const imgUrl = isImageItem(item) ? item.image?.url : undefined;
    const textLabel =
      "text" in item &&
      item.text &&
      typeof (item.text as { plainText?: string }).plainText === "string" &&
      (item.text as { plainText: string }).plainText.trim().length > 0
        ? (item.text as { plainText: string }).plainText.trim()
        : undefined;

    const bMaxHp =
      hasBubbles && typeof bubbles["max health"] === "number"
        ? bubbles["max health"]
        : undefined;
    const bHp =
      hasBubbles && typeof bubbles["health"] === "number"
        ? bubbles["health"]
        : undefined;
    const bTemp =
      hasBubbles && typeof bubbles["temporary health"] === "number"
        ? bubbles["temporary health"]
        : undefined;
    const bAc =
      hasBubbles && typeof bubbles["armor class"] === "number"
        ? bubbles["armor class"]
        : undefined;
    const bHide =
      hasBubbles && typeof bubbles["hide"] === "boolean"
        ? bubbles["hide"]
        : undefined;

    const resolvedMaxHp = Math.max(1, Math.round(bMaxHp ?? raw?.maxHp ?? bHp ?? 10));
    const resolvedHp = Math.max(0, Math.round(bHp ?? raw?.hp ?? resolvedMaxHp));

    const isEnemy = Boolean(raw?.isEnemy ?? bHide ?? false);

    list.push({
      tokenId: item.id,
      name: raw?.name || textLabel || item.name || "Character",
      imageUrl: raw?.imageUrl || imgUrl,
      hp: resolvedHp,
      maxHp: resolvedMaxHp,
      tempHp: Math.max(0, Math.round(bTemp ?? raw?.tempHp ?? 0)),
      ac: Math.max(0, Math.round(bAc ?? raw?.ac ?? 10)),
      initBonus: typeof raw?.initBonus === "number" ? raw.initBonus : undefined,
      saves: sanitizeAbilitySaves(raw?.saves),
      barTheme: raw?.barTheme ?? "dynamic",
      isEnemy,
      hiddenFromPlayers: Boolean(bHide ?? raw?.hiddenFromPlayers ?? isEnemy),
      linkedPlayerId: raw?.linkedPlayerId,
      resistances: Array.isArray(raw?.resistances) ? raw.resistances : undefined,
      immunities: Array.isArray(raw?.immunities) ? raw.immunities : undefined,
      vulnerabilities: Array.isArray(raw?.vulnerabilities) ? raw.vulnerabilities : undefined,
      updatedAt: raw?.updatedAt ?? Date.now(),
    });
  }
  return list.sort(
    (a, b) => Number(Boolean(a.isEnemy)) - Number(Boolean(b.isEnemy)) || a.name.localeCompare(b.name)
  );
}

export function readLocalPartyVitals(): TokenVitals[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_PARTY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TokenVitals[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalPartyVitals(list: TokenVitals[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_PARTY_KEY, JSON.stringify(list));
    if ("BroadcastChannel" in window) {
      const bc = new BroadcastChannel(LOCAL_PARTY_BC);
      bc.postMessage({ type: "vitals", list });
      bc.close();
    }
  } catch {
    // ignore
  }
}

/**
 * Serialized two-way update:
 * 1. Writes vitals to token metadata (never loses barTheme when AC changes!)
 * 2. Draws the HP bar OVERLAYING the bottom of the character token icon + AC shield badge
 *    on the top-right corner of the icon with explicit zIndex ordering.
 */
export function upsertObrTokenVitals(vitals: TokenVitals): Promise<void> {
  return enqueueTokenOp(vitals.tokenId, async () => {
    const ready = await waitForObrReady(3000);
    if (!ready) {
      const existing = readLocalPartyVitals();
      const idx = existing.findIndex((v) => v.tokenId === vitals.tokenId);
      const next =
        idx >= 0
          ? existing.map((v) => (v.tokenId === vitals.tokenId ? vitals : v))
          : [...existing, vitals];
      saveLocalPartyVitals(next);
      return;
    }

    const theme: HealthBarTheme = vitals.barTheme ?? "dynamic";
    const clean: TokenVitals = {
      ...vitals,
      barTheme: theme,
      hp: Math.max(0, Math.min(vitals.maxHp, Math.round(vitals.hp))),
      maxHp: Math.max(1, Math.round(vitals.maxHp)),
      tempHp: Math.max(0, Math.round(vitals.tempHp)),
      ac: Math.max(0, Math.round(vitals.ac)),
      updatedAt: Date.now(),
    };

    // 1. Always write two-way to Stat Bubbles for D&D + Tiny Hut metadata
    await OBR.scene.items.updateItems([clean.tokenId], (drafts) => {
      for (const item of drafts) {
        item.metadata[TOKEN_VITALS_META_KEY] = clean;
        const existingBubbles = item.metadata[STAT_BUBBLES_META_KEY] as
          | Record<string, unknown>
          | undefined;
        item.metadata[STAT_BUBBLES_META_KEY] = {
          ...(existingBubbles && typeof existingBubbles === "object"
            ? existingBubbles
            : {}),
          health: clean.hp,
          "max health": clean.maxHp,
          "temporary health": clean.tempHp,
          "armor class": clean.ac,
          hide: Boolean(clean.hiddenFromPlayers),
        };
      }
    });

    // 2. Clean up any legacy Tiny Hut map overlay shapes using a targeted filter predicate
    try {
      const oldOverlayIds = (
        await OBR.scene.items.getItems((it) => {
          const meta = (it.metadata as Record<string, unknown> | undefined)?.[
            TOKEN_OVERLAY_META_KEY
          ] as { parentId?: string } | undefined;
          return meta?.parentId === clean.tokenId;
        })
      ).map((it) => it.id);

      if (oldOverlayIds.length > 0) {
        await OBR.scene.items.deleteItems(oldOverlayIds);
      }
    } catch {
      // Non-fatal if scene isn't ready
    }
  });
}

export function unlinkObrTokenVitals(tokenId: string): Promise<void> {
  return enqueueTokenOp(tokenId, async () => {
    const ready = await waitForObrReady(3000);
    if (!ready) {
      saveLocalPartyVitals(readLocalPartyVitals().filter((v) => v.tokenId !== tokenId));
      return;
    }

    await OBR.scene.items.updateItems([tokenId], (drafts) => {
      for (const item of drafts) {
        delete item.metadata[TOKEN_VITALS_META_KEY];
      }
    });

    try {
      const oldIds = (
        await OBR.scene.items.getItems((it) => {
          const meta = (it.metadata as Record<string, unknown> | undefined)?.[
            TOKEN_OVERLAY_META_KEY
          ] as { parentId?: string } | undefined;
          return meta?.parentId === tokenId;
        })
      ).map((it) => it.id);
      if (oldIds.length > 0) {
        await OBR.scene.items.deleteItems(oldIds);
      }
    } catch {
      // ignore
    }
  });
}

export async function linkSelectedObrToken(defaults: {
  name?: string;
  hp?: number;
  maxHp?: number;
  tempHp?: number;
  ac?: number;
  initBonus?: number;
  saves?: AbilitySaveMap;
  barTheme?: HealthBarTheme;
  isEnemy?: boolean;
  linkedPlayerId?: string;
}): Promise<TokenVitals | null> {
  const ready = await waitForObrReady(3000);
  if (!ready) return null;

  const selection = await OBR.player.getSelection();
  if (!selection || selection.length === 0) return null;

  const selectedItems = await OBR.scene.items.getItems(selection);
  const token =
    selectedItems.find((i) => i.layer === "CHARACTER") ?? selectedItems[0];
  if (!token) return null;

  const existing = (token.metadata as Record<string, unknown> | undefined)?.[
    TOKEN_VITALS_META_KEY
  ] as Partial<TokenVitals> | undefined;

  const imgUrl = isImageItem(token) ? token.image?.url : undefined;
  const maxHp = Math.max(1, defaults.maxHp ?? existing?.maxHp ?? 30);
  const hp = Math.max(0, Math.min(maxHp, defaults.hp ?? existing?.hp ?? maxHp));

  const vitals: TokenVitals = {
    tokenId: token.id,
    name: defaults.name || existing?.name || token.name || "Hero",
    imageUrl: imgUrl || existing?.imageUrl,
    hp,
    maxHp,
    tempHp: defaults.tempHp ?? existing?.tempHp ?? 0,
    ac: defaults.ac ?? existing?.ac ?? 14,
    initBonus: defaults.initBonus ?? existing?.initBonus,
    saves: sanitizeAbilitySaves(defaults.saves ?? existing?.saves),
    barTheme: defaults.barTheme ?? existing?.barTheme ?? "dynamic",
    isEnemy: defaults.isEnemy ?? existing?.isEnemy ?? false,
    hiddenFromPlayers:
      existing?.hiddenFromPlayers ?? Boolean(defaults.isEnemy ?? existing?.isEnemy ?? false),
    linkedPlayerId: defaults.linkedPlayerId ?? existing?.linkedPlayerId,
    updatedAt: Date.now(),
  };

  await upsertObrTokenVitals(vitals);
  return vitals;
}

export function applyDamageWithTempHp(
  vitals: TokenVitals,
  damageAmount: number
): { next: TokenVitals; totalDamageTaken: number } {
  const dmg = Math.max(0, Math.round(damageAmount));
  if (dmg <= 0) return { next: vitals, totalDamageTaken: 0 };

  const absorbedByTemp = Math.min(vitals.tempHp, dmg);
  const remainingDmg = dmg - absorbedByTemp;
  const nextTemp = vitals.tempHp - absorbedByTemp;
  const nextHp = Math.max(0, vitals.hp - remainingDmg);

  return {
    next: { ...vitals, hp: nextHp, tempHp: nextTemp, updatedAt: Date.now() },
    totalDamageTaken: dmg,
  };
}

export function applyHealing(vitals: TokenVitals, healAmount: number): TokenVitals {
  const heal = Math.max(0, Math.round(healAmount));
  return {
    ...vitals,
    hp: Math.min(vitals.maxHp, vitals.hp + heal),
    updatedAt: Date.now(),
  };
}
