"use client";

import OBR, { buildCurve, buildLabel, buildShape } from "@owlbear-rodeo/sdk";
import {
  AOE_BROADCAST_CHANNEL,
  AOE_SAVE_REPLY_CHANNEL,
  SPELL_VFX_CHANNEL,
  SPELL_VFX_MODAL_ID,
} from "./constants";
import { SpellVfxEntry } from "./jb2aIndex";
import { encodeJsonForUrl } from "./obrSync";
import { extractVitalsFromItems } from "./tokenSync";
import { TokenVitals } from "./types";

export interface SpellVfxEvent {
  id: string;
  spellId: string;
  spellName: string;
  aoeShape?: SpellVfxEntry["aoeShape"];
  accentColor?: string;
  angleDeg?: number;
  originRatio?: { x: number; y: number };
  targetRatio?: { x: number; y: number };
  timestamp: number;
}

export async function worldPointToScreenRatio(
  pt: { x: number; y: number }
): Promise<{ x: number; y: number } | undefined> {
  if (!OBR.isAvailable || !OBR.isReady) return undefined;
  try {
    const [screenPt, vw, vh] = await Promise.all([
      OBR.viewport.transformPoint(pt),
      OBR.viewport.getWidth(),
      OBR.viewport.getHeight(),
    ]);
    if (vw <= 0 || vh <= 0) return undefined;
    return {
      x: Math.max(0.05, Math.min(0.95, screenPt.x / vw)),
      y: Math.max(0.05, Math.min(0.95, screenPt.y / vh)),
    };
  } catch {
    return undefined;
  }
}

function resolveTemplateCenter(item: {
  position?: { x: number; y: number };
  type?: string;
  shapeType?: string;
  width?: number;
  height?: number;
}): { x: number; y: number } | null {
  if (!item.position) return null;
  if (item.type === "SHAPE" && item.shapeType === "RECTANGLE" && item.width && item.height) {
    return {
      x: item.position.x + item.width / 2,
      y: item.position.y + item.height / 2,
    };
  }
  return { x: item.position.x, y: item.position.y };
}

export function subscribeLocalTemplateMove(
  itemId: string,
  onMove: (center: { x: number; y: number }) => void
): () => void {
  if (!OBR.isAvailable || !OBR.isReady) return () => {};
  let lastX = NaN;
  let lastY = NaN;
  try {
    return OBR.scene.local.onChange((items) => {
      const found = items.find((i) => i.id === itemId);
      if (!found) return;
      const center = resolveTemplateCenter(
        found as {
          position?: { x: number; y: number };
          type?: string;
          shapeType?: string;
          width?: number;
          height?: number;
        }
      );
      if (!center) return;
      if (Math.abs(center.x - lastX) > 4 || Math.abs(center.y - lastY) > 4) {
        lastX = center.x;
        lastY = center.y;
        onMove(center);
      }
    });
  } catch {
    return () => {};
  }
}

export async function broadcastSpellVfxEvent(evt: SpellVfxEvent): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    try {
      await OBR.broadcast.sendMessage(SPELL_VFX_CHANNEL, evt, {
        destination: "ALL",
      });
    } catch {
      // ignore
    }
  }
}

export async function openSpellVfxModalInObr(evt: SpellVfxEvent): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    const encoded = encodeJsonForUrl(evt);
    await OBR.modal.open({
      id: SPELL_VFX_MODAL_ID,
      url: `/vfx?v=${encoded}`,
      fullScreen: true,
      hideBackdrop: true,
      hidePaper: true,
      disablePointerEvents: true,
    });
  } catch {
    // ignore
  }
}

export async function closeSpellVfxModalInObr(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.modal.close(SPELL_VFX_MODAL_ID);
  } catch {
    // ignore
  }
}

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
  angleDeg: number;
}

export interface AoeSaveReply {
  sessionId: string;
  tokenId: string;
  d20: number;
  bonus: number;
  total: number;
}

export interface AoeTargetState {
  tokenId: string;
  name: string;
  ownerPlayerId?: string;
  isEnemy?: boolean;
  saveBonus: number;
  status: "pending" | "saved" | "failed";
  d20?: number;
  saveRoll?: number;
  modifier: DamageModifier;
}

export interface AoeSessionState {
  id: string;
  spellId: string;
  spellName: string;
  shape: SpellVfxEntry["aoeShape"];
  feet: number;
  saveAbility: string;
  saveDc: number;
  damageFormula: string;
  halfOnSave: boolean;
  casterId: string;
  casterName: string;
  phase: "place" | "saves" | "damage" | "resolved";
  rolledDamage?: number;
  targets: AoeTargetState[];
  updatedAt: number;
}

const LOCAL_AOE_KEY = "tinyhut_aoe_session_v1";

export function saveLocalAoeSession(session: AoeSessionState | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!session) window.localStorage.removeItem(LOCAL_AOE_KEY);
    else window.localStorage.setItem(LOCAL_AOE_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export function readLocalAoeSession(): AoeSessionState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_AOE_KEY);
    return raw ? (JSON.parse(raw) as AoeSessionState) : null;
  } catch {
    return null;
  }
}

export async function broadcastAoeSession(
  session: AoeSessionState
): Promise<void> {
  saveLocalAoeSession(session);
  if (OBR.isAvailable && OBR.isReady) {
    try {
      await OBR.broadcast.sendMessage(AOE_BROADCAST_CHANNEL, session, {
        destination: "ALL",
      });
    } catch {
      // ignore
    }
  }
}

export async function broadcastAoeSaveReply(reply: AoeSaveReply): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    try {
      await OBR.broadcast.sendMessage(AOE_SAVE_REPLY_CHANNEL, reply, {
        destination: "ALL",
      });
    } catch {
      // ignore
    }
  }
}

function rotatePoint(
  x: number,
  y: number,
  angleRad: number
): { x: number; y: number } {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return { x: x * c - y * s, y: x * s + y * c };
}

export async function readLocalAoETemplateCenter(
  itemId: string | null,
  fallbackCenter: { x: number; y: number }
): Promise<{ x: number; y: number }> {
  if (!itemId || !OBR.isAvailable || !OBR.isReady) return fallbackCenter;
  try {
    const items = await OBR.scene.local.getItems([itemId]);
    if (items.length > 0 && items[0].position) {
      const it = items[0] as {
        position: { x: number; y: number };
        type?: string;
        shapeType?: string;
        width?: number;
        height?: number;
      };
      if (it.type === "SHAPE" && it.shapeType === "RECTANGLE" && it.width && it.height) {
        return {
          x: it.position.x + it.width / 2,
          y: it.position.y + it.height / 2,
        };
      }
      return { x: it.position.x, y: it.position.y };
    }
  } catch {
    // ignore
  }
  return fallbackCenter;
}

export async function spawnLocalAoETemplate(
  spell: SpellVfxEntry,
  angleDeg = 0,
  overrideCenter?: { x: number; y: number }
): Promise<AoETemplateResult | null> {
  if (!OBR.isAvailable || !OBR.isReady) return null;
  try {
    const [dpi, vpWidth, vpHeight, selectedIds] = await Promise.all([
      OBR.scene.grid.getDpi(),
      OBR.viewport.getWidth(),
      OBR.viewport.getHeight(),
      OBR.player.getSelection().catch(() => [] as string[]),
    ]);
    let center = overrideCenter;
    if (!center && selectedIds && selectedIds.length > 0) {
      const selItems = await OBR.scene.items.getItems([selectedIds[0]]).catch(() => []);
      if (selItems.length > 0) {
        center = { x: selItems[0].position.x, y: selItems[0].position.y };
      }
    }
    if (!center) {
      center = await OBR.viewport.inverseTransformPoint({
        x: vpWidth / 2,
        y: vpHeight / 2,
      });
    }
    const squares = Math.max(1, spell.aoeFeet / 5);
    const lengthPx = squares * dpi;
    const rad = (angleDeg * Math.PI) / 180;

    let item;
    let widthPx = lengthPx * 2;
    if (spell.aoeShape === "cone") {
      // Relative polygon vertices with item.position anchored at caster origin so dragging works cleanly!
      widthPx = lengthPx;
      const halfEnd = lengthPx / 2;
      const pts = [
        { x: 0, y: 0 },
        rotatePoint(lengthPx, -halfEnd, rad),
        rotatePoint(lengthPx, halfEnd, rad),
        { x: 0, y: 0 },
      ];
      item = buildCurve()
        .points(pts)
        .position(center)
        .closed(true)
        .tension(0)
        .fillColor(spell.accentColor)
        .fillOpacity(0.2)
        .strokeColor(spell.accentColor)
        .strokeOpacity(0.95)
        .strokeWidth(6)
        .strokeDash([18, 12])
        .layer("DRAWING")
        .name(`AoE Cone: ${spell.name} (${spell.aoeFeet} ft)`)
        .build();
    } else if (spell.aoeShape === "line") {
      // Relative oriented rectangle polygon with item.position anchored at caster origin!
      widthPx = dpi;
      const hw = widthPx / 2;
      const pts = [
        rotatePoint(0, -hw, rad),
        rotatePoint(lengthPx, -hw, rad),
        rotatePoint(lengthPx, hw, rad),
        rotatePoint(0, hw, rad),
        rotatePoint(0, -hw, rad),
      ];
      item = buildCurve()
        .points(pts)
        .position(center)
        .closed(true)
        .tension(0)
        .fillColor(spell.accentColor)
        .fillOpacity(0.2)
        .strokeColor(spell.accentColor)
        .strokeOpacity(0.95)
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
        .fillOpacity(0.2)
        .strokeColor(spell.accentColor)
        .strokeOpacity(0.95)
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
        .fillOpacity(0.2)
        .strokeColor(spell.accentColor)
        .strokeOpacity(0.95)
        .strokeWidth(6)
        .strokeDash([18, 12])
        .layer("DRAWING")
        .name(`AoE Sphere: ${spell.name} (${spell.aoeFeet} ft)`)
        .build();
    }

    const prevItem = item;
    // Allow immediate selection & dragging of the placed template on the battlemap
    await OBR.scene.local.addItems([prevItem]);
    try {
      await OBR.player.select([prevItem.id]);
    } catch {
      // ignore if local item selection not permitted
    }
    return {
      itemId: prevItem.id,
      shape: spell.aoeShape,
      center,
      radiusPx: lengthPx,
      widthPx,
      angleDeg,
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
  widthPx = radiusPx,
  angleDeg = 0
): Promise<TokenVitals[]> {
  if (!OBR.isAvailable || !OBR.isReady) return [];
  try {
    const items = await OBR.scene.items.getItems(
      (item) => item.layer === "CHARACTER"
    );
    const extractedMap = new Map(
      extractVitalsFromItems(items).map((v) => [v.tokenId, v])
    );
    const pad = 45;
    const rad = (-angleDeg * Math.PI) / 180;
    const hit: TokenVitals[] = [];
    for (const item of items) {
      const rawDx = item.position.x - center.x;
      const rawDy = item.position.y - center.y;
      const local = rotatePoint(rawDx, rawDy, rad);
      const dx = local.x;
      const dy = local.y;

      let inside = false;
      if (shape === "cone") {
        inside =
          dx >= -pad &&
          dx <= radiusPx + pad &&
          Math.abs(dy) <= Math.max(pad, Math.abs(dx) * 0.5 + pad);
      } else if (shape === "line") {
        inside =
          dx >= -pad &&
          dx <= radiusPx + pad &&
          Math.abs(dy) <= widthPx / 2 + pad;
      } else if (shape === "cube") {
        const half = radiusPx / 2 + pad;
        inside = Math.abs(rawDx) <= half && Math.abs(rawDy) <= half;
      } else {
        inside = Math.hypot(rawDx, rawDy) <= radiusPx + pad;
      }

      if (inside) {
        const meta = extractedMap.get(item.id);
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

    await OBR.scene.local.addItems([label]);
    setTimeout(() => {
      void OBR.scene.local.deleteItems([label.id]).catch(() => {});
    }, 2600);
  } catch {
    // ignore
  }
}
