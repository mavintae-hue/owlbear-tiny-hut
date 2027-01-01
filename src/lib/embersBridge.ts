"use client";

import OBR, { Vector2 } from "@owlbear-rodeo/sdk";
import { lookupDndSpell } from "./dndSpellCatalog";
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

type EmbersEffectKind = "CIRCLE" | "CONE" | "PROJECTILE" | "WALL";

interface EmbersEffectSpec {
  id: string;
  kind: EmbersEffectKind;
  beamId?: string;
}

/**
 * Exact dot-separated leaf keys verified against ArmindoFlores/embers `src/assets/effect_record.json`.
 * (Embers silently rejects parent keys like `"fireball"` — leaf keys like `"fireball.explosion"` are required.)
 */
const EMBERS_EFFECT_MAP: { keywords: string[]; spec: EmbersEffectSpec }[] = [
  { keywords: ["fireball", "meteor swarm"], spec: { id: "fireball.explosion", beamId: "fireball.beam", kind: "CIRCLE" } },
  { keywords: ["burning hands"], spec: { id: "burning_hands", kind: "CONE" } },
  { keywords: ["lightning bolt"], spec: { id: "lightning_bolt", kind: "CONE" } },
  { keywords: ["cone of cold"], spec: { id: "cone_of_cold", kind: "CONE" } },
  { keywords: ["fire bolt", "firebolt"], spec: { id: "fire_bolt", kind: "PROJECTILE" } },
  { keywords: ["eldritch blast"], spec: { id: "eldritch_blast", kind: "PROJECTILE" } },
  { keywords: ["ray of frost"], spec: { id: "ray_of_frost", kind: "PROJECTILE" } },
  { keywords: ["guiding bolt"], spec: { id: "guiding_bolt", kind: "PROJECTILE" } },
  { keywords: ["magic missile"], spec: { id: "magic_missile", kind: "PROJECTILE" } },
  { keywords: ["scorching ray"], spec: { id: "scorching_ray", kind: "PROJECTILE" } },
  { keywords: ["witch bolt"], spec: { id: "witch_bolt", kind: "PROJECTILE" } },
  { keywords: ["chain lightning"], spec: { id: "chain_lightning.primary", kind: "PROJECTILE" } },
  { keywords: ["disintegrate"], spec: { id: "disintegrate", kind: "PROJECTILE" } },
  { keywords: ["sacred flame"], spec: { id: "sacred_flame.target", kind: "CIRCLE" } },
  { keywords: ["toll the dead"], spec: { id: "toll_the_dead.bell", kind: "CIRCLE" } },
  { keywords: ["dancing lights"], spec: { id: "dancing_lights.blue_teal", kind: "CIRCLE" } },
  { keywords: ["detect magic"], spec: { id: "detect_magic.circle", kind: "CIRCLE" } },
  { keywords: ["thunderwave"], spec: { id: "thunderwave", kind: "CIRCLE" } },
  { keywords: ["shatter"], spec: { id: "shatter", kind: "CIRCLE" } },
  { keywords: ["call lightning"], spec: { id: "call_lightning.opaque.blue", kind: "CIRCLE" } },
  { keywords: ["sleet storm"], spec: { id: "sleet_storm.transparent.1", kind: "CIRCLE" } },
  { keywords: ["spirit guardians"], spec: { id: "spirit_guardians", kind: "CIRCLE" } },
  { keywords: ["moonbeam"], spec: { id: "moonbeam.regular", kind: "CIRCLE" } },
  { keywords: ["flaming sphere"], spec: { id: "flaming_sphere.opaque.orange.1", kind: "CIRCLE" } },
  { keywords: ["cloud of daggers"], spec: { id: "cloud_of_daggers.light_blue", kind: "CIRCLE" } },
  { keywords: ["entangle"], spec: { id: "entangle.opaque.complete", kind: "CIRCLE" } },
  { keywords: ["web"], spec: { id: "web.opaque.simple", kind: "CIRCLE" } },
  { keywords: ["fog cloud"], spec: { id: "fog_cloud.opaque", kind: "CIRCLE" } },
  { keywords: ["darkness"], spec: { id: "darkness.black.opaque", kind: "CIRCLE" } },
  { keywords: ["grease"], spec: { id: "grease", kind: "CIRCLE" } },
  { keywords: ["sleep"], spec: { id: "sleep.symbol.dark_pink", kind: "CIRCLE" } },
  { keywords: ["arms of hadar"], spec: { id: "arms_of_hadar.opaque", kind: "CIRCLE" } },
  { keywords: ["black tentacles"], spec: { id: "black_tentacles", kind: "CIRCLE" } },
  { keywords: ["whirlwind"], spec: { id: "whirlwind", kind: "CIRCLE" } },
  { keywords: ["antilife shell"], spec: { id: "antilife_shell.circle", kind: "CIRCLE" } },
  { keywords: ["arcane hand", "bigby's hand"], spec: { id: "arcane_hand.blue", kind: "CIRCLE" } },
  { keywords: ["wall of force"], spec: { id: "wall_of_force.square", kind: "CIRCLE" } },
  { keywords: ["wall of fire"], spec: { id: "wall_of_fire.opaque.line.yellow", kind: "WALL" } },
  { keywords: ["gust of wind"], spec: { id: "gust_of_wind", kind: "CONE" } },
  { keywords: ["wind wall"], spec: { id: "wind_wall.transparent", kind: "WALL" } },
  { keywords: ["cure wounds", "healing word", "healing"], spec: { id: "cure_wounds", kind: "CIRCLE" } },
  { keywords: ["bless"], spec: { id: "bless.intro", kind: "CIRCLE" } },
  { keywords: ["shield"], spec: { id: "shield.complete", kind: "CIRCLE" } },
  { keywords: ["misty step", "dimension door"], spec: { id: "misty_step.out", kind: "CIRCLE" } },
  { keywords: ["divine smite", "smite"], spec: { id: "divine_smite.target", kind: "CIRCLE" } },
  { keywords: ["sneak attack"], spec: { id: "sneak_attack", kind: "CIRCLE" } },
  { keywords: ["hunter's mark", "hunters mark", "hex"], spec: { id: "hunters_mark.pulse", kind: "CIRCLE" } },
  { keywords: ["spiritual weapon"], spec: { id: "spiritual_weapon.spectral_green_club", kind: "CIRCLE" } },
  { keywords: ["bardic inspiration"], spec: { id: "bardic_inspiration", kind: "CIRCLE" } },
];

function resolveFallbackByCatalog(spellName: string, aoeShape: AoEShape): EmbersEffectSpec {
  const meta = lookupDndSpell(spellName);
  const dt = meta?.damageType ?? "";
  const shape = meta?.aoeShape && meta.aoeShape !== "single" ? meta.aoeShape : aoeShape;

  if (dt === "healing") return { id: "cure_wounds", kind: "CIRCLE" };
  if (dt === "fire") {
    if (shape === "cone") return { id: "burning_hands", kind: "CONE" };
    if (shape === "line") return { id: "wall_of_fire.opaque.line.yellow", kind: "WALL" };
    if (shape === "sphere" || shape === "cube") {
      return { id: "fireball.explosion", beamId: "fireball.beam", kind: "CIRCLE" };
    }
    return { id: "fire_bolt", kind: "PROJECTILE" };
  }
  if (dt === "cold") {
    if (shape === "cone") return { id: "cone_of_cold", kind: "CONE" };
    if (shape === "sphere" || shape === "cube") return { id: "sleet_storm.transparent.1", kind: "CIRCLE" };
    return { id: "ray_of_frost", kind: "PROJECTILE" };
  }
  if (dt === "lightning") {
    if (shape === "line") return { id: "lightning_bolt", kind: "CONE" };
    if (shape === "sphere") return { id: "call_lightning.opaque.blue", kind: "CIRCLE" };
    return { id: "chain_lightning.primary", kind: "PROJECTILE" };
  }
  if (dt === "thunder") {
    return shape === "sphere"
      ? { id: "shatter", kind: "CIRCLE" }
      : { id: "thunderwave", kind: "CIRCLE" };
  }
  if (dt === "radiant") {
    return shape === "sphere"
      ? { id: "spirit_guardians", kind: "CIRCLE" }
      : { id: "guiding_bolt", kind: "PROJECTILE" };
  }
  if (dt === "necrotic") {
    return shape === "sphere" || shape === "cube"
      ? { id: "arms_of_hadar.opaque", kind: "CIRCLE" }
      : { id: "toll_the_dead.bell", kind: "CIRCLE" };
  }
  if (dt === "acid" || dt === "poison") {
    return shape === "sphere" || shape === "cube"
      ? { id: "entangle.opaque.complete", kind: "CIRCLE" }
      : { id: "disintegrate", kind: "PROJECTILE" };
  }
  if (dt === "force" || dt === "psychic") {
    return shape === "sphere"
      ? { id: "sleep.symbol.dark_pink", kind: "CIRCLE" }
      : { id: "eldritch_blast", kind: "PROJECTILE" };
  }
  if (shape === "cone") return { id: "burning_hands", kind: "CONE" };
  if (shape === "line") return { id: "gust_of_wind", kind: "CONE" };
  if (shape === "sphere" || shape === "cube") {
    return { id: "fireball.explosion", kind: "CIRCLE" };
  }
  return { id: "magic_missile", kind: "PROJECTILE" };
}

export function resolveEmbersEffect(
  spellName: string,
  aoeShape: AoEShape
): EmbersEffectSpec {
  const lower = spellName.toLowerCase();
  for (const entry of EMBERS_EFFECT_MAP) {
    if (
      entry.keywords.some((kw) => {
        if (!lower.includes(kw)) return false;
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(lower);
      })
    ) {
      return entry.spec;
    }
  }
  return resolveFallbackByCatalog(spellName, aoeShape);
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
  const dx = target.destination.x - origin.x;
  const dy = target.destination.y - origin.y;
  const hasSeparateSource = Boolean(target.source && Math.hypot(dx, dy) > 12);
  const angleDeg = dx === 0 && dy === 0 ? 0 : (Math.atan2(dy, dx) * 180) / Math.PI;

  const instructions: {
    id: string;
    type: "effect";
    effectProperties: Record<string, unknown>;
  }[] = [];

  if (spec.beamId && hasSeparateSource && target.source) {
    instructions.push({
      id: spec.beamId,
      type: "effect",
      effectProperties: {
        copies: 1,
        source: target.source,
        destination: target.destination,
        ...(target.sourceId ? { sourceId: target.sourceId } : {}),
        ...(target.destinationId ? { destinationId: target.destinationId } : {}),
      },
    });
  }

  let effectProperties: Record<string, unknown>;
  if (spec.kind === "CIRCLE") {
    const diameterSquares =
      target.aoeShape === "sphere" ? Math.max(2, squares * 2) : Math.max(2, squares);
    effectProperties = {
      source: target.destination,
      size: diameterSquares,
      rotation: 0,
    };
  } else if (spec.kind === "WALL") {
    effectProperties = {
      source: origin,
      destination: target.destination,
      rotation: angleDeg,
      size: Math.max(3, squares),
    };
  } else if (spec.kind === "CONE") {
    effectProperties = {
      source: origin,
      rotation: angleDeg,
      size: Math.max(3, squares),
    };
  } else {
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

  instructions.push({
    id: spec.id,
    type: "effect",
    effectProperties,
  });

  let casterId = target.casterPlayerId;
  if (!casterId) {
    try {
      casterId = await OBR.player.getId();
    } catch {
      casterId = "tinyhut";
    }
  }

  const message = {
    instructions,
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
