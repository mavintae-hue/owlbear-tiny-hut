"use client";

import OBR, { buildLabel, buildShape } from "@owlbear-rodeo/sdk";
import { TOKEN_VITALS_META_KEY } from "./constants";
import { SpellVfxEntry } from "./jb2aIndex";
import { TokenVitals } from "./types";

export type DamageModifier = "none" | "resist" | "immune" | "vulnerable";

export function computeFinalDamage(
  rawDamage: number,
  saved: boolean,
  halfOnSave: boolean,
  modifier: DamageModifier
): number {
  if (rawDamage <= 0 || modifier === "immune") return 0;
  let dmg = saved ? (halfOnSave ? Math.floor(rawDamage / 2) : 0) : rawDamage;
  if (modifier === "resist") dmg = Math.floor(dmg / 2);
  if (modifier === "vulnerable") dmg = dmg * 2;
  return Math.max(0, dmg);
}

export async function spawnLocalAoETemplate(
  spell: SpellVfxEntry
): Promise<{ itemId: string; center: { x: number; y: number }; radiusPx: number } | null> {
  if (!OBR.isAvailable || !OBR.isReady) return null;
  try {
    const [dpi, vpWidth, vpHeight] = await Promise.all([
      OBR.scene.grid.getDpi(),
      OBR.viewport.getWidth(),
      OBR.viewport.getHeight(),
    ]);
    const center = await OBR.viewport.inverseTransformPoint({
      x: vpWidth / 2,
      y: vpHeight / 2,
    });
    const squares = Math.max(1, spell.aoeFeet / 5);
    const radiusPx = squares * dpi;
    const shapeType = spell.aoeShape === "cube" ? "RECTANGLE" : "CIRCLE";

    const item = buildShape()
      .width(radiusPx * 2)
      .height(radiusPx * 2)
      .shapeType(shapeType)
      .position(
        shapeType === "RECTANGLE"
          ? { x: center.x - radiusPx, y: center.y - radiusPx }
          : center
      )
      .fillColor(spell.accentColor)
      .fillOpacity(0.18)
      .strokeColor(spell.accentColor)
      .strokeOpacity(0.9)
      .strokeWidth(6)
      .strokeDash([18, 12])
      .layer("DRAWING")
      .name(`AoE Preview: ${spell.name} (${spell.aoeFeet} ft)`)
      .build();

    await OBR.scene.local.addItems([item]);
    return { itemId: item.id, center, radiusPx };
  } catch {
    return null;
  }
}

export async function clearLocalAoETemplate(itemId: string | null): Promise<void> {
  if (!itemId || !OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.scene.local.deleteItems([itemId]);
  } catch {
    // ignore
  }
}

export async function detectTokensInAoE(
  center: { x: number; y: number },
  radiusPx: number
): Promise<TokenVitals[]> {
  if (!OBR.isAvailable || !OBR.isReady) return [];
  try {
    const items = await OBR.scene.items.getItems(
      (item) => item.layer === "CHARACTER"
    );
    const hit: TokenVitals[] = [];
    for (const item of items) {
      const dx = item.position.x - center.x;
      const dy = item.position.y - center.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= radiusPx + 45) {
        const meta = (item.metadata as Record<string, unknown> | undefined)?.[
          TOKEN_VITALS_META_KEY
        ] as TokenVitals | undefined;
        hit.push(
          meta ?? {
            tokenId: item.id,
            name: item.name || "Token",
            hp: 20,
            maxHp: 20,
            tempHp: 0,
            ac: 12,
            isEnemy: true,
            updatedAt: Date.now(),
          }
        );
      }
    }
    return hit;
  } catch {
    return [];
  }
}

export async function spawnFloatingDamageLabel(
  tokenId: string,
  amount: number,
  isHeal = false
): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady || amount <= 0) return;
  try {
    const items = await OBR.scene.items.getItems([tokenId]);
    if (items.length === 0) return;
    const t = items[0];
    const label = buildLabel()
      .plainText(isHeal ? `+${amount}` : `-${amount}`)
      .position({ x: t.position.x, y: t.position.y - 65 })
      .fillColor(isHeal ? "#3CA370" : "#E63946")
      .backgroundColor("#14181C")
      .backgroundOpacity(0.92)
      .fontSize(26)
      .fontWeight(800)
      .pointerHeight(0)
      .disableHit(true)
      .layer("TEXT")
      .build();

    await OBR.scene.items.addItems([label]);
    setTimeout(() => {
      void OBR.scene.items.deleteItems([label.id]).catch(() => {});
    }, 2600);
  } catch {
    // ignore
  }
}
