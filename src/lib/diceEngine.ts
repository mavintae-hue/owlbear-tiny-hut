import { CRIT_BANTER, DAMAGE_TYPE_META, FAIL_BANTER } from "./constants";
import {
  ActionPreset,
  CritRule,
  DamageDiceGroup,
  DamageType,
  DieSides,
  HitMode,
  HitRollBreakdown,
  RollGroupBreakdown,
  RollKind,
  RollPayload,
} from "./types";

export interface RollerIdentity {
  playerId: string;
  playerName: string;
  playerColor: string;
  diceColor: string;
  diceTheme: string;
  isSecret: boolean;
}

function rollDie(sides: number): number {
  return Math.floor(Math.random() * sides) + 1;
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function makeRollId(): string {
  return `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function formatSigned(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function getDamageLabel(group: DamageDiceGroup): string {
  if (group.damageType === "custom" && group.customLabel?.trim()) {
    return group.customLabel.trim();
  }
  return DAMAGE_TYPE_META[group.damageType]?.label ?? "Damage";
}

export function formatPresetFormula(preset: ActionPreset): string {
  const parts = preset.groups.map(
    (g) => `${g.count}d${g.sides} ${getDamageLabel(g)}`
  );
  if (preset.flatModifier !== 0) {
    parts.push(formatSigned(preset.flatModifier));
  }
  return parts.join(" + ").replace(/\+ -/g, "- ") || "1d6";
}

/**
 * Builds deterministic @3d-dice/dice-box-threejs notation:
 * Example: [{ notation: "1d8", rolls: [6] }, { notation: "2d6", rolls: [4, 5] }]
 *   -> "1d8+2d6@6,4,5"
 */
function buildForcedNotation(
  entries: { count: number; sides: number; rolls: number[] }[]
): string {
  const valid = entries.filter((e) => e.count > 0 && e.rolls.length > 0);
  if (valid.length === 0) return "1d20@10";
  const dicePart = valid.map((e) => `${e.count}d${e.sides}`).join("+");
  const valuesPart = valid.flatMap((e) => e.rolls).join(",");
  return `${dicePart}@${valuesPart}`;
}

function rollHitInternal(
  hitBonus: number,
  mode: HitMode
): { hit: HitRollBreakdown; dieEntry: { count: number; sides: number; rolls: number[] } } {
  const count = mode === "normal" ? 1 : 2;
  const rawRolls = Array.from({ length: count }, () => rollDie(20));
  const chosen =
    mode === "adv"
      ? Math.max(...rawRolls)
      : mode === "disadv"
      ? Math.min(...rawRolls)
      : rawRolls[0];

  return {
    hit: {
      chosen,
      rawRolls,
      modifier: hitBonus,
      total: chosen + hitBonus,
      mode,
      isNat20: chosen === 20,
      isNat1: chosen === 1,
    },
    dieEntry: { count, sides: 20, rolls: rawRolls },
  };
}

function rollDamageInternal(
  groups: DamageDiceGroup[],
  flatModifier: number,
  isCrit: boolean,
  critRule: CritRule
): {
  breakdowns: RollGroupBreakdown[];
  dieEntries: { count: number; sides: number; rolls: number[] }[];
  total: number;
} {
  const safeGroups =
    groups.length > 0
      ? groups
      : [{ id: "fallback", count: 1, sides: 6 as DieSides, damageType: "slashing" as DamageType }];

  const breakdowns: RollGroupBreakdown[] = [];
  const dieEntries: { count: number; sides: number; rolls: number[] }[] = [];
  let sum = flatModifier;

  for (const g of safeGroups) {
    const baseCount = Math.max(1, Math.min(20, Math.round(g.count)));
    const diceToRoll = isCrit && critRule === "double" ? baseCount * 2 : baseCount;
    const crunchyBonus = isCrit && critRule === "crunchy" ? baseCount * g.sides : 0;

    const rolls = Array.from({ length: diceToRoll }, () => rollDie(g.sides));
    const rolledSum = rolls.reduce((a, b) => a + b, 0);
    const subtotal = rolledSum + crunchyBonus;
    sum += subtotal;

    breakdowns.push({
      label: getDamageLabel(g),
      damageType: g.damageType,
      notation: `${diceToRoll}d${g.sides}`,
      rolls,
      crunchyBonus,
      subtotal,
    });
    dieEntries.push({ count: diceToRoll, sides: g.sides, rolls });
  }

  return { breakdowns, dieEntries, total: sum };
}

export function buildHitRoll(
  preset: ActionPreset,
  mode: HitMode,
  identity: RollerIdentity
): RollPayload {
  const { hit, dieEntry } = rollHitInternal(preset.hitBonus, mode);
  const kind: RollKind =
    mode === "adv" ? "hit_adv" : mode === "disadv" ? "hit_disadv" : "hit_normal";

  return {
    id: makeRollId(),
    ...identity,
    actionName: `${preset.name} (Hit)`,
    kind,
    forcedNotation: buildForcedNotation([dieEntry]),
    formulaLabel: `${mode === "normal" ? "1d20" : "2d20"} ${formatSigned(preset.hitBonus)}`,
    hitResult: hit,
    grandTotal: hit.total,
    isNat20: hit.isNat20,
    isNat1: hit.isNat1,
    splashMessage: hit.isNat20
      ? pickRandom(CRIT_BANTER)
      : hit.isNat1
      ? pickRandom(FAIL_BANTER)
      : undefined,
    timestamp: Date.now(),
  };
}

export function buildDamageRoll(
  preset: ActionPreset,
  isCrit: boolean,
  critRule: CritRule,
  identity: RollerIdentity
): RollPayload {
  const { breakdowns, dieEntries, total } = rollDamageInternal(
    preset.groups,
    preset.flatModifier,
    isCrit,
    critRule
  );

  return {
    id: makeRollId(),
    ...identity,
    actionName: isCrit ? `${preset.name} (CRIT!)` : `${preset.name} (Damage)`,
    kind: isCrit ? "damage_crit" : "damage_normal",
    forcedNotation: buildForcedNotation(dieEntries),
    formulaLabel: formatPresetFormula(preset),
    damageGroups: breakdowns,
    damageFlatModifier: preset.flatModifier,
    damageTotal: total,
    grandTotal: total,
    isNat20: false,
    isNat1: false,
    timestamp: Date.now(),
  };
}

/**
 * Rolls Hit (d20 or 2d20) AND all mixed damage dice in a single 3D throw.
 * Automatically upgrades damage to a Critical Hit when the Hit d20 lands on Natural 20!
 */
export function buildComboRoll(
  preset: ActionPreset,
  hitMode: HitMode,
  critRule: CritRule,
  identity: RollerIdentity
): RollPayload {
  const { hit, dieEntry: hitEntry } = rollHitInternal(preset.hitBonus, hitMode);
  const { breakdowns, dieEntries, total } = rollDamageInternal(
    preset.groups,
    preset.flatModifier,
    hit.isNat20,
    critRule
  );

  const kind: RollKind =
    hitMode === "adv" ? "combo_adv" : hitMode === "disadv" ? "combo_disadv" : "combo";

  return {
    id: makeRollId(),
    ...identity,
    actionName: hit.isNat20 ? `${preset.name} (NAT 20 CRIT!)` : `${preset.name} (Hit + Dmg)`,
    kind,
    forcedNotation: buildForcedNotation([hitEntry, ...dieEntries]),
    formulaLabel: `Hit ${formatSigned(preset.hitBonus)} · ${formatPresetFormula(preset)}`,
    hitResult: hit,
    damageGroups: breakdowns,
    damageFlatModifier: preset.flatModifier,
    damageTotal: total,
    grandTotal: total,
    isNat20: hit.isNat20,
    isNat1: hit.isNat1,
    splashMessage: hit.isNat20
      ? pickRandom(CRIT_BANTER)
      : hit.isNat1
      ? pickRandom(FAIL_BANTER)
      : undefined,
    timestamp: Date.now(),
  };
}

export function buildQuickPoolRoll(
  counts: Partial<Record<DieSides, number>>,
  flatModifier: number,
  d20Mode: HitMode,
  identity: RollerIdentity
): RollPayload | null {
  const sidesOrder: DieSides[] = [20, 12, 10, 8, 6, 4, 100];
  const entries: { count: number; sides: DieSides; rolls: number[] }[] = [];
  const breakdowns: RollGroupBreakdown[] = [];

  // Special case: pure 1d20 with Adv or Disadv
  const activeSides = sidesOrder.filter((s) => (counts[s] ?? 0) > 0);
  if (
    activeSides.length === 1 &&
    activeSides[0] === 20 &&
    counts[20] === 1 &&
    d20Mode !== "normal"
  ) {
    const { hit, dieEntry } = rollHitInternal(flatModifier, d20Mode);
    return {
      id: makeRollId(),
      ...identity,
      actionName: `Quick d20 (${d20Mode === "adv" ? "Advantage" : "Disadvantage"})`,
      kind: d20Mode === "adv" ? "hit_adv" : "hit_disadv",
      forcedNotation: buildForcedNotation([dieEntry]),
      formulaLabel: `2d20${flatModifier !== 0 ? ` ${formatSigned(flatModifier)}` : ""}`,
      hitResult: hit,
      grandTotal: hit.total,
      isNat20: hit.isNat20,
      isNat1: hit.isNat1,
      splashMessage: hit.isNat20
        ? pickRandom(CRIT_BANTER)
        : hit.isNat1
        ? pickRandom(FAIL_BANTER)
        : undefined,
      timestamp: Date.now(),
    };
  }

  let sum = flatModifier;
  let singleD20Val: number | null = null;

  for (const sides of sidesOrder) {
    const count = Math.min(20, Math.max(0, Math.round(counts[sides] ?? 0)));
    if (count <= 0) continue;
    const rolls = Array.from({ length: count }, () => rollDie(sides));
    const subtotal = rolls.reduce((a, b) => a + b, 0);
    sum += subtotal;
    if (sides === 20 && count === 1 && activeSides.length === 1) {
      singleD20Val = rolls[0];
    }
    entries.push({ count, sides, rolls });
    breakdowns.push({
      label: `d${sides}`,
      notation: `${count}d${sides}`,
      rolls,
      crunchyBonus: 0,
      subtotal,
    });
  }

  if (entries.length === 0) return null;

  const isNat20 = singleD20Val === 20;
  const isNat1 = singleD20Val === 1;
  const formulaBase = entries.map((e) => `${e.count}d${e.sides}`).join(" + ");
  const formulaLabel =
    flatModifier !== 0 ? `${formulaBase} ${formatSigned(flatModifier)}` : formulaBase;

  return {
    id: makeRollId(),
    ...identity,
    actionName: `Quick Roll · ${formulaLabel}`,
    kind: "quick",
    forcedNotation: buildForcedNotation(entries),
    formulaLabel,
    damageGroups: breakdowns,
    damageFlatModifier: flatModifier,
    damageTotal: sum,
    grandTotal: sum,
    isNat20,
    isNat1,
    splashMessage: isNat20
      ? pickRandom(CRIT_BANTER)
      : isNat1
      ? pickRandom(FAIL_BANTER)
      : undefined,
    timestamp: Date.now(),
  };
}

export function buildD20CheckRoll(
  label: string,
  modifier: number,
  mode: HitMode,
  kind: "check" | "save",
  identity: RollerIdentity
): RollPayload {
  const { hit, dieEntry } = rollHitInternal(modifier, mode);

  return {
    id: makeRollId(),
    ...identity,
    actionName:
      mode === "normal"
        ? label
        : `${label} (${mode === "adv" ? "Adv" : "Dis"})`,
    kind,
    forcedNotation: buildForcedNotation([dieEntry]),
    formulaLabel: `${mode === "normal" ? "1d20" : "2d20"} ${formatSigned(modifier)}`,
    hitResult: hit,
    grandTotal: hit.total,
    isNat20: hit.isNat20,
    isNat1: hit.isNat1,
    splashMessage: hit.isNat20
      ? pickRandom(CRIT_BANTER)
      : hit.isNat1
      ? pickRandom(FAIL_BANTER)
      : undefined,
    timestamp: Date.now(),
  };
}

const VALID_SIDES = new Set<number>([4, 6, 8, 10, 12, 20, 100]);

/**
 * Parses a legacy damage string (e.g. "1d8 + 2d6 + 4", "2d6+3 slashing")
 * into structured multi-dice DamageDiceGroup[] + flatModifier.
 */
export function parseFormulaToPresetGroups(raw: string): {
  groups: DamageDiceGroup[];
  flatModifier: number;
} {
  const lower = raw.toLowerCase();
  let detectedType: DamageType = "slashing";
  for (const key of Object.keys(DAMAGE_TYPE_META) as DamageType[]) {
    if (lower.includes(key)) {
      detectedType = key;
      break;
    }
  }

  const cleaned = lower.replace(/[^0-9d+-]/g, "");
  const chunks = cleaned.match(/[+-]?[^+-]+/g) || [];
  const groups: DamageDiceGroup[] = [];
  let flatModifier = 0;

  for (const chunk of chunks) {
    if (chunk.includes("d")) {
      const m = chunk.match(/^[+-]?(\d*)d(\d+)$/);
      if (m) {
        const count = Math.max(1, parseInt(m[1] || "1", 10) || 1);
        const sides = parseInt(m[2], 10);
        if (VALID_SIDES.has(sides)) {
          groups.push({
            id: `g-${Math.random().toString(36).slice(2, 7)}`,
            count,
            sides: sides as DieSides,
            damageType: detectedType,
          });
        }
      }
    } else {
      const num = parseInt(chunk, 10);
      if (!Number.isNaN(num)) flatModifier += num;
    }
  }

  if (groups.length === 0) {
    groups.push({
      id: `g-${Math.random().toString(36).slice(2, 7)}`,
      count: 1,
      sides: 8,
      damageType: detectedType,
    });
  }

  return { groups, flatModifier };
}
