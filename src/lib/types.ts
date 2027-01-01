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

export type ActionCategory = "action" | "bonus" | "spell" | "reaction";

export type HealthBarTheme =
  | "dynamic"
  | "crimson"
  | "emerald"
  | "gold"
  | "arcane"
  | "frost";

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
  category?: ActionCategory;
  range: string;
  hasHit: boolean;
  hitBonus: number;
  groups: DamageDiceGroup[];
  flatModifier: number;
  notes: string;
  spellLevel?: number;
  upcastDiceCount?: number;
  upcastDieSides?: DieSides;
}

export interface CombatBuffs {
  bless: boolean;
  guidance: boolean;
  huntersMark: boolean;
  rage: boolean;
  rageBonus: 1 | 2 | 3 | 4;
  inspiration: boolean;
}

export interface DownedEvent {
  id: string;
  characterName: string;
  imageUrl?: string;
  status: "downed" | "revived";
  actorName: string;
  timestamp: number;
}

export interface DeathSaves {
  successes: number;
  failures: number;
}

export interface SpellSlotLevel {
  max: number;
  used: number;
}

export type SpellSlotsMap = Record<number, SpellSlotLevel>;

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
  skipVfx?: boolean;
  inCeremony?: boolean;
  timestamp: number;
}

export type SaveAbility = "STR" | "DEX" | "CON" | "INT" | "WIS" | "CHA";

export type AbilitySaveMap = Partial<Record<SaveAbility, number>>;

export interface TokenVitals {
  tokenId: string;
  name: string;
  imageUrl?: string;
  hp: number;
  maxHp: number;
  tempHp: number;
  ac: number;
  initBonus?: number;
  saves?: AbilitySaveMap;
  barTheme?: HealthBarTheme;
  isEnemy?: boolean;
  hiddenFromPlayers?: boolean;
  linkedPlayerId?: string;
  resistances?: string[];
  immunities?: string[];
  vulnerabilities?: string[];
  updatedAt: number;
}

export type EnemyHpStatus = "Healthy" | "Bloodied" | "Critical" | "Downed";

export interface ConditionTag {
  id: string;
  name: string;
  roundsRemaining: number | null; // null = indefinite
}

export interface Combatant {
  id: string;
  tokenId?: string;
  name: string;
  imageUrl?: string;
  initiative: number;
  initBonus: number;
  hp: number;
  maxHp: number;
  tempHp: number;
  ac: number;
  isEnemy: boolean;
  hideHpNumbers: boolean;
  deathSaves: DeathSaves;
  conditions: ConditionTag[];
  concentrationSpell?: string;
  actionUsed: boolean;
  bonusUsed: boolean;
  reactionUsed: boolean;
  linkedPlayerId?: string;
  hasRolled?: boolean;
}

export interface ReactionPrompt {
  id: string;
  targetName: string;
  triggerText: string;
  reactions: string[];
  timestamp: number;
}

export type CombatCeremonyPhase = "rolling" | "gm-monsters" | "monsters" | "locked" | "done";

export interface CombatState {
  active: boolean;
  round: number;
  turnIndex: number;
  combatants: Combatant[];
  reactionPrompt: ReactionPrompt | null;
  rollInitBannerAt?: number;
  ceremonyPhase?: CombatCeremonyPhase;
  updatedAt: number;
}

export interface ParsedSkill {
  name: string;
  modifier: number;
  isProficient: boolean;
}

export interface ParsedAction {
  name: string;
  category: ActionCategory;
  hitBonus: number;
  damageDice: string;
  range: string;
  notes: string;
  spellLevel?: number;
}

export type SpellKind = "attack" | "save" | "healing" | "utility";

export interface ParsedFeat {
  name: string;
  source?: string;
  summary: string;
}

export interface ParsedSpell {
  name: string;
  level: number; // 0 = cantrip, 1..9 = leveled spell
  kind?: SpellKind;
  castingTime: string;
  range: string;
  saveOrAttack: string;
  damageDice: string;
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
  spellSaveDc?: number;
  spellAttackBonus?: number;
  abilityScores: Record<string, number>;
  skills: ParsedSkill[];
  saves: ParsedSkill[];
  actions: ParsedAction[];
  bonusActions?: ParsedAction[];
  reactions?: ParsedAction[];
  spells?: ParsedSpell[];
  feats?: ParsedFeat[];
  spellSlots?: SpellSlotsMap;
  resistances?: string[];
  immunities?: string[];
  vulnerabilities?: string[];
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
  autoConsumeBuffs?: boolean;
  critRule: CritRule;
  secretMode: boolean;
  globalHitMode: HitMode;
  defaultBarTheme: HealthBarTheme;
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
