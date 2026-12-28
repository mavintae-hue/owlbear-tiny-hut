import { describe, expect, it } from "vitest";
import { lookupDndSpell } from "@/lib/dndSpellCatalog";
import { matchSpellVfx } from "@/lib/jb2aIndex";

describe("dndSpellCatalog word-boundary matching", () => {
  it("matches exact spell names case-insensitively", () => {
    expect(lookupDndSpell("Fireball")).toMatchObject({
      name: "fireball",
      level: 3,
      aoeShape: "sphere",
      aoeFeet: 20,
      saveAbility: "DEX",
    });
  });

  it("matches spell names inside parenthetical cast labels", () => {
    expect(lookupDndSpell("Cast Fireball (Lv 4)")?.name).toBe("fireball");
  });

  it("does not false-match substrings inside unrelated words", () => {
    expect(lookupDndSpell("Charming Strike")).toBeNull();
    expect(lookupDndSpell("Hexblade Curse")).toBeNull();
    expect(lookupDndSpell("Baneberry")).toBeNull();
    expect(lookupDndSpell("Slowdown")).toBeNull();
  });
});

describe("jb2aIndex matchSpellVfx", () => {
  it("matches verified spells directly", () => {
    expect(matchSpellVfx("Eldritch Blast")?.id).toBe("eldritch-blast");
    expect(matchSpellVfx("Magic Missile")?.id).toBe("magic-missile");
  });

  it("does not false-match short keywords inside unrelated words", () => {
    expect(matchSpellVfx("Hexblade Curse")).toBeNull();
  });

  it("falls back to catalog metadata for non-featured spells", () => {
    const match = matchSpellVfx("Synaptic Static");
    expect(match).not.toBeNull();
    expect(match?.aoeShape).toBe("sphere");
  });
});
