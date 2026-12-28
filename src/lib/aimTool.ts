"use client";

import OBR, { buildShape, Vector2 } from "@owlbear-rodeo/sdk";
import { detectTokensInAoE } from "./aoeSync";
import { AoEShape } from "./jb2aIndex";
import { TokenVitals } from "./types";

const AIM_TOOL_ID = "com.evildm.tinyhut/aim-tool";
const AIM_MODE_ID = "com.evildm.tinyhut/aim-mode";

export interface AimSessionSpec {
  spellName: string;
  aoeShape: AoEShape;
  aoeFeet: number;
  accentColor: string;
  casterTokenId?: string | null;
}

export interface AimedSpellTarget {
  spellName: string;
  aoeShape: AoEShape;
  aoeFeet: number;
  point: Vector2;
  casterPoint?: Vector2;
  casterTokenId?: string;
  targetTokenId?: string;
  affectedTokens: TokenVitals[];
  previewItemId: string | null;
}

let activePreviewId: string | null = null;
let activeSession: AimSessionSpec | null = null;
let activeOnComplete: ((result: AimedSpellTarget) => void) | null = null;
let activeOnCancel: (() => void) | null = null;
let cachedDpi = 150;
let cachedCasterPos: Vector2 | undefined;
let lastMoveTs = 0;
let toolRegistered = false;

async function deletePreview(): Promise<void> {
  if (!activePreviewId || !OBR.isAvailable || !OBR.isReady) return;
  const id = activePreviewId;
  activePreviewId = null;
  try {
    await OBR.scene.local.deleteItems([id]);
  } catch {
    // ignore
  }
}

async function upsertLocalPreview(point: Vector2, spec: AimSessionSpec): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  const squares = Math.max(1, spec.aoeFeet / 5);
  const lengthPx = squares * cachedDpi;

  const isCircle = spec.aoeShape === "sphere" || spec.aoeShape === "single";
  const isCube = spec.aoeShape === "cube";
  const isCone = spec.aoeShape === "cone";

  const radiusPx = spec.aoeShape === "single" ? cachedDpi * 0.55 : lengthPx;
  const origin = cachedCasterPos ?? point;
  const angleDeg =
    isCone || spec.aoeShape === "line"
      ? (Math.atan2(point.y - origin.y, point.x - origin.x) * 180) / Math.PI
      : 0;

  if (!activePreviewId) {
    const shapeType = isCircle ? "CIRCLE" : isCone ? "TRIANGLE" : "RECTANGLE";
    const width = isCircle
      ? radiusPx * 2
      : isCube || isCone
      ? lengthPx
      : lengthPx;
    const height = isCircle
      ? radiusPx * 2
      : isCube || isCone
      ? lengthPx
      : cachedDpi;
    const position = isCircle
      ? point
      : isCube
      ? { x: point.x - lengthPx / 2, y: point.y - lengthPx / 2 }
      : isCone
      ? { x: origin.x + Math.cos((angleDeg * Math.PI) / 180) * (lengthPx / 2), y: origin.y + Math.sin((angleDeg * Math.PI) / 180) * (lengthPx / 2) }
      : { x: origin.x, y: origin.y - cachedDpi / 2 };

    const item = buildShape()
      .width(width)
      .height(height)
      .shapeType(shapeType)
      .position(position)
      .rotation(isCone ? angleDeg + 90 : spec.aoeShape === "line" ? angleDeg : 0)
      .fillColor(spec.accentColor || "#BB99FF")
      .fillOpacity(0.22)
      .strokeColor(spec.accentColor || "#BB99FF")
      .strokeOpacity(0.95)
      .strokeWidth(5)
      .strokeDash([14, 10])
      .layer("DRAWING")
      .disableHit(true)
      .name(`Aim: ${spec.spellName}`)
      .build();

    activePreviewId = item.id;
    try {
      await OBR.scene.local.addItems([item]);
    } catch {
      activePreviewId = null;
    }
    return;
  }

  try {
    await OBR.scene.local.updateItems([activePreviewId], (drafts) => {
      for (const item of drafts) {
        if (isCircle) {
          item.position = point;
        } else if (isCube) {
          item.position = { x: point.x - lengthPx / 2, y: point.y - lengthPx / 2 };
        } else if (isCone) {
          const rad = (angleDeg * Math.PI) / 180;
          item.position = {
            x: origin.x + Math.cos(rad) * (lengthPx / 2),
            y: origin.y + Math.sin(rad) * (lengthPx / 2),
          };
          item.rotation = angleDeg + 90;
        } else {
          item.position = { x: origin.x, y: origin.y - cachedDpi / 2 };
          item.rotation = angleDeg;
        }
      }
    });
  } catch {
    // ignore
  }
}

async function ensureAimToolRegistered(): Promise<void> {
  if (toolRegistered || !OBR.isAvailable || !OBR.isReady) return;

  await OBR.tool.create({
    id: AIM_TOOL_ID,
    icons: [
      {
        icon: "/icon.svg",
        label: "Tiny Hut Spell Aim",
      },
    ],
  });

  await OBR.tool.createMode({
    id: AIM_MODE_ID,
    icons: [
      {
        icon: "/icon.svg",
        label: "Click Map to Aim Spell",
        filter: { activeTools: [AIM_TOOL_ID] },
      },
    ],
    cursors: [{ cursor: "crosshair" }],
    onToolMove(_context, event) {
      if (!activeSession) return;
      const now = performance.now();
      if (now - lastMoveTs < 32) return;
      lastMoveTs = now;
      void upsertLocalPreview(event.pointerPosition, activeSession);
    },
    async onToolClick(_context, event) {
      if (!activeSession) return;
      const session = activeSession;
      const onComplete = activeOnComplete;
      const point = event.pointerPosition;

      await upsertLocalPreview(point, session);

      const squares = Math.max(1, session.aoeFeet / 5);
      const radiusPx = session.aoeShape === "single" ? cachedDpi * 0.75 : squares * cachedDpi;
      const origin = cachedCasterPos ?? point;
      const aimAngleDeg =
        session.aoeShape === "cone" || session.aoeShape === "line"
          ? Math.atan2(point.y - origin.y, point.x - origin.x) * (180 / Math.PI)
          : 0;
      const affected = await detectTokensInAoE(
        session.aoeShape === "cone" || session.aoeShape === "line"
          ? origin
          : point,
        radiusPx,
        session.aoeShape,
        session.aoeShape === "line" ? cachedDpi : radiusPx,
        aimAngleDeg
      );

      // Identify closest enemy/token at click point for single-target projectile linking
      const closestToken = affected[0];
      const previewId = activePreviewId;

      activeSession = null;
      activeOnComplete = null;
      activeOnCancel = null;

      try {
        await OBR.tool.activateTool("rodeo.owlbear.tool/move");
      } catch {
        // ignore if default tool id differs
      }

      onComplete?.({
        spellName: session.spellName,
        aoeShape: session.aoeShape,
        aoeFeet: session.aoeFeet,
        point,
        casterPoint: cachedCasterPos,
        casterTokenId: session.casterTokenId ?? undefined,
        targetTokenId: closestToken?.tokenId,
        affectedTokens: affected,
        previewItemId: previewId,
      });
    },
    onKeyDown(_context, event) {
      if (event.key === "Escape") {
        void cancelMapAim();
      }
    },
    onDeactivate() {
      if (activeSession) {
        void cancelMapAim();
      }
    },
  });

  toolRegistered = true;
}

export async function startMapAim(
  spec: AimSessionSpec,
  onComplete: (result: AimedSpellTarget) => void,
  onCancel?: () => void
): Promise<boolean> {
  if (!OBR.isAvailable || !OBR.isReady) return false;

  await deletePreview();
  try {
    cachedDpi = await OBR.scene.grid.getDpi();
  } catch {
    cachedDpi = 150;
  }

  cachedCasterPos = undefined;
  if (spec.casterTokenId) {
    try {
      const items = await OBR.scene.items.getItems([spec.casterTokenId]);
      if (items[0]) cachedCasterPos = items[0].position;
    } catch {
      // ignore
    }
  }

  activeSession = spec;
  activeOnComplete = onComplete;
  activeOnCancel = onCancel ?? null;

  try {
    await ensureAimToolRegistered();
    await OBR.tool.activateTool(AIM_TOOL_ID);
    await OBR.tool.activateMode(AIM_TOOL_ID, AIM_MODE_ID);
    return true;
  } catch {
    activeSession = null;
    activeOnComplete = null;
    activeOnCancel = null;
    return false;
  }
}

export async function cancelMapAim(): Promise<void> {
  const cancelCb = activeOnCancel;
  activeSession = null;
  activeOnComplete = null;
  activeOnCancel = null;
  await deletePreview();
  try {
    await OBR.tool.activateTool("rodeo.owlbear.tool/move");
  } catch {
    // ignore
  }
  cancelCb?.();
}

export async function clearAimPreview(previewItemId?: string | null): Promise<void> {
  const id = previewItemId ?? activePreviewId;
  if (id === activePreviewId) activePreviewId = null;
  if (!id || !OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.scene.local.deleteItems([id]);
  } catch {
    // ignore
  }
}
