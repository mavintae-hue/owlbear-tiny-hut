import { CRIT_BANTER, DAMAGE_TYPE_META, DEFAULT_BUFFS, FAIL_BANTER } from "./constants";
import {
  ActionPreset,
  CombatBuffs,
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
  mode: HitMode,
  bonusD4Label?: string
): {
  hit: HitRollBreakdown;
  dieEntries: { count: number; sides: number; rolls: number[] }[];
} {
  const count = mode === "normal" ? 1 : 2;
  const rawRolls = Array.from({ length: count }, () => rollDie(20));
  const chosen =
    mode === "adv"
      ? Math.max(...rawRolls)
      : mode === "disadv"
      ? Math.min(...rawRolls)
      : rawRolls[0];

  const dieEntries: { count: number; sides: number; rolls: number[] }[] = [
    { count, sides: 20, rolls: rawRolls },
  ];

  const bonusDice: { label: string; roll: number }[] = [];
  let extra = 0;
  if (bonusD4Label) {
    const r4 = rollDie(4);
    bonusDice.push({ label: bonusD4Label, roll: r4 });
    dieEntries.push({ count: 1, sides: 4, rolls: [r4] });
    extra += r4;
  }

  return {
    hit: {
      chosen,
      rawRolls,
      bonusDice: bonusDice.length > 0 ? bonusDice : undefined,
      modifier: hitBonus,
      total: chosen + hitBonus + extra,
      mode,
      isNat20: chosen === 20,
      isNat1: chosen === 1,
    },
    dieEntries,
  };
}

function rollDamageInternal(
  preset: ActionPreset,
  isCrit: boolean,
  critRule: CritRule,
  buffs: CombatBuffs = DEFAULT_BUFFS,
  castLevel?: number
): {
  breakdowns: RollGroupBreakdown[];
  dieEntries: { count: number; sides: number; rolls: number[] }[];
  flatMod: number;
  total: number;
  buffLabels: string[];
} {
  const baseGroups: DamageDiceGroup[] =
    preset.groups.length > 0
      ? preset.groups.map((g) => ({ ...g }))
      : [{ id: "fallback", count: 1, sides: 6 as DieSides, damageType: "slashing" as DamageType }];

  // Apply Spell Upcasting if castLevel > preset.spellLevel
  if (
    preset.spellLevel &&
    castLevel &&
    castLevel > preset.spellLevel &&
    preset.upcastDiceCount &&
    preset.upcastDiceCount > 0
  ) {
    const extraLevels = castLevel - preset.spellLevel;
    const extraCount = extraLevels * preset.upcastDiceCount;
    const upcastSides = preset.upcastDieSides ?? baseGroups[0].sides;
    if (baseGroups[0].sides === upcastSides) {
      baseGroups[0] = { ...baseGroups[0], count: baseGroups[0].count + extraCount };
    } else {
      baseGroups.push({
        id: "upcast-extra",
        count: extraCount,
        sides: upcastSides,
        damageType: baseGroups[0].damageType,
      });
    }
  }

  const buffLabels: string[] = [];

  // Apply Hunter's Mark / Hex (+1d6) on weapon/attack presets
  if (buffs.huntersMark && preset.hasHit) {
    baseGroups.push({
      id: "buff-mark",
      count: 1,
      sides: 6,
      damageType: "custom",
      customLabel: "Mark/Hex",
    });
    buffLabels.push("Mark/Hex +1d6");
  }

  let flatMod = preset.flatModifier;
  if (buffs.rage && preset.hasHit) {
    const rb = buffs.rageBonus ?? 2;
    flatMod += rb;
    buffLabels.push(`Rage +${rb}`);
  }

  const breakdowns: RollGroupBreakdown[] = [];
  const dieEntries: { count: number; sides: number; rolls: number[] }[] = [];
  let sum = flatMod;

  for (const g of baseGroups) {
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

  return { breakdowns, dieEntries, flatMod, total: Math.max(0, sum), buffLabels };
}

export function buildHitRoll(
  preset: ActionPreset,
  mode: HitMode,
  identity: RollerIdentity,
  buffs: CombatBuffs = DEFAULT_BUFFS
): RollPayload {
  const { hit, dieEntries } = rollHitInternal(
    preset.hitBonus,
    mode,
    buffs.bless ? "Bless" : undefined
  );
  const kind: RollKind =
    mode === "adv" ? "hit_adv" : mode === "disadv" ? "hit_disadv" : "hit_normal";

  return {
    id: makeRollId(),
    ...identity,
    actionName: `${preset.name} (Hit)`,
    kind,
    sourcePresetId: preset.id,
    activeBuffLabels: buffs.bless ? ["Bless +1d4"] : undefined,
    forcedNotation: buildForcedNotation(dieEntries),
    formulaLabel: `${mode === "normal" ? "1d20" : "2d20"} ${formatSigned(preset.hitBonus)}${
      buffs.bless ? " + 1d4" : ""
    }`,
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
  identity: RollerIdentity,
  buffs: CombatBuffs = DEFAULT_BUFFS,
  castLevel?: number
): RollPayload {
  const { breakdowns, dieEntries, flatMod, total, buffLabels } = rollDamageInternal(
    preset,
    isCrit,
    critRule,
    buffs,
    castLevel
  );

  const lvlTag =
    preset.spellLevel && castLevel && castLevel > preset.spellLevel
      ? ` (Lv ${castLevel})`
      : "";

  return {
    id: makeRollId(),
    ...identity,
    actionName: isCrit
      ? `${preset.name}${lvlTag} (CRIT!)`
      : `${preset.name}${lvlTag} (Damage)`,
    kind: isCrit ? "damage_crit" : "damage_normal",
    sourcePresetId: preset.id,
    castLevel,
    activeBuffLabels: buffLabels.length > 0 ? buffLabels : undefined,
    forcedNotation: buildForcedNotation(dieEntries),
    formulaLabel: formatPresetFormula(preset),
    damageGroups: breakdowns,
    damageFlatModifier: flatMod,
    damageTotal: total,
    grandTotal: total,
    isNat20: false,
    isNat1: false,
    timestamp: Date.now(),
  };
}

export function buildComboRoll(
  preset: ActionPreset,
  hitMode: HitMode,
  critRule: CritRule,
  identity: RollerIdentity,
  buffs: CombatBuffs = DEFAULT_BUFFS,
  castLevel?: number
): RollPayload {
  const { hit, dieEntries: hitEntries } = rollHitInternal(
    preset.hitBonus,
    hitMode,
    buffs.bless ? "Bless" : undefined
  );
  const { breakdowns, dieEntries: dmgEntries, flatMod, total, buffLabels } =
    rollDamageInternal(preset, hit.isNat20, critRule, buffs, castLevel);

  const kind: RollKind =
    hitMode === "adv" ? "combo_adv" : hitMode === "disadv" ? "combo_disadv" : "combo";

  const allBuffs = [...(buffs.bless ? ["Bless +1d4"] : []), ...buffLabels];

  return {
    id: makeRollId(),
    ...identity,
    actionName: hit.isNat20 ? `${preset.name} (NAT 20 CRIT!)` : `${preset.name} (Hit + Dmg)`,
    kind,
    sourcePresetId: preset.id,
    castLevel,
    activeBuffLabels: allBuffs.length > 0 ? allBuffs : undefined,
    forcedNotation: buildForcedNotation([...hitEntries, ...dmgEntries]),
    formulaLabel: `Hit ${formatSigned(preset.hitBonus)} · ${formatPresetFormula(preset)}`,
    hitResult: hit,
    damageGroups: breakdowns,
    damageFlatModifier: flatMod,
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

  const activeSides = sidesOrder.filter((s) => (counts[s] ?? 0) > 0);
  if (
    activeSides.length === 1 &&
    activeSides[0] === 20 &&
    counts[20] === 1 &&
    d20Mode !== "normal"
  ) {
    const { hit, dieEntries } = rollHitInternal(flatModifier, d20Mode);
    return {
      id: makeRollId(),
      ...identity,
      actionName: `Quick d20 (${d20Mode === "adv" ? "Advantage" : "Disadvantage"})`,
      kind: d20Mode === "adv" ? "hit_adv" : "hit_disadv",
      forcedNotation: buildForcedNotation(dieEntries),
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
  identity: RollerIdentity,
  buffs: CombatBuffs = DEFAULT_BUFFS
): RollPayload {
  const bonusLabel =
    kind === "save" && buffs.bless
      ? "Bless"
      : kind === "check" && buffs.guidance
      ? "Guidance"
      : undefined;

  const { hit, dieEntries } = rollHitInternal(modifier, mode, bonusLabel);

  return {
    id: makeRollId(),
    ...identity,
    actionName:
      mode === "normal"
        ? label
        : `${label} (${mode === "adv" ? "Adv" : "Dis"})`,
    kind,
    activeBuffLabels: bonusLabel ? [`${bonusLabel} +1d4`] : undefined,
    forcedNotation: buildForcedNotation(dieEntries),
    formulaLabel: `${mode === "normal" ? "1d20" : "2d20"} ${formatSigned(modifier)}${
      bonusLabel ? " + 1d4" : ""
    }`,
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

export function buildDeathSaveRoll(identity: RollerIdentity): RollPayload {
  const { hit, dieEntries } = rollHitInternal(0, "normal");
  const outcome =
    hit.chosen === 20
      ? "revive"
      : hit.chosen === 1
      ? "crit_fail"
      : hit.chosen >= 10
      ? "success"
      : "fail";

  return {
    id: makeRollId(),
    ...identity,
    actionName:
      outcome === "revive"
        ? "Death Save (NAT 20 — Regain 1 HP!)"
        : outcome === "crit_fail"
        ? "Death Save (NAT 1 — 2 Failures!)"
        : outcome === "success"
        ? "Death Save (Success)"
        : "Death Save (Failure)",
    kind: "death_save",
    forcedNotation: buildForcedNotation(dieEntries),
    formulaLabel: "1d20 Death Save",
    hitResult: hit,
    grandTotal: hit.total,
    isNat20: hit.isNat20,
    isNat1: hit.isNat1,
    deathSaveOutcome: outcome,
    splashMessage: hit.isNat20
      ? "รอดตาย! ลุกขึ้นมา +1 HP!"
      : hit.isNat1
      ? "เห้ออออออ... 2 Failure!"
      : undefined,
    timestamp: Date.now(),
  };
}

const VALID_SIDES = new Set<number>([4, 6, 8, 10, 12, 20, 100]);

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

  const groups: DamageDiceGroup[] = [];
  let flatModifier = 0;

  // Match optional sign + whitespace + dice term (e.g. "8d6", "+ 2d8", "- 1d4") or flat integer (e.g. "+ 4", "- 1"),
  // ignoring damage-type words like "cold", "acid", "radiant", or "thunder" that contain the letter 'd'.
  const tokenRe = /(?:^|[\s])([+-]?)\s*(\d*d\d+|\d+)(?=$|[\s+-])/g;
  let tok: RegExpExecArray | null;
  while ((tok = tokenRe.exec(lower)) !== null) {
    const sign = tok[1] === "-" ? -1 : 1;
    const body = tok[2];
    if (body.includes("d")) {
      const m = body.match(/^(\d*)d(\d+)$/);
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
      const num = parseInt(body, 10);
      if (!Number.isNaN(num)) flatModifier += sign * num;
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

/**
 * Build a deterministic RollPayload for 1 or more Initiative rolls so 3D dice (/arena),
 * Room Roll Log, and the floating D&D Popup Roll Log (/roll-log) display them identically
 * to normal checks & attacks.
 */
export function buildBatchInitiativeRoll(
  entries: { name: string; d20: number; bonus: number; total: number }[],
  identity: RollerIdentity,
  batchTitle = "Monster Initiatives"
): RollPayload {
  if (entries.length === 1) {
    const e = entries[0];
    const isNat20 = e.d20 === 20;
    const isNat1 = e.d20 === 1;
    return {
      id: makeRollId(),
      timestamp: Date.now(),
      playerId: identity.playerId,
      playerName: e.name || identity.playerName,
      playerColor: identity.playerColor,
      actionName: "Initiative",
      kind: "check",
      formulaLabel: `1d20 ${formatSigned(e.bonus)}`,
      forcedNotation: buildForcedNotation([{ count: 1, sides: 20, rolls: [e.d20] }]),
      hitResult: {
        chosen: e.d20,
        rawRolls: [e.d20],
        modifier: e.bonus,
        total: e.total,
        mode: "normal",
        isNat20,
        isNat1,
      },
      grandTotal: e.total,
      isNat20,
      isNat1,
      splashMessage: isNat20
        ? pickRandom(CRIT_BANTER)
        : isNat1
        ? pickRandom(FAIL_BANTER)
        : undefined,
      isSecret: identity.isSecret,
      diceColor: identity.diceColor,
      diceTheme: identity.diceTheme,
    };
  }

  const d20s = entries.map((e) => e.d20);
  const highest = Math.max(...entries.map((e) => e.total));
  const anyNat20 = entries.some((e) => e.d20 === 20);
  return {
    id: makeRollId(),
    timestamp: Date.now(),
    playerId: identity.playerId,
    playerName: identity.playerName,
    playerColor: identity.playerColor,
    actionName: batchTitle,
    kind: "quick",
    formulaLabel: `${d20s.length}d20 Initiative`,
    forcedNotation: buildForcedNotation([{ count: d20s.length, sides: 20, rolls: d20s }]),
    damageGroups: entries.map((e) => ({
      label: `${e.name} (d20 ${e.d20} ${formatSigned(e.bonus)})`,
      notation: `1d20${formatSigned(e.bonus)}`,
      count: 1,
      sides: 20,
      rolls: [e.d20],
      crunchyBonus: 0,
      subtotal: e.total,
    })),
    grandTotal: highest,
    isNat20: anyNat20,
    isNat1: false,
    splashMessage: anyNat20 ? pickRandom(CRIT_BANTER) : undefined,
    isSecret: identity.isSecret,
    diceColor: identity.diceColor,
    diceTheme: identity.diceTheme,
  };
}
