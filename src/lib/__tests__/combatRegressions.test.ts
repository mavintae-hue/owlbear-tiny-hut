import { describe, expect, it } from "vitest";
import {
  buildBatchInitiativeRoll,
  buildDamageRoll,
  parseFormulaToPresetGroups,
  type RollerIdentity,
} from "@/lib/diceEngine";
import { resolveEmbersEffect } from "@/lib/embersBridge";
import type { ActionPreset } from "@/lib/types";

const identity: RollerIdentity = {
  playerId: "p-1",
  playerName: "Tester",
  playerColor: "#D9A441",
  diceColor: "#9B111E",
  diceTheme: "dragon",
  isSecret: false,
};

describe("diceEngine parseFormulaToPresetGroups regressions", () => {
  it("parses dice formulas with damage-type words containing 'd'", () => {
    const cold = parseFormulaToPresetGroups("8d6 cold");
    expect(cold.groups).toHaveLength(1);
    expect(cold.groups[0].count).toBe(8);
    expect(cold.groups[0].sides).toBe(6);
    expect(cold.groups[0].damageType).toBe("cold");
    expect(cold.flatModifier).toBe(0);

    const radiant = parseFormulaToPresetGroups("4d8 radiant + 5");
    expect(radiant.groups[0].count).toBe(4);
    expect(radiant.groups[0].sides).toBe(8);
    expect(radiant.groups[0].damageType).toBe("radiant");
    expect(radiant.flatModifier).toBe(5);

    const acid = parseFormulaToPresetGroups("3d6 + 2d4 acid - 1");
    expect(acid.groups).toHaveLength(2);
    expect(acid.groups[0]).toMatchObject({ count: 3, sides: 6 });
    expect(acid.groups[1]).toMatchObject({ count: 2, sides: 4 });
    expect(acid.flatModifier).toBe(-1);
  });

  it("clamps total damage to >= 0 when flat modifier is strongly negative", () => {
    const preset: ActionPreset = {
      id: "neg-test",
      name: "Feeble Strike",
      hasHit: false,
      hitBonus: 0,
      groups: [{ id: "g1", count: 1, sides: 4, damageType: "bludgeoning" }],
      flatModifier: -100,
      range: "5 ft.",
      notes: "",
    };
    const roll = buildDamageRoll(preset, false, "double", identity);
    expect(roll.grandTotal).toBe(0);
    expect(roll.damageTotal).toBe(0);
  });

  it("sets isNat1 accurately in buildBatchInitiativeRoll", () => {
    const withNat1 = buildBatchInitiativeRoll(
      [{ name: "Goblin", d20: 1, bonus: 2, total: 3 }],
      identity,
      "Monsters"
    );
    expect(withNat1.isNat1).toBe(true);
    expect(withNat1.isNat20).toBe(false);

    const withBoth = buildBatchInitiativeRoll(
      [
        { name: "Goblin", d20: 1, bonus: 2, total: 3 },
        { name: "Boss", d20: 20, bonus: 3, total: 23 },
      ],
      identity,
      "Monsters"
    );
    expect(withBoth.isNat20).toBe(true);
    expect(withBoth.isNat1).toBe(false);
  });
});

describe("embersBridge word-boundary matching", () => {
  it("does not match 'shield' inside unrelated words", () => {
    const res = resolveEmbersEffect("Shielding Ward", "sphere");
    expect(res.id).not.toBe("shield.complete");
  });

  it("still matches exact spell names", () => {
    expect(resolveEmbersEffect("Shield", "single").id).toBe("shield.complete");
    expect(resolveEmbersEffect("Fireball", "sphere").id).toBe("fireball.explosion");
  });
});
