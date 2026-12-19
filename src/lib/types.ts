export type DieSides = 4 | 6 | 8 | 10 | 12 | 20 | 100;

export type DamageType =
  | "slashing"
  | "piercing"
  | "bludgeoning"
  | "fire"
  | "cold"
  | "lightning"
  | "thunder"
  | "poison"
  | "acid"
  | "necrotic"
  | "radiant"
  | "psychic"
  | "force"
  | "healing"
  | "sneak"
  | "custom";

export type CritRule = "double" | "crunchy";

export type HitMode = "normal" | "adv" | "disadv";

export type RollKind =
  | "hit_normal"
  | "hit_adv"
  | "hit_disadv"
  | "damage_normal"
  | "damage_crit"
  | "combo"
  | "combo_adv"
  | "combo_disadv"
  | "quick"
  | "check"
  | "save"
  | "death_save";

export interface DamageDiceGroup {
  id: string;
  count: number;
  sides: DieSides;
  damageType: DamageType;
  customLabel?: string;
}

export interface ActionPreset {
  id: string;
  name: string;
  range: string;
  hasHit: boolean;
  hitBonus: number;
  groups: DamageDiceGroup[];
  flatModifier: number;
  notes: string;
  /** Optional base spell level (1-9) to enable D&D Beyond upcast selector */
  spellLevel?: number;
  /** Dice added per spell slot level above spellLevel */
  upcastDiceCount?: number;
  upcastDieSides?: DieSides;
}

export interface CombatBuffs {
  bless: boolean;       // +1d4 to Hit & Saves
  guidance: boolean;    // +1d4 to Ability & Skill Checks
  huntersMark: boolean; // +1d6 to Damage & Combo
  rage: boolean;        // +2 flat damage
  inspiration: boolean; // visual tracker (consumable advantage reminder)
}

export interface DeathSaves {
  successes: number; // 0..3
  failures: number;  // 0..3
}

export interface SpellSlotLevel {
  max: number;
  used: number;
}

export type SpellSlotsMap = Record<number, SpellSlotLevel>; // keys 1..9

export interface RollGroupBreakdown {
  label: string;
  damageType?: DamageType;
  notation: string;
  rolls: number[];
  crunchyBonus: number;
  subtotal: number;
}

export interface HitRollBreakdown {
  chosen: number;
  rawRolls: number[];
  bonusDice?: { label: string; roll: number }[];
  modifier: number;
  total: number;
  mode: HitMode;
  isNat20: boolean;
  isNat1: boolean;
}

export interface RollPayload {
  id: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  actionName: string;
  kind: RollKind;
  isSecret: boolean;
  diceColor: string;
  diceTheme: string;
  /** Exact @3d-dice/dice-box-threejs deterministic notation, e.g. "1d8+2d6@7,4,5" */
  forcedNotation: string;
  formulaLabel: string;
  sourcePresetId?: string;
  castLevel?: number;
  activeBuffLabels?: string[];
  hitResult?: HitRollBreakdown;
  damageGroups?: RollGroupBreakdown[];
  damageFlatModifier?: number;
  damageTotal?: number;
  grandTotal: number;
  isNat20: boolean;
  isNat1: boolean;
  splashMessage?: string;
  deathSaveOutcome?: "revive" | "success" | "fail" | "crit_fail";
  timestamp: number;
}

export interface TokenVitals {
  tokenId: string;
  name: string;
  imageUrl?: string;
  hp: number;
  maxHp: number;
  tempHp: number;
  ac: number;
  isEnemy?: boolean;
  hiddenFromPlayers?: boolean;
  linkedPlayerId?: string;
  updatedAt: number;
}

export interface ParsedSkill {
  name: string;
  modifier: number;
  isProficient: boolean;
}

export interface ParsedAction {
  name: string;
  hitBonus: number;
  damageDice: string;
  range: string;
  notes: string;
}

export interface ParsedCharacter {
  name: string;
  classLevel: string;
  race: string;
  ac: number;
  hpMax: number;
  hpCurrent: number;
  tempHp?: number;
  initiative: number;
  speed: string;
  proficiencyBonus: number;
  abilityScores: Record<string, number>;
  skills: ParsedSkill[];
  saves: ParsedSkill[];
  actions: ParsedAction[];
  senses: {
    passive_perception: number;
    passive_investigation: number;
    passive_insight: number;
    darkvision: string;
  };
}

export interface UserSettings {
  diceColor: string;
  diceTheme: string;
  enable3D: boolean;
  critRule: CritRule;
  secretMode: boolean;
  globalHitMode: HitMode;
  buffs: CombatBuffs;
  deathSaves: DeathSaves;
  spellSlots: SpellSlotsMap;
  linkedTokenId: string | null;
}

export interface ExportBundle {
  version: 2;
  exportedAt: string;
  presets: ActionPreset[];
  character: ParsedCharacter | null;
  settings: UserSettings;
}
