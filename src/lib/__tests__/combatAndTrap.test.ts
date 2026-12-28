import { describe, expect, it } from "vitest";
import {
  advanceCombatTurn,
  createEmptyCombatState,
  mergeCombatRollUpdate,
  sortCombatants,
} from "@/lib/combatSync";
import { computeMemoryLength, computeSweetSpotWidthPct } from "@/lib/trapSync";
import type { Combatant } from "@/lib/types";

const makeCombatant = (overrides: Partial<Combatant>): Combatant => ({
  id: "c-1",
  name: "Hero",
  isEnemy: false,
  hideHpNumbers: false,
  hp: 20,
  maxHp: 20,
  tempHp: 0,
  ac: 14,
  initiative: 10,
  initBonus: 2,
  hasRolled: true,
  actionUsed: false,
  bonusUsed: false,
  reactionUsed: false,
  conditions: [],
  deathSaves: { successes: 0, failures: 0 },
  ...overrides,
});

describe("combatSync turn order and merging", () => {
  it("sorts combatants by initiative desc, then initBonus desc, then name", () => {
    const sorted = sortCombatants([
      makeCombatant({ id: "a", name: "Zoe", initiative: 12, initBonus: 1 }),
      makeCombatant({ id: "b", name: "Alex", initiative: 12, initBonus: 3 }),
      makeCombatant({ id: "c", name: "Boss", initiative: 18, initBonus: 2 }),
    ]);
    expect(sorted.map((c) => c.id)).toEqual(["c", "b", "a"]);
  });

  it("advances turns forward, increments round, and decrements round-based conditions", () => {
    const state = {
      ...createEmptyCombatState(),
      active: true,
      round: 1,
      turnIndex: 1,
      combatants: [
        makeCombatant({
          id: "h1",
          name: "A",
          initiative: 15,
          conditions: [{ id: "cond1", name: "Blessed", roundsRemaining: 2 }],
        }),
        makeCombatant({ id: "h2", name: "B", initiative: 10 }),
      ],
    };
    const next = advanceCombatTurn(state, 1);
    expect(next.round).toBe(2);
    expect(next.turnIndex).toBe(0);
    expect(next.combatants[0].conditions[0].roundsRemaining).toBe(1);
  });

  it("preserves hero ceremony rolls during mergeCombatRollUpdate", () => {
    const prev = {
      ...createEmptyCombatState(),
      active: true,
      ceremonyPhase: "rolling" as const,
      combatants: [
        makeCombatant({ id: "h1", name: "A", hasRolled: true, initiative: 19 }),
        makeCombatant({ id: "h2", name: "B", hasRolled: false, initiative: 0 }),
      ],
    };
    const incoming = {
      ...prev,
      combatants: [
        makeCombatant({ id: "h1", name: "A", hasRolled: false, initiative: 0 }),
        makeCombatant({ id: "h2", name: "B", hasRolled: true, initiative: 14 }),
      ],
    };
    const merged = mergeCombatRollUpdate(prev, incoming);
    expect(merged.combatants.find((c) => c.id === "h1")?.initiative).toBe(19);
    expect(merged.combatants.find((c) => c.id === "h2")?.initiative).toBe(14);
  });
});

describe("trapSync difficulty scaling", () => {
  it("scales lockpick sweet spot width smoothly within bounds", () => {
    const easy = computeSweetSpotWidthPct(8, 10);
    const hard = computeSweetSpotWidthPct(0, 20);
    expect(easy).toBeGreaterThan(hard);
    expect(hard).toBeGreaterThanOrEqual(12);
    expect(easy).toBeLessThanOrEqual(44);
  });

  it("scales memory sequence length based on DC vs skill bonus", () => {
    expect(computeMemoryLength(10, 6)).toBeLessThanOrEqual(computeMemoryLength(20, 0));
  });
});
