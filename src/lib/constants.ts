import {
  ActionPreset,
  CombatBuffs,
  DamageType,
  DieSides,
  SpellSlotsMap,
  UserSettings,
} from "./types";

export const PLUGIN_ID = "com.tinyhut.obr";
export const ROLL_BROADCAST_CHANNEL = `${PLUGIN_ID}/roll`;
export const SECRET_ROLL_CHANNEL = `${PLUGIN_ID}/secret_roll`;
export const ARENA_ROLL_CHANNEL = `${PLUGIN_ID}/arena_live`;
export const ROLL_LANDED_CHANNEL = `${PLUGIN_ID}/roll_landed`;
export const ROOM_LOG_META_KEY = `${PLUGIN_ID}/roll_log`;
export const PLAYER_LAST_ROLL_META_KEY = `${PLUGIN_ID}/last_roll`;
export const TOKEN_VITALS_META_KEY = `${PLUGIN_ID}/vitals`;
export const TOKEN_OVERLAY_META_KEY = `${PLUGIN_ID}/vitals_overlay`;
export const ARENA_MODAL_ID = `${PLUGIN_ID}/arena_modal`;
export const TOKEN_CONTEXT_MENU_ID = `${PLUGIN_ID}/token_vitals_menu`;

export const DIE_SIDES_LIST: DieSides[] = [20, 12, 10, 8, 6, 4, 100];

export const DICE_COLORS = [
  { name: "Blood Ruby", hex: "#9b111e" },
  { name: "Void Black", hex: "#1a1a1a" },
  { name: "Molten Amber", hex: "#d4881c" },
  { name: "Royal Sapphire", hex: "#0f52ba" },
  { name: "Emerald", hex: "#2f9e60" },
  { name: "Amethyst", hex: "#7e4ec4" },
  { name: "Sunfire", hex: "#e64a19" },
  { name: "Arcane Cyan", hex: "#009eb3" },
  { name: "Plasma Pink", hex: "#d63384" },
  { name: "Ghost Pearl", hex: "#cfd6e0" },
];

export const DICE_THEMES = [
  { id: "dragon", name: "Dragon" },
  { id: "fire", name: "Inferno" },
  { id: "stars", name: "Galaxy" },
  { id: "skulls", name: "Necromancer" },
  { id: "marble", name: "Marble" },
  { id: "wood", name: "Forest" },
  { id: "ice", name: "Frozen" },
  { id: "water", name: "Ocean" },
  { id: "metal", name: "Steel" },
  { id: "glitter", name: "Glitter" },
  { id: "stainedglass", name: "Sacred" },
  { id: "paper", name: "Arcane" },
  { id: "cloudy", name: "Storm" },
  { id: "leopard", name: "Wild" },
];

export const DAMAGE_TYPE_META: Record<
  DamageType,
  { label: string; color: string; bg: string }
> = {
  slashing: { label: "Slashing", color: "#CBD5E1", bg: "rgba(203,213,225,0.14)" },
  piercing: { label: "Piercing", color: "#94A3B8", bg: "rgba(148,163,184,0.14)" },
  bludgeoning: { label: "Bludgeoning", color: "#D6C7B2", bg: "rgba(214,199,178,0.14)" },
  fire: { label: "Fire", color: "#FB923C", bg: "rgba(251,146,60,0.16)" },
  cold: { label: "Cold", color: "#38BDF8", bg: "rgba(56,189,248,0.16)" },
  lightning: { label: "Lightning", color: "#60A5FA", bg: "rgba(96,165,250,0.16)" },
  thunder: { label: "Thunder", color: "#A78BFA", bg: "rgba(167,139,250,0.16)" },
  poison: { label: "Poison", color: "#4ADE80", bg: "rgba(74,222,128,0.16)" },
  acid: { label: "Acid", color: "#A3E635", bg: "rgba(163,230,53,0.16)" },
  necrotic: { label: "Necrotic", color: "#C084FC", bg: "rgba(192,132,252,0.16)" },
  radiant: { label: "Radiant", color: "#FACC15", bg: "rgba(250,204,21,0.18)" },
  psychic: { label: "Psychic", color: "#F472B6", bg: "rgba(244,114,182,0.16)" },
  force: { label: "Force", color: "#E879F9", bg: "rgba(232,121,249,0.16)" },
  healing: { label: "Healing", color: "#34D399", bg: "rgba(52,211,153,0.16)" },
  sneak: { label: "Sneak", color: "#F87171", bg: "rgba(248,113,113,0.16)" },
  custom: { label: "Custom", color: "#E8A838", bg: "rgba(232,168,56,0.16)" },
};

export const DAMAGE_TYPES_LIST = Object.keys(DAMAGE_TYPE_META) as DamageType[];

export const CRIT_BANTER = [
  "เช็ดเย้ โหดวะ!",
  "DM มี Silvery Barb ไหม?",
  "ดวงกูหมดละ!",
  "เตรียมรับ Damage นะคร้าบบ",
  "แกไม่รอดแน่!",
];

export const FAIL_BANTER = [
  "เห้ออออออ...",
  "เออไม่ต้องตีมันโดนหรอก",
  "ตีโดนเพื่อนไหม?",
  "จบบบบบบบ...",
];

export const DEFAULT_BUFFS: CombatBuffs = {
  bless: false,
  guidance: false,
  huntersMark: false,
  rage: false,
  inspiration: false,
};

export const DEFAULT_SPELL_SLOTS: SpellSlotsMap = {
  1: { max: 4, used: 0 },
  2: { max: 3, used: 0 },
  3: { max: 2, used: 0 },
  4: { max: 0, used: 0 },
  5: { max: 0, used: 0 },
  6: { max: 0, used: 0 },
  7: { max: 0, used: 0 },
  8: { max: 0, used: 0 },
  9: { max: 0, used: 0 },
};

export const DEFAULT_SETTINGS: UserSettings = {
  diceColor: "#9b111e",
  diceTheme: "dragon",
  enable3D: true,
  critRule: "double",
  secretMode: false,
  globalHitMode: "normal",
  buffs: DEFAULT_BUFFS,
  deathSaves: { successes: 0, failures: 0 },
  spellSlots: DEFAULT_SPELL_SLOTS,
  linkedTokenId: null,
};

export const STARTER_PRESETS: ActionPreset[] = [
  {
    id: "starter-smite",
    name: "Divine Smite Longsword",
    range: "5 ft.",
    hasHit: true,
    hitBonus: 7,
    groups: [
      { id: "g1", count: 1, sides: 8, damageType: "slashing" },
      { id: "g2", count: 2, sides: 8, damageType: "radiant" },
    ],
    flatModifier: 4,
    notes: "1st-level Smite (+1d8 vs undead/fiend)",
  },
  {
    id: "starter-sneak",
    name: "Sneak Attack Shortbow",
    range: "80/320 ft.",
    hasHit: true,
    hitBonus: 8,
    groups: [
      { id: "g3", count: 1, sides: 6, damageType: "piercing" },
      { id: "g4", count: 3, sides: 6, damageType: "sneak" },
      { id: "g5", count: 1, sides: 4, damageType: "poison" },
    ],
    flatModifier: 4,
    notes: "Venom-coated arrow + Sneak Attack",
  },
  {
    id: "starter-fireball",
    name: "Fireball",
    range: "150 ft. (20 ft. sphere)",
    hasHit: false,
    hitBonus: 0,
    groups: [{ id: "g6", count: 8, sides: 6, damageType: "fire" }],
    flatModifier: 0,
    notes: "DEX Save DC 15 — half on success",
    spellLevel: 3,
    upcastDiceCount: 1,
    upcastDieSides: 6,
  },
];
