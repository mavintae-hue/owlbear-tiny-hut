/**
 * Verified JB2A_DnD5e Spell VFX Index (0 MB bundled video; streams on demand via jsDelivr CDN).
 * Paths, beam+impact pairs, and durations verified against:
 *   - ArmindoFlores/embers `src/assets/effect_record.json`
 *   - Live HTTP 200 checks on cdn.jsdelivr.net/gh/Jules-Bens-Aa/JB2A_DnD5e@main/
 * Fallback matcher covers all 554 D&D 5e spells via `dndSpellCatalog.ts`.
 * Assets: Jules-Bens-Aa/JB2A_DnD5e (CC BY-NC-SA 4.0)
 */

import { lookupDndSpell } from "./dndSpellCatalog";

export const JB2A_CDN_BASE =
  "https://cdn.jsdelivr.net/gh/Jules-Bens-Aa/JB2A_DnD5e@main/";

export type AoEShape = "sphere" | "cone" | "line" | "cube" | "single";

export interface SpellVfxEntry {
  id: string;
  name: string;
  level: number; // 0 = cantrip, 1-9 = leveled, -1 = feature/generic
  path: string;
  beamPath?: string; // Optional projectile/beam video fired from caster -> target before/with impact
  durationMs?: number; // Real JB2A clip duration in ms (used to avoid cutting off animations)
  aoeShape: AoEShape;
  aoeFeet: number;
  saveAbility?: "STR" | "DEX" | "CON" | "INT" | "WIS" | "CHA";
  accentColor: string;
  keywords: string[];
}

export const JB2A_SPELLS: SpellVfxEntry[] = [
  // Cantrips
  {
    id: "fire-bolt",
    name: "Fire Bolt",
    level: 0,
    path: "Library/Cantrip/Fire_Bolt/FireBolt_01_Regular_Orange_15ft_1000x400.webm",
    durationMs: 1530,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#FB923C",
    keywords: ["fire bolt", "firebolt"],
  },
  {
    id: "eldritch-blast",
    name: "Eldritch Blast",
    level: 0,
    path: "Library/Cantrip/Eldritch_Blast/EldritchBlast_01_Regular_Purple_15ft_1000x400.webm",
    durationMs: 4370,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#C084FC",
    keywords: ["eldritch blast", "eldritch"],
  },
  {
    id: "ray-of-frost",
    name: "Ray of Frost",
    level: 0,
    path: "Library/Cantrip/Ray_Of_Frost/RayOfFrost_01_Regular_Blue_15ft_1000x400.webm",
    durationMs: 2530,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#38BDF8",
    keywords: ["ray of frost", "frost"],
  },
  {
    id: "sacred-flame",
    name: "Sacred Flame",
    level: 0,
    path: "Library/Cantrip/Sacred_Flame/SacredFlameTarget_01_Regular_Yellow_400x400.webm",
    durationMs: 3600,
    aoeShape: "single",
    aoeFeet: 5,
    saveAbility: "DEX",
    accentColor: "#FACC15",
    keywords: ["sacred flame"],
  },
  {
    id: "toll-the-dead",
    name: "Toll the Dead",
    level: 0,
    path: "Library/Cantrip/Toll_The_Dead/TollTheDeadBell_01_Regular_Green_400x400.webm",
    durationMs: 1800,
    aoeShape: "single",
    aoeFeet: 5,
    saveAbility: "WIS",
    accentColor: "#4ADE80",
    keywords: ["toll the dead", "toll"],
  },
  {
    id: "dancing-lights",
    name: "Dancing Lights",
    level: 0,
    path: "Library/Cantrip/Dancing_Lights/DancingLights_01_BlueTeal_200x200.webm",
    durationMs: 3200,
    aoeShape: "sphere",
    aoeFeet: 10,
    accentColor: "#38BDF8",
    keywords: ["dancing lights"],
  },

  // 1st Level
  {
    id: "burning-hands",
    name: "Burning Hands",
    level: 1,
    path: "Library/1st_Level/Burning_Hands/BurningHands_01_Regular_Orange_600x600.webm",
    durationMs: 3600,
    aoeShape: "cone",
    aoeFeet: 15,
    saveAbility: "DEX",
    accentColor: "#FB923C",
    keywords: ["burning hands"],
  },
  {
    id: "magic-missile",
    name: "Magic Missile",
    level: 1,
    path: "Library/1st_Level/Magic_Missile/MagicMissile_01_Regular_Purple_15ft_01_1000x400.webm",
    durationMs: 1870,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#E879F9",
    keywords: ["magic missile"],
  },
  {
    id: "guiding-bolt",
    name: "Guiding Bolt",
    level: 1,
    path: "Library/1st_Level/Guiding_Bolt/GuidingBolt_01_Regular_BlueYellow_15ft_1000x400.webm",
    durationMs: 3600,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#FACC15",
    keywords: ["guiding bolt"],
  },
  {
    id: "thunderwave",
    name: "Thunderwave",
    level: 1,
    path: "Library/1st_Level/Thunderwave/Thunderwave_01_Bright_Blue_Center_600x600.webm",
    durationMs: 1400,
    aoeShape: "cube",
    aoeFeet: 15,
    saveAbility: "CON",
    accentColor: "#60A5FA",
    keywords: ["thunderwave"],
  },
  {
    id: "shield",
    name: "Shield",
    level: 1,
    path: "Library/1st_Level/Shield/Shield_01_Regular_Blue_Complete_400x400.webm",
    durationMs: 3400,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#60A5FA",
    keywords: ["shield"],
  },
  {
    id: "cure-wounds",
    name: "Cure Wounds",
    level: 1,
    path: "Library/1st_Level/Cure_Wounds/CureWounds_01_Blue_200x200.webm",
    durationMs: 2470,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#34D399",
    keywords: ["cure wounds", "healing word", "heal"],
  },
  {
    id: "bless",
    name: "Bless",
    level: 1,
    path: "Library/1st_Level/Bless/Bless_01_Regular_Yellow_Intro_200x200.webm",
    durationMs: 3200,
    aoeShape: "sphere",
    aoeFeet: 15,
    accentColor: "#FACC15",
    keywords: ["bless"],
  },
  {
    id: "entangle",
    name: "Entangle",
    level: 1,
    path: "Library/1st_Level/Entangle/Entangle02_02_Regular_Green_500x500.webm",
    durationMs: 3800,
    aoeShape: "cube",
    aoeFeet: 20,
    saveAbility: "STR",
    accentColor: "#4ADE80",
    keywords: ["entangle"],
  },
  {
    id: "fog-cloud",
    name: "Fog Cloud",
    level: 1,
    path: "Library/1st_Level/Fog_Cloud/FogCloud_01_White_800x800.webm",
    durationMs: 3600,
    aoeShape: "sphere",
    aoeFeet: 20,
    accentColor: "#CBD5E1",
    keywords: ["fog cloud", "fog"],
  },
  {
    id: "grease",
    name: "Grease",
    level: 1,
    path: "Library/1st_Level/Grease/Grease_Dark_Brown_600x600.webm",
    durationMs: 3600,
    aoeShape: "cube",
    aoeFeet: 10,
    saveAbility: "DEX",
    accentColor: "#A16207",
    keywords: ["grease"],
  },
  {
    id: "arms-of-hadar",
    name: "Arms of Hadar",
    level: 1,
    path: "Library/1st_Level/Arms_Of_Hadar/ArmsOfHadar_01_Dark_Purple_500x500.webm",
    durationMs: 3600,
    aoeShape: "sphere",
    aoeFeet: 10,
    saveAbility: "STR",
    accentColor: "#A855F7",
    keywords: ["arms of hadar", "hadar"],
  },
  {
    id: "witch-bolt",
    name: "Witch Bolt",
    level: 1,
    path: "Library/1st_Level/Witch_Bolt/WitchBolt_01_Regular_Blue_15ft_1000x400.webm",
    durationMs: 3400,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#38BDF8",
    keywords: ["witch bolt"],
  },
  {
    id: "hunters-mark",
    name: "Hunter's Mark",
    level: 1,
    path: "Library/1st_Level/Hunters_Mark/HuntersMark_01_Regular_Green_Pulse_200x200.webm",
    durationMs: 3200,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#4ADE80",
    keywords: ["hunter's mark", "hunters mark", "hex"],
  },
  {
    id: "sleep",
    name: "Sleep",
    level: 1,
    path: "Library/1st_Level/Sleep/SleepSymbol01_01_Dark_Pink_400x400.webm",
    durationMs: 2540,
    aoeShape: "sphere",
    aoeFeet: 20,
    accentColor: "#F472B6",
    keywords: ["sleep"],
  },
  {
    id: "detect-magic",
    name: "Detect Magic",
    level: 1,
    path: "Library/1st_Level/Detect_Magic/DetectMagicCircle_01_Regular_Blue_1200x1200.webm",
    durationMs: 3600,
    aoeShape: "sphere",
    aoeFeet: 30,
    accentColor: "#38BDF8",
    keywords: ["detect magic"],
  },
  {
    id: "bardic-inspiration",
    name: "Bardic Inspiration",
    level: 1,
    path: "Library/1st_Level/Bardic_Inspiration/BardicInspiration_01_Regular_GreenOrange_400x400.webm",
    durationMs: 2470,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#E6C880",
    keywords: ["bardic inspiration", "inspiration"],
  },
  {
    id: "sneak-attack",
    name: "Sneak Attack",
    level: -1,
    path: "Library/1st_Level/Sneak_Attack/Sneak_Attack_Dark_Green_300x300.webm",
    durationMs: 3040,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#F87171",
    keywords: ["sneak attack", "sneak"],
  },

  // 2nd Level
  {
    id: "shatter",
    name: "Shatter",
    level: 2,
    path: "Library/2nd_Level/Shatter/Shatter_01_Blue_400x400.webm",
    durationMs: 3030,
    aoeShape: "sphere",
    aoeFeet: 10,
    saveAbility: "CON",
    accentColor: "#A78BFA",
    keywords: ["shatter"],
  },
  {
    id: "scorching-ray",
    name: "Scorching Ray",
    level: 2,
    path: "Library/2nd_Level/Scorching_Ray/ScorchingRay_01_Regular_Orange_15ft_1000x400.webm",
    durationMs: 1800,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#FB923C",
    keywords: ["scorching ray"],
  },
  {
    id: "misty-step",
    name: "Misty Step",
    level: 2,
    path: "Library/2nd_Level/Misty_Step/MistyStep_01_Regular_Blue_400x400.webm",
    durationMs: 3000,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#38BDF8",
    keywords: ["misty step", "dimension door", "teleport"],
  },
  {
    id: "moonbeam",
    name: "Moonbeam",
    level: 2,
    path: "Library/2nd_Level/Moonbeam/Moonbeam_01_Regular_Blue_400x400.webm",
    durationMs: 3600,
    aoeShape: "sphere",
    aoeFeet: 5,
    saveAbility: "CON",
    accentColor: "#93C5FD",
    keywords: ["moonbeam"],
  },
  {
    id: "divine-smite",
    name: "Divine Smite",
    level: 2,
    path: "Library/2nd_Level/Divine_Smite/DivineSmite_01_Regular_BlueYellow_Target_400x400.webm",
    durationMs: 2330,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#FACC15",
    keywords: ["divine smite", "smite"],
  },
  {
    id: "cloud-of-daggers",
    name: "Cloud of Daggers",
    level: 2,
    path: "Library/2nd_Level/Cloud_Of_Daggers/CloudOfDaggers_01_Light_Blue_400x400.webm",
    durationMs: 3600,
    aoeShape: "cube",
    aoeFeet: 5,
    accentColor: "#CBD5E1",
    keywords: ["cloud of daggers"],
  },
  {
    id: "darkness",
    name: "Darkness",
    level: 2,
    path: "Library/2nd_Level/Darkness/Darkness_01_Black_600x600.webm",
    durationMs: 3600,
    aoeShape: "sphere",
    aoeFeet: 15,
    accentColor: "#64748B",
    keywords: ["darkness"],
  },
  {
    id: "flaming-sphere",
    name: "Flaming Sphere",
    level: 2,
    path: "Library/2nd_Level/Flaming_Sphere/FlamingSphere_01_Orange_200x200.webm",
    durationMs: 3600,
    aoeShape: "sphere",
    aoeFeet: 5,
    saveAbility: "DEX",
    accentColor: "#FB923C",
    keywords: ["flaming sphere"],
  },
  {
    id: "gust-of-wind",
    name: "Gust of Wind",
    level: 2,
    path: "Library/2nd_Level/Gust_Of_Wind/GustOfWind_01_White_1200x200.webm",
    durationMs: 3600,
    aoeShape: "line",
    aoeFeet: 60,
    saveAbility: "STR",
    accentColor: "#E2E8F0",
    keywords: ["gust of wind"],
  },
  {
    id: "spiritual-weapon",
    name: "Spiritual Weapon",
    level: 2,
    path: "Library/2nd_Level/Spiritual_Weapon/SpiritualWeapon_Club01_02_Spectral_Green_400x400.webm",
    durationMs: 3600,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#4ADE80",
    keywords: ["spiritual weapon"],
  },
  {
    id: "web",
    name: "Web",
    level: 2,
    path: "Library/2nd_Level/Web/Web_01_White_01_400x400.webm",
    durationMs: 3600,
    aoeShape: "cube",
    aoeFeet: 20,
    saveAbility: "DEX",
    accentColor: "#E2E8F0",
    keywords: ["web"],
  },

  // 3rd Level
  {
    id: "fireball",
    name: "Fireball",
    level: 3,
    path: "Library/3rd_Level/Fireball/FireballExplosion_01_Orange_800x800.webm",
    beamPath: "Library/3rd_Level/Fireball/FireballBeam_01_Orange_30ft_1600x400.webm",
    durationMs: 4040,
    aoeShape: "sphere",
    aoeFeet: 20,
    saveAbility: "DEX",
    accentColor: "#FB923C",
    keywords: ["fireball", "meteor swarm", "delayed blast fireball"],
  },
  {
    id: "lightning-bolt",
    name: "Lightning Bolt",
    level: 3,
    path: "Library/3rd_Level/Lightning_Bolt/LightningBolt_01_Regular_Blue_4000x200.webm",
    durationMs: 3600,
    aoeShape: "line",
    aoeFeet: 100,
    saveAbility: "DEX",
    accentColor: "#60A5FA",
    keywords: ["lightning bolt"],
  },
  {
    id: "spirit-guardians",
    name: "Spirit Guardians",
    level: 3,
    path: "Library/3rd_Level/Spirit_Guardians/SpiritGuardians_01_Light_BlueYellow_600x600.webm",
    durationMs: 3800,
    aoeShape: "sphere",
    aoeFeet: 15,
    saveAbility: "WIS",
    accentColor: "#FACC15",
    keywords: ["spirit guardians"],
  },
  {
    id: "call-lightning",
    name: "Call Lightning",
    level: 3,
    path: "Library/3rd_Level/Call_Lightning/CallLightning_01_Blue_1000x1000.webm",
    durationMs: 3800,
    aoeShape: "sphere",
    aoeFeet: 5,
    saveAbility: "DEX",
    accentColor: "#60A5FA",
    keywords: ["call lightning"],
  },
  {
    id: "sleet-storm",
    name: "Sleet Storm",
    level: 3,
    path: "Library/3rd_Level/Sleet_Storm/SleetStorm_01_Blue_800x800.webm",
    durationMs: 3800,
    aoeShape: "sphere",
    aoeFeet: 40,
    saveAbility: "DEX",
    accentColor: "#38BDF8",
    keywords: ["sleet storm"],
  },
  {
    id: "wind-wall",
    name: "Wind Wall",
    level: 3,
    path: "Library/3rd_Level/Wind_Wall/WindWall_01_75OPA_100x100.webm",
    durationMs: 3400,
    aoeShape: "line",
    aoeFeet: 50,
    saveAbility: "STR",
    accentColor: "#E2E8F0",
    keywords: ["wind wall"],
  },
  {
    id: "counterspell",
    name: "Counterspell",
    level: 3,
    path: "Library/Generic/Magic_Signs/AbjurationCircleComplete_02_Dark_Blue_800x800.webm",
    durationMs: 2800,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#8E9EF2",
    keywords: ["counterspell", "dispel magic"],
  },

  // 4th–7th Level
  {
    id: "black-tentacles",
    name: "Evard's Black Tentacles",
    level: 4,
    path: "Library/4th_Level/Black_Tentacles/BlackTentacles_01_Dark_Purple_600x600.webm",
    durationMs: 3800,
    aoeShape: "cube",
    aoeFeet: 20,
    saveAbility: "DEX",
    accentColor: "#A855F7",
    keywords: ["black tentacles", "tentacles"],
  },
  {
    id: "wall-of-fire",
    name: "Wall of Fire",
    level: 4,
    path: "Library/4th_Level/Wall_Of_Fire/WallOfFire_01_Yellow_100x100.webm",
    durationMs: 3800,
    aoeShape: "line",
    aoeFeet: 60,
    saveAbility: "DEX",
    accentColor: "#FB923C",
    keywords: ["wall of fire"],
  },
  {
    id: "ice-burst",
    name: "Ice Burst",
    level: 4,
    path: "Library/Generic/Ice/IceSpikesRadialBurst_01_Regular_White_1000x1000.webm",
    durationMs: 3800,
    aoeShape: "sphere",
    aoeFeet: 15,
    saveAbility: "DEX",
    accentColor: "#7DD3FC",
    keywords: ["ice storm", "ice knife", "freezing sphere", "frostbite"],
  },
  {
    id: "cone-of-cold",
    name: "Cone of Cold",
    level: 5,
    path: "Library/5th_Level/Cone_Of_Cold/ConeOfCold_01_Regular_Blue_600x600.webm",
    durationMs: 4000,
    aoeShape: "cone",
    aoeFeet: 60,
    saveAbility: "CON",
    accentColor: "#38BDF8",
    keywords: ["cone of cold"],
  },
  {
    id: "antilife-shell",
    name: "Antilife Shell",
    level: 5,
    path: "Library/5th_Level/Antilife_Shell/AntilifeShell_01_Blue_Circle_400x400.webm",
    durationMs: 3600,
    aoeShape: "sphere",
    aoeFeet: 10,
    accentColor: "#38BDF8",
    keywords: ["antilife shell"],
  },
  {
    id: "arcane-hand",
    name: "Arcane Hand",
    level: 5,
    path: "Library/5th_Level/Arcane_Hand/ArcaneHand_Human_01_Idle_Blue_400x400.webm",
    durationMs: 3800,
    aoeShape: "single",
    aoeFeet: 5,
    accentColor: "#60A5FA",
    keywords: ["arcane hand", "bigby's hand"],
  },
  {
    id: "wall-of-force",
    name: "Wall of Force",
    level: 5,
    path: "Library/5th_Level/Wall_Of_Force/WallOfForce_01_Grey_H_200x200.webm",
    durationMs: 3600,
    aoeShape: "cube",
    aoeFeet: 10,
    accentColor: "#94A3B8",
    keywords: ["wall of force"],
  },
  {
    id: "chain-lightning",
    name: "Chain Lightning",
    level: 6,
    path: "Library/6th_Level/Chain_Lightning/ChainLightning_01_Regular_Blue_15ft_Primary_1000x400.webm",
    durationMs: 1670,
    aoeShape: "single",
    aoeFeet: 5,
    saveAbility: "DEX",
    accentColor: "#60A5FA",
    keywords: ["chain lightning"],
  },
  {
    id: "disintegrate",
    name: "Disintegrate",
    level: 6,
    path: "Library/6th_Level/Disintegrate/Disintegrate_01_Regular_Green01_15ft_1000x400.webm",
    durationMs: 2930,
    aoeShape: "single",
    aoeFeet: 5,
    saveAbility: "DEX",
    accentColor: "#4ADE80",
    keywords: ["disintegrate"],
  },
  {
    id: "whirlwind",
    name: "Whirlwind",
    level: 7,
    path: "Library/7th_Level/Whirlwind/Whirlwind_01_BlueGrey_01_400x400.webm",
    durationMs: 4000,
    aoeShape: "sphere",
    aoeFeet: 10,
    saveAbility: "DEX",
    accentColor: "#CBD5E1",
    keywords: ["whirlwind"],
  },
];

const SPELL_BY_ID = new Map(JB2A_SPELLS.map((s) => [s.id, s]));

export function getJb2aUrl(entry: SpellVfxEntry): string {
  return `${JB2A_CDN_BASE}${entry.path}`;
}

export function getJb2aBeamUrl(entry: SpellVfxEntry): string | null {
  return entry.beamPath ? `${JB2A_CDN_BASE}${entry.beamPath}` : null;
}

function pickFallbackByMeta(
  damageType: string | undefined,
  aoeShape: AoEShape,
  school: string
): SpellVfxEntry {
  const dt = damageType ?? "";
  if (dt === "healing") return SPELL_BY_ID.get("cure-wounds")!;
  if (dt === "fire") {
    if (aoeShape === "cone") return SPELL_BY_ID.get("burning-hands")!;
    if (aoeShape === "sphere" || aoeShape === "cube") return SPELL_BY_ID.get("fireball")!;
    if (aoeShape === "line") return SPELL_BY_ID.get("wall-of-fire")!;
    return SPELL_BY_ID.get("fire-bolt")!;
  }
  if (dt === "cold") {
    if (aoeShape === "cone") return SPELL_BY_ID.get("cone-of-cold")!;
    if (aoeShape === "sphere" || aoeShape === "cube") return SPELL_BY_ID.get("ice-burst")!;
    return SPELL_BY_ID.get("ray-of-frost")!;
  }
  if (dt === "lightning") {
    if (aoeShape === "line") return SPELL_BY_ID.get("lightning-bolt")!;
    if (aoeShape === "sphere") return SPELL_BY_ID.get("call-lightning")!;
    return SPELL_BY_ID.get("chain-lightning")!;
  }
  if (dt === "thunder") {
    if (aoeShape === "sphere") return SPELL_BY_ID.get("shatter")!;
    return SPELL_BY_ID.get("thunderwave")!;
  }
  if (dt === "radiant") {
    if (aoeShape === "sphere") return SPELL_BY_ID.get("spirit-guardians")!;
    return SPELL_BY_ID.get("guiding-bolt")!;
  }
  if (dt === "necrotic") {
    if (aoeShape === "sphere" || aoeShape === "cube") return SPELL_BY_ID.get("arms-of-hadar")!;
    return SPELL_BY_ID.get("toll-the-dead")!;
  }
  if (dt === "acid" || dt === "poison") {
    if (aoeShape === "sphere" || aoeShape === "cube") return SPELL_BY_ID.get("entangle")!;
    return SPELL_BY_ID.get("disintegrate")!;
  }
  if (dt === "psychic") {
    if (aoeShape === "sphere") return SPELL_BY_ID.get("sleep")!;
    return SPELL_BY_ID.get("eldritch-blast")!;
  }
  if (dt === "force") {
    if (aoeShape === "cube") return SPELL_BY_ID.get("wall-of-force")!;
    return SPELL_BY_ID.get("eldritch-blast")!;
  }

  // Shape/school fallbacks when no damage type is specified
  if (aoeShape === "cone") return SPELL_BY_ID.get("burning-hands")!;
  if (aoeShape === "line") return SPELL_BY_ID.get("gust-of-wind")!;
  if (aoeShape === "sphere") {
    if (school === "abj") return SPELL_BY_ID.get("antilife-shell")!;
    if (school === "con") return SPELL_BY_ID.get("fog-cloud")!;
    if (school === "enc") return SPELL_BY_ID.get("sleep")!;
    if (school === "ill") return SPELL_BY_ID.get("darkness")!;
    return SPELL_BY_ID.get("detect-magic")!;
  }
  if (school === "abj") return SPELL_BY_ID.get("shield")!;
  if (school === "nec") return SPELL_BY_ID.get("toll-the-dead")!;
  if (school === "div") return SPELL_BY_ID.get("detect-magic")!;
  if (school === "enc") return SPELL_BY_ID.get("bless")!;
  if (school === "con") return SPELL_BY_ID.get("misty-step")!;
  if (school === "ill") return SPELL_BY_ID.get("sleep")!;
  return SPELL_BY_ID.get("magic-missile")!;
}

/**
 * Matches any D&D action/spell name to a verified JB2A .webm animation.
 * 1) Exact/keyword match against our 51 verified JB2A effects.
 * 2) Full 554-spell lookup via `dndSpellCatalog.ts` mapped by (damageType, aoeShape, school).
 */
export function matchSpellVfx(actionName: string): SpellVfxEntry | null {
  const clean = actionName.toLowerCase().trim();
  if (!clean) return null;

  for (const entry of JB2A_SPELLS) {
    if (
      entry.keywords.some((kw) => {
        if (!clean.includes(kw)) return false;
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(clean);
      })
    ) {
      return entry;
    }
  }

  const meta = lookupDndSpell(actionName);
  if (!meta) return null;

  const base = pickFallbackByMeta(meta.damageType, meta.aoeShape, meta.school);
  return {
    ...base,
    name: actionName.trim(),
    level: meta.level,
    aoeShape: meta.aoeShape !== "single" ? meta.aoeShape : base.aoeShape,
    aoeFeet: meta.aoeFeet > 5 ? meta.aoeFeet : base.aoeFeet,
    saveAbility: meta.saveAbility ?? base.saveAbility,
  };
}
