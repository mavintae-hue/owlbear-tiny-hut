"use client";

import OBR, { Vector2 } from "@owlbear-rodeo/sdk";
import { AoEShape } from "./jb2aIndex";

/**
 * Official ArmindoFlores/embers Owlbear Rodeo extension broadcast channel.
 * Verified against github.com/ArmindoFlores/embers (APP_KEY = "eu.armindo.embers").
 */
export const EMBERS_EFFECTS_CHANNEL = "eu.armindo.embers/effects";

export interface EmbersTriggerTarget {
  spellName: string;
  aoeShape: AoEShape;
  aoeFeet: number;
  destination: Vector2;
  source?: Vector2;
  sourceId?: string;
  destinationId?: string;
  casterPlayerId?: string;
}

type EmbersEffectKind = "CIRCLE" | "CONE" | "PROJECTILE";

interface EmbersEffectSpec {
  id: string;
  kind: EmbersEffectKind;
}

/**
 * Maps common D&D 5e spell names to verified keys in ArmindoFlores/embers `src/assets/effect_record.json`.
 */
const EMBERS_EFFECT_MAP: { keywords: string[]; spec: EmbersEffectSpec }[] = [
  { keywords: ["fireball"], spec: { id: "fireball", kind: "CIRCLE" } },
  { keywords: ["burning hands"], spec: { id: "burning_hands", kind: "CONE" } },
  { keywords: ["lightning bolt"], spec: { id: "lightning_bolt", kind: "CONE" } },
  { keywords: ["fire bolt", "firebolt"], spec: { id: "fire_bolt", kind: "PROJECTILE" } },
  { keywords: ["eldritch blast"], spec: { id: "eldritch_blast", kind: "PROJECTILE" } },
  { keywords: ["ray of frost"], spec: { id: "ray_of_frost", kind: "PROJECTILE" } },
  { keywords: ["guiding bolt"], spec: { id: "guiding_bolt", kind: "PROJECTILE" } },
  { keywords: ["magic missile"], spec: { id: "magic_missile", kind: "PROJECTILE" } },
  { keywords: ["scorching ray"], spec: { id: "scorching_ray", kind: "PROJECTILE" } },
  { keywords: ["witch bolt"], spec: { id: "witch_bolt", kind: "PROJECTILE" } },
  { keywords: ["sacred flame"], spec: { id: "sacred_flame", kind: "CIRCLE" } },
  { keywords: ["toll the dead"], spec: { id: "toll_the_dead", kind: "CIRCLE" } },
  { keywords: ["thunderwave"], spec: { id: "thunderwave", kind: "CIRCLE" } },
  { keywords: ["shatter"], spec: { id: "shatter", kind: "CIRCLE" } },
  { keywords: ["call lightning"], spec: { id: "call_lightning", kind: "CIRCLE" } },
  { keywords: ["sleet storm"], spec: { id: "sleet_storm", kind: "CIRCLE" } },
  { keywords: ["spirit guardians"], spec: { id: "spirit_guardians", kind: "CIRCLE" } },
  { keywords: ["moonbeam"], spec: { id: "moonbeam", kind: "CIRCLE" } },
  { keywords: ["flaming sphere"], spec: { id: "flaming_sphere", kind: "CIRCLE" } },
  { keywords: ["cloud of daggers"], spec: { id: "cloud_of_daggers", kind: "CIRCLE" } },
  { keywords: ["entangle"], spec: { id: "entangle", kind: "CIRCLE" } },
  { keywords: ["web"], spec: { id: "web", kind: "CIRCLE" } },
  { keywords: ["fog cloud"], spec: { id: "fog_cloud", kind: "CIRCLE" } },
  { keywords: ["darkness"], spec: { id: "darkness", kind: "CIRCLE" } },
  { keywords: ["grease"], spec: { id: "grease", kind: "CIRCLE" } },
  { keywords: ["sleep"], spec: { id: "sleep", kind: "CIRCLE" } },
  { keywords: ["arms of hadar"], spec: { id: "arms_of_hadar", kind: "CIRCLE" } },
  { keywords: ["gust of wind"], spec: { id: "gust_of_wind", kind: "CONE" } },
  { keywords: ["wind wall"], spec: { id: "wind_wall", kind: "CONE" } },
  { keywords: ["cure wounds", "healing"], spec: { id: "cure_wounds", kind: "CIRCLE" } },
  { keywords: ["bless"], spec: { id: "bless", kind: "CIRCLE" } },
  { keywords: ["shield"], spec: { id: "shield", kind: "CIRCLE" } },
  { keywords: ["misty step"], spec: { id: "misty_step", kind: "CIRCLE" } },
  { keywords: ["divine smite", "smite"], spec: { id: "divine_smite", kind: "CIRCLE" } },
  { keywords: ["sneak attack"], spec: { id: "sneak_attack", kind: "CIRCLE" } },
  { keywords: ["hunter's mark", "hunters mark"], spec: { id: "hunters_mark", kind: "CIRCLE" } },
  { keywords: ["spiritual weapon"], spec: { id: "spiritual_weapon", kind: "CIRCLE" } },
  { keywords: ["bardic inspiration"], spec: { id: "bardic_inspiration", kind: "CIRCLE" } },
];

export function resolveEmbersEffect(
  spellName: string,
  aoeShape: AoEShape
): EmbersEffectSpec {
  const lower = spellName.toLowerCase();
  for (const entry of EMBERS_EFFECT_MAP) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      return entry.spec;
    }
  }
  if (aoeShape === "cone" || aoeShape === "line") {
    return { id: "burning_hands", kind: "CONE" };
  }
  if (aoeShape === "sphere" || aoeShape === "cube") {
    return { id: "fireball", kind: "CIRCLE" };
  }
  return { id: "fire_bolt", kind: "PROJECTILE" };
}

/**
 * Broadcasts an animated spell VFX instruction to the Embers Owlbear Rodeo extension.
 * Safely no-ops outside Owlbear Rodeo or when Embers is not installed in the room.
 */
export async function triggerEmbersAnimation(
  target: EmbersTriggerTarget
): Promise<boolean> {
  if (!OBR.isAvailable || !OBR.isReady) return false;

  const spec = resolveEmbersEffect(target.spellName, target.aoeShape);
  const squares = Math.max(1, Math.round(target.aoeFeet / 5));
  const origin = target.source ?? target.destination;

  let effectProperties: Record<string, unknown>;
  if (spec.kind === "CIRCLE") {
    // Embers `aoe.ts` expects `size` in grid squares (diameter for sphere/circle, side for cube)
    const diameterSquares =
      target.aoeShape === "sphere" ? Math.max(2, squares * 2) : Math.max(2, squares);
    effectProperties = {
      source: target.destination,
      size: diameterSquares,
      rotation: 0,
    };
  } else if (spec.kind === "CONE") {
    const dx = target.destination.x - origin.x;
    const dy = target.destination.y - origin.y;
    const angleDeg =
      dx === 0 && dy === 0 ? 0 : (Math.atan2(dy, dx) * 180) / Math.PI;
    effectProperties = {
      source: origin,
      rotation: angleDeg,
      size: Math.max(3, squares),
    };
  } else {
    // PROJECTILE: flies from caster token (or slight offset if no caster token) to aimed point
    const src =
      target.source ?? { x: target.destination.x - 180, y: target.destination.y };
    effectProperties = {
      copies: 1,
      source: src,
      destination: target.destination,
      ...(target.sourceId ? { sourceId: target.sourceId } : {}),
      ...(target.destinationId ? { destinationId: target.destinationId } : {}),
    };
  }

  let casterId = target.casterPlayerId;
  if (!casterId) {
    try {
      casterId = await OBR.player.getId();
    } catch {
      casterId = "tinyhut";
    }
  }

  const message = {
    instructions: [
      {
        id: spec.id,
        type: "effect" as const,
        effectProperties,
      },
    ],
    spellData: {
      name: target.spellName,
      caster: casterId,
    },
  };

  try {
    await OBR.broadcast.sendMessage(EMBERS_EFFECTS_CHANNEL, message, {
      destination: "ALL",
    });
    return true;
  } catch {
    return false;
  }
}
