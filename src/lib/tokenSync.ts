"use client";

import OBR, { buildShape, buildText, Image, Item } from "@owlbear-rodeo/sdk";
import { TOKEN_OVERLAY_META_KEY, TOKEN_VITALS_META_KEY } from "./constants";
import { waitForObrReady } from "./obrSync";
import { TokenVitals } from "./types";

const LOCAL_PARTY_KEY = "tinyhut_local_party_vitals_v1";
const LOCAL_PARTY_BC = "tinyhut_local_party_bc_v1";

function isImageItem(item: Item): item is Image {
  return item.type === "IMAGE" && "image" in item;
}

export function extractVitalsFromItems(items: Item[]): TokenVitals[] {
  const list: TokenVitals[] = [];
  for (const item of items) {
    const raw = (item.metadata as Record<string, unknown> | undefined)?.[
      TOKEN_VITALS_META_KEY
    ] as Partial<TokenVitals> | undefined;
    if (!raw || typeof raw.maxHp !== "number") continue;
    const imgUrl = isImageItem(item) ? item.image?.url : undefined;
    list.push({
      tokenId: item.id,
      name: raw.name || item.name || "Character",
      imageUrl: raw.imageUrl || imgUrl,
      hp: Math.max(0, Math.round(raw.hp ?? raw.maxHp)),
      maxHp: Math.max(1, Math.round(raw.maxHp)),
      tempHp: Math.max(0, Math.round(raw.tempHp ?? 0)),
      ac: Math.max(0, Math.round(raw.ac ?? 10)),
      isEnemy: Boolean(raw.isEnemy),
      hiddenFromPlayers: Boolean(raw.hiddenFromPlayers),
      linkedPlayerId: raw.linkedPlayerId,
      updatedAt: raw.updatedAt ?? Date.now(),
    });
  }
  return list.sort((a, b) => Number(Boolean(a.isEnemy)) - Number(Boolean(b.isEnemy)) || a.name.localeCompare(b.name));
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
 * Updates token metadata AND redraws the attached HP bar + Temp HP + AC label directly on the map token.
 */
export async function upsertObrTokenVitals(vitals: TokenVitals): Promise<void> {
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

  const clean: TokenVitals = {
    ...vitals,
    hp: Math.max(0, Math.min(vitals.maxHp, Math.round(vitals.hp))),
    maxHp: Math.max(1, Math.round(vitals.maxHp)),
    tempHp: Math.max(0, Math.round(vitals.tempHp)),
    ac: Math.max(0, Math.round(vitals.ac)),
    updatedAt: Date.now(),
  };

  // 1. Update token's own metadata (two-way source of truth)
  await OBR.scene.items.updateItems([clean.tokenId], (drafts) => {
    for (const item of drafts) {
      item.metadata[TOKEN_VITALS_META_KEY] = clean;
    }
  });

  // 2. Redraw crisp attached HP/AC bar directly under the character token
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

    const barWidth = Math.max(110, Math.round(bounds.width * 0.96));
    const barHeight = 22;
    const barX = bounds.center.x - barWidth / 2;
    const barY = bounds.max.y + 4;
    const ratio = Math.max(0, Math.min(1, clean.hp / clean.maxHp));
    const fillWidth = Math.round(barWidth * ratio);
    const fillColor =
      ratio > 0.5 ? "#22C55E" : ratio > 0.25 ? "#E8A838" : "#E0533C";
    const visibleOnMap = !clean.hiddenFromPlayers;

    const overlayMeta = { [TOKEN_OVERLAY_META_KEY]: { parentId: clean.tokenId } };
    const newItems: Item[] = [];

    // Dark track background
    newItems.push(
      buildShape()
        .shapeType("RECTANGLE")
        .width(barWidth)
        .height(barHeight)
        .position({ x: barX, y: barY })
        .fillColor("#0F1117")
        .fillOpacity(0.9)
        .strokeColor("#283042")
        .strokeWidth(2)
        .attachedTo(clean.tokenId)
        .layer("ATTACHMENT")
        .locked(true)
        .disableHit(true)
        .disableAttachmentBehavior(["ROTATION"])
        .visible(visibleOnMap)
        .metadata(overlayMeta)
        .build()
    );

    // HP Fill bar
    if (fillWidth > 0) {
      newItems.push(
        buildShape()
          .shapeType("RECTANGLE")
          .width(fillWidth)
          .height(barHeight)
          .position({ x: barX, y: barY })
          .fillColor(fillColor)
          .fillOpacity(0.88)
          .strokeOpacity(0)
          .attachedTo(clean.tokenId)
          .layer("ATTACHMENT")
          .locked(true)
          .disableHit(true)
          .disableAttachmentBehavior(["ROTATION"])
          .visible(visibleOnMap)
          .metadata(overlayMeta)
          .build()
      );
    }

    // Cyan Temp HP top accent bar
    if (clean.tempHp > 0) {
      const tempWidth = Math.max(
        18,
        Math.min(barWidth, Math.round((clean.tempHp / clean.maxHp) * barWidth))
      );
      newItems.push(
        buildShape()
          .shapeType("RECTANGLE")
          .width(tempWidth)
          .height(5)
          .position({ x: barX, y: barY })
          .fillColor("#38BDF8")
          .fillOpacity(1)
          .strokeOpacity(0)
          .attachedTo(clean.tokenId)
          .layer("ATTACHMENT")
          .locked(true)
          .disableHit(true)
          .disableAttachmentBehavior(["ROTATION"])
          .visible(visibleOnMap)
          .metadata(overlayMeta)
          .build()
      );
    }

    // Crisp centered HP (+Temp) · AC label
    const labelText = `${clean.hp}/${clean.maxHp}${
      clean.tempHp > 0 ? ` (+${clean.tempHp})` : ""
    } · AC ${clean.ac}`;

    newItems.push(
      buildText()
        .plainText(labelText)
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
        .locked(true)
        .disableHit(true)
        .disableAttachmentBehavior(["ROTATION"])
        .visible(visibleOnMap)
        .metadata(overlayMeta)
        .build()
    );

    await OBR.scene.items.addItems(newItems);
  } catch {
    // Non-fatal if scene isn't ready yet
  }
}

/**
 * Unlinks a token from Party Vitals and deletes its attached HP/AC map bar.
 */
export async function unlinkObrTokenVitals(tokenId: string): Promise<void> {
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
}

/**
 * Links the currently selected Owlbear map token with initial vitals.
 */
export async function linkSelectedObrToken(defaults: {
  name?: string;
  hp?: number;
  maxHp?: number;
  tempHp?: number;
  ac?: number;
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
    isEnemy: defaults.isEnemy ?? existing?.isEnemy ?? false,
    hiddenFromPlayers: existing?.hiddenFromPlayers ?? false,
    linkedPlayerId: defaults.linkedPlayerId ?? existing?.linkedPlayerId,
    updatedAt: Date.now(),
  };

  await upsertObrTokenVitals(vitals);
  return vitals;
}

/**
 * Applies damage cleanly following D&D 5e rules: Temp HP absorbs damage first,
 * remaining damage reduces current HP. Returns remaining damage taken (for Concentration DC!).
 */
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
