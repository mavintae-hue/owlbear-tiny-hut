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

  it("ignores stale older ceremony banners and preserves newer HP edits in gm-monsters", () => {
    const base = {
      ...createEmptyCombatState(),
      active: true,
      rollInitBannerAt: 2000,
      updatedAt: 5000,
      ceremonyPhase: "gm-monsters" as const,
      combatants: [
        makeCombatant({ id: "h1", name: "A", hasRolled: true, initiative: 18, hp: 12 }),
        makeCombatant({ id: "m1", name: "Custom", isEnemy: true, hasRolled: false, hp: 30 }),
      ],
    };
    const olderBanner = { ...base, rollInitBannerAt: 1000, updatedAt: 1500 };
    expect(mergeCombatRollUpdate(base, olderBanner).rollInitBannerAt).toBe(2000);

    const staleIncoming = {
      ...base,
      updatedAt: 4000,
      combatants: [makeCombatant({ id: "h1", name: "A", hasRolled: true, initiative: 18, hp: 20 })],
    };
    const merged = mergeCombatRollUpdate(base, staleIncoming);
    expect(merged.combatants.find((c) => c.id === "h1")?.hp).toBe(12);
    expect(merged.combatants.find((c) => c.id === "m1")?.name).toBe("Custom");
  });

  it("clamps invalid turnIndex and preserves economy/conditions on backward step", () => {
    const state = {
      ...createEmptyCombatState(),
      active: true,
      round: 2,
      turnIndex: -5,
      combatants: [
        makeCombatant({
          id: "h1",
          name: "A",
          actionUsed: true,
          conditions: [{ id: "c1", name: "Blessed", roundsRemaining: 2 }],
        }),
        makeCombatant({ id: "h2", name: "B", actionUsed: true }),
      ],
    };
    const fwd = advanceCombatTurn(state, 1);
    expect(fwd.turnIndex).toBe(1);
    expect(fwd.round).toBe(2);

    const back = advanceCombatTurn({ ...state, turnIndex: 1 }, -1);
    expect(back.turnIndex).toBe(0);
    expect(back.combatants[0].actionUsed).toBe(true);
    expect(back.combatants[0].conditions[0].roundsRemaining).toBe(2);
  });

  it("handles NaN initiative values cleanly in sortCombatants", () => {
    const sorted = sortCombatants([
      makeCombatant({ id: "bad", name: "Bad", initiative: Number.NaN, initBonus: 0 }),
      makeCombatant({ id: "good", name: "Good", initiative: 15, initBonus: 2 }),
    ]);
    expect(sorted[0].id).toBe("good");
  });

  it("activates fresh combat state cleanly when base is inactive/empty", () => {
    const empty = createEmptyCombatState();
    const fresh = {
      ...createEmptyCombatState(),
      active: true,
      rollInitBannerAt: Date.now(),
      ceremonyPhase: "rolling" as const,
      combatants: [makeCombatant({ id: "h1", name: "Hero", hasRolled: false, initiative: 0 })],
    };
    const merged = mergeCombatRollUpdate(empty, fresh);
    expect(merged.active).toBe(true);
    expect(merged.ceremonyPhase).toBe("rolling");
    expect(merged.combatants).toHaveLength(1);
  });

  it("ignores stale inactive state and prevents ceremony phase/initBonus regression", () => {
    const activeBase = {
      ...createEmptyCombatState(),
      active: true,
      rollInitBannerAt: 2000,
      updatedAt: 5000,
      ceremonyPhase: "gm-monsters" as const,
      combatants: [
        makeCombatant({ id: "m1", name: "Goblin", isEnemy: true, hasRolled: false, initBonus: 5 }),
      ],
    };
    const staleOff = { ...createEmptyCombatState(), active: false, updatedAt: 1000 };
    expect(mergeCombatRollUpdate(activeBase, staleOff).active).toBe(true);

    const staleRolling = {
      ...activeBase,
      updatedAt: 4000,
      ceremonyPhase: "rolling" as const,
      combatants: [
        makeCombatant({ id: "m1", name: "Goblin", isEnemy: true, hasRolled: false, initBonus: 1 }),
      ],
    };
    const merged = mergeCombatRollUpdate(activeBase, staleRolling);
    expect(merged.ceremonyPhase).toBe("gm-monsters");
    expect(merged.combatants.find((c) => c.id === "m1")?.initBonus).toBe(5);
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
