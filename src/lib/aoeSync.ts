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

export interface AoETemplateResult {
  itemId: string;
  shape: SpellVfxEntry["aoeShape"];
  center: { x: number; y: number };
  radiusPx: number;
  widthPx: number;
}

export async function spawnLocalAoETemplate(
  spell: SpellVfxEntry
): Promise<AoETemplateResult | null> {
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
    const lengthPx = squares * dpi;

    let item;
    let widthPx = lengthPx * 2;
    if (spell.aoeShape === "cone") {
      // 5e cone width equals its length at the far end; pointing right (+X) from origin
      widthPx = lengthPx;
      item = buildShape()
        .width(lengthPx)
        .height(lengthPx)
        .shapeType("TRIANGLE")
        .position({ x: center.x + lengthPx / 2, y: center.y })
        .rotation(90)
        .fillColor(spell.accentColor)
        .fillOpacity(0.18)
        .strokeColor(spell.accentColor)
        .strokeOpacity(0.9)
        .strokeWidth(6)
        .strokeDash([18, 12])
        .layer("DRAWING")
        .name(`AoE Cone: ${spell.name} (${spell.aoeFeet} ft)`)
        .build();
    } else if (spell.aoeShape === "line") {
      // Standard 5e line: 5 ft wide (1 square) extending lengthPx along +X from origin
      widthPx = dpi;
      item = buildShape()
        .width(lengthPx)
        .height(widthPx)
        .shapeType("RECTANGLE")
        .position({ x: center.x, y: center.y - widthPx / 2 })
        .fillColor(spell.accentColor)
        .fillOpacity(0.18)
        .strokeColor(spell.accentColor)
        .strokeOpacity(0.9)
        .strokeWidth(6)
        .strokeDash([18, 12])
        .layer("DRAWING")
        .name(`AoE Line: ${spell.name} (${spell.aoeFeet} ft × 5 ft)`)
        .build();
    } else if (spell.aoeShape === "cube") {
      widthPx = lengthPx;
      item = buildShape()
        .width(lengthPx)
        .height(lengthPx)
        .shapeType("RECTANGLE")
        .position({ x: center.x - lengthPx / 2, y: center.y - lengthPx / 2 })
        .fillColor(spell.accentColor)
        .fillOpacity(0.18)
        .strokeColor(spell.accentColor)
        .strokeOpacity(0.9)
        .strokeWidth(6)
        .strokeDash([18, 12])
        .layer("DRAWING")
        .name(`AoE Cube: ${spell.name} (${spell.aoeFeet} ft)`)
        .build();
    } else {
      item = buildShape()
        .width(lengthPx * 2)
        .height(lengthPx * 2)
        .shapeType("CIRCLE")
        .position(center)
        .fillColor(spell.accentColor)
        .fillOpacity(0.18)
        .strokeColor(spell.accentColor)
        .strokeOpacity(0.9)
        .strokeWidth(6)
        .strokeDash([18, 12])
        .layer("DRAWING")
        .name(`AoE Sphere: ${spell.name} (${spell.aoeFeet} ft)`)
        .build();
    }

    await OBR.scene.local.addItems([item]);
    return {
      itemId: item.id,
      shape: spell.aoeShape,
      center,
      radiusPx: lengthPx,
      widthPx,
    };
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
  radiusPx: number,
  shape: SpellVfxEntry["aoeShape"] = "sphere",
  widthPx = radiusPx
): Promise<TokenVitals[]> {
  if (!OBR.isAvailable || !OBR.isReady) return [];
  try {
    const items = await OBR.scene.items.getItems(
      (item) => item.layer === "CHARACTER"
    );
    const pad = 45;
    const hit: TokenVitals[] = [];
    for (const item of items) {
      const dx = item.position.x - center.x;
      const dy = item.position.y - center.y;
      let inside = false;
      if (shape === "cone") {
        // 5e cone extending along +X from apex (0,0) with half-width = dx / 2
        inside = dx >= -pad && dx <= radiusPx + pad && Math.abs(dy) <= Math.max(pad, Math.abs(dx) * 0.55 + pad);
      } else if (shape === "line") {
        // 5e line extending [0, radiusPx] along +X with half-width = widthPx / 2
        inside = dx >= -pad && dx <= radiusPx + pad && Math.abs(dy) <= widthPx / 2 + pad;
      } else if (shape === "cube") {
        const half = radiusPx / 2 + pad;
        inside = Math.abs(dx) <= half && Math.abs(dy) <= half;
      } else {
        inside = Math.hypot(dx, dy) <= radiusPx + pad;
      }

      if (inside) {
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
