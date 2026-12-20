"use client";

import OBR, { buildShape, buildText, Image, Item } from "@owlbear-rodeo/sdk";
import {
  HEALTH_BAR_THEMES,
  STAT_BUBBLES_META_KEY,
  TOKEN_OVERLAY_META_KEY,
  TOKEN_VITALS_META_KEY,
} from "./constants";
import { waitForObrReady } from "./obrSync";
import { HealthBarTheme, TokenVitals } from "./types";

const LOCAL_PARTY_KEY = "tinyhut_local_party_vitals_v1";
const LOCAL_PARTY_BC = "tinyhut_local_party_bc_v1";

// Serialize redraws per token so rapid AC / HP edits NEVER race or invert z-index!
const tokenQueues = new Map<string, Promise<void>>();

function enqueueTokenOp(tokenId: string, fn: () => Promise<void>): Promise<void> {
  const prev = tokenQueues.get(tokenId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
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

    list.push({
      tokenId: item.id,
      name: raw?.name || textLabel || item.name || "Character",
      imageUrl: raw?.imageUrl || imgUrl,
      hp: resolvedHp,
      maxHp: resolvedMaxHp,
      tempHp: Math.max(0, Math.round(bTemp ?? raw?.tempHp ?? 0)),
      ac: Math.max(0, Math.round(bAc ?? raw?.ac ?? 10)),
      barTheme: raw?.barTheme ?? "dynamic",
      isEnemy: Boolean(raw?.isEnemy ?? bHide ?? false),
      hiddenFromPlayers: Boolean(bHide ?? raw?.hiddenFromPlayers ?? false),
      linkedPlayerId: raw?.linkedPlayerId,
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

    // 1. Update token's own metadata + mirror two-way to Stat Bubbles for D&D if present
    let usesStatBubbles = false;
    await OBR.scene.items.updateItems([clean.tokenId], (drafts) => {
      for (const item of drafts) {
        item.metadata[TOKEN_VITALS_META_KEY] = clean;
        const existingBubbles = item.metadata[STAT_BUBBLES_META_KEY] as
          | Record<string, unknown>
          | undefined;
        if (existingBubbles && typeof existingBubbles === "object") {
          usesStatBubbles = true;
          item.metadata[STAT_BUBBLES_META_KEY] = {
            ...existingBubbles,
            health: clean.hp,
            "max health": clean.maxHp,
            "temporary health": clean.tempHp,
            "armor class": clean.ac,
            hide: Boolean(clean.hiddenFromPlayers),
          };
        }
      }
    });

    // If Stat Bubbles is already rendering bubbles on this token, skip duplicate Tiny Hut map bar
    if (usesStatBubbles) return;

    // 2. Cleanly delete previous overlay attachments before measuring the base token bounds
    try {
      const allItems = await OBR.scene.items.getItems();
      const oldOverlayIds = allItems
        .filter((it) => {
          const meta = (it.metadata as Record<string, unknown> | undefined)?.[
            TOKEN_OVERLAY_META_KEY
          ] as { parentId?: string } | undefined;
          return meta?.parentId === clean.tokenId;
        })
        .map((it) => it.id);

      if (oldOverlayIds.length > 0) {
        await OBR.scene.items.deleteItems(oldOverlayIds);
      }

      const bounds = await OBR.scene.items.getItemBounds([clean.tokenId]);
      if (!bounds || bounds.width <= 0) return;

      // Overlay directly on the bottom INSIDE edge of the character icon!
      const barWidth = Math.max(88, Math.round(bounds.width * 0.9));
      const barHeight = Math.max(18, Math.min(24, Math.round(bounds.height * 0.17)));
      const barX = bounds.center.x - barWidth / 2;
      const barY = bounds.max.y - barHeight - 2;

      const ratio = Math.max(0, Math.min(1, clean.hp / clean.maxHp));
      const fillWidth = Math.round(barWidth * ratio);
      const fillColor = resolveBarFillColor(theme, clean.hp, clean.maxHp);
      const themeSpec = HEALTH_BAR_THEMES[theme] ?? HEALTH_BAR_THEMES.dynamic;
      const visibleOnMap = !clean.hiddenFromPlayers;

      const overlayMeta = { [TOKEN_OVERLAY_META_KEY]: { parentId: clean.tokenId } };
      const baseZ = Date.now();
      const newItems: Item[] = [];

      // 1) Bar Track (lowest zIndex)
      newItems.push(
        buildShape()
          .shapeType("RECTANGLE")
          .width(barWidth)
          .height(barHeight)
          .position({ x: barX, y: barY })
          .fillColor(themeSpec.track)
          .fillOpacity(0.88)
          .strokeColor(themeSpec.border)
          .strokeWidth(2)
          .attachedTo(clean.tokenId)
          .layer("ATTACHMENT")
          .zIndex(baseZ + 1)
          .disableAutoZIndex(true)
          .locked(true)
          .disableHit(true)
          .disableAttachmentBehavior(["ROTATION"])
          .visible(visibleOnMap)
          .metadata(overlayMeta)
          .build()
      );

      // 2) HP Fill Bar (above track)
      if (fillWidth > 0) {
        newItems.push(
          buildShape()
            .shapeType("RECTANGLE")
            .width(fillWidth)
            .height(barHeight)
            .position({ x: barX, y: barY })
            .fillColor(fillColor)
            .fillOpacity(0.92)
            .strokeOpacity(0)
            .attachedTo(clean.tokenId)
            .layer("ATTACHMENT")
            .zIndex(baseZ + 2)
            .disableAutoZIndex(true)
            .locked(true)
            .disableHit(true)
            .disableAttachmentBehavior(["ROTATION"])
            .visible(visibleOnMap)
            .metadata(overlayMeta)
            .build()
        );
      }

      // 3) Cyan Temp HP top stripe
      if (clean.tempHp > 0) {
        const tempWidth = Math.max(
          16,
          Math.min(barWidth, Math.round((clean.tempHp / clean.maxHp) * barWidth))
        );
        newItems.push(
          buildShape()
            .shapeType("RECTANGLE")
            .width(tempWidth)
            .height(4)
            .position({ x: barX, y: barY })
            .fillColor("#38BDF8")
            .fillOpacity(1)
            .strokeOpacity(0)
            .attachedTo(clean.tokenId)
            .layer("ATTACHMENT")
            .zIndex(baseZ + 3)
            .disableAutoZIndex(true)
            .locked(true)
            .disableHit(true)
            .disableAttachmentBehavior(["ROTATION"])
            .visible(visibleOnMap)
            .metadata(overlayMeta)
            .build()
        );
      }

      // 4) Centered HP (+Temp) text overlaying the bar (shows DOWNED when 0 HP!)
      const hpText =
        clean.hp <= 0
          ? "DOWNED · 0 HP"
          : `${clean.hp}/${clean.maxHp}${
              clean.tempHp > 0 ? ` (+${clean.tempHp})` : ""
            }`;
      newItems.push(
        buildText()
          .plainText(hpText)
          .textType("PLAIN")
          .width(barWidth)
          .height(barHeight)
          .position({ x: barX, y: barY - 1 })
          .fontSize(12)
          .fontWeight(700)
          .textAlign("CENTER")
          .textAlignVertical("MIDDLE")
          .fillColor("#FFFFFF")
          .strokeColor("#000000")
          .strokeWidth(2)
          .padding(0)
          .attachedTo(clean.tokenId)
          .layer("ATTACHMENT")
          .zIndex(baseZ + 4)
          .disableAutoZIndex(true)
          .locked(true)
          .disableHit(true)
          .disableAttachmentBehavior(["ROTATION"])
          .visible(visibleOnMap)
          .metadata(overlayMeta)
          .build()
      );

      // 5) Compact AC Shield Badge overlaying top-right corner of the icon!
      const badgeW = 34;
      const badgeH = 20;
      const badgeX = bounds.max.x - badgeW - 2;
      const badgeY = bounds.min.y + 2;

      newItems.push(
        buildShape()
          .shapeType("RECTANGLE")
          .width(badgeW)
          .height(badgeH)
          .position({ x: badgeX, y: badgeY })
          .fillColor("#1C1410")
          .fillOpacity(0.92)
          .strokeColor("#D9A441")
          .strokeWidth(2)
          .attachedTo(clean.tokenId)
          .layer("ATTACHMENT")
          .zIndex(baseZ + 5)
          .disableAutoZIndex(true)
          .locked(true)
          .disableHit(true)
          .disableAttachmentBehavior(["ROTATION"])
          .visible(visibleOnMap)
          .metadata(overlayMeta)
          .build()
      );

      newItems.push(
        buildText()
          .plainText(`${clean.ac}`)
          .textType("PLAIN")
          .width(badgeW)
          .height(badgeH)
          .position({ x: badgeX, y: badgeY - 1 })
          .fontSize(11)
          .fontWeight(700)
          .textAlign("CENTER")
          .textAlignVertical("MIDDLE")
          .fillColor("#F5ECD7")
          .strokeColor("#000000")
          .strokeWidth(1.5)
          .padding(0)
          .attachedTo(clean.tokenId)
          .layer("ATTACHMENT")
          .zIndex(baseZ + 6)
          .disableAutoZIndex(true)
          .locked(true)
          .disableHit(true)
          .disableAttachmentBehavior(["ROTATION"])
          .visible(visibleOnMap)
          .metadata(overlayMeta)
          .build()
      );

      await OBR.scene.items.addItems(newItems);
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
      const allItems = await OBR.scene.items.getItems();
      const oldIds = allItems
        .filter((it) => {
          const meta = (it.metadata as Record<string, unknown> | undefined)?.[
            TOKEN_OVERLAY_META_KEY
          ] as { parentId?: string } | undefined;
          return meta?.parentId === tokenId;
        })
        .map((it) => it.id);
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
    barTheme: defaults.barTheme ?? existing?.barTheme ?? "dynamic",
    isEnemy: defaults.isEnemy ?? existing?.isEnemy ?? false,
    hiddenFromPlayers: existing?.hiddenFromPlayers ?? false,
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
