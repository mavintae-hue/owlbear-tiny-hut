import { describe, expect, it } from "vitest";
import {
  abilitySavesEqual,
  applyDamageWithTempHp,
  applyHealing,
  extractSavesFromCharacter,
  extractVitalsFromItems,
  getTokenSaveBonus,
  sanitizeAbilitySaves,
} from "@/lib/tokenSync";
import { TOKEN_VITALS_META_KEY } from "@/lib/constants";
import type { Item } from "@owlbear-rodeo/sdk";

describe("tokenSync per-ability saving throw helpers", () => {
  it("extracts full and abbreviated save names from character sheet", () => {
    const saves = extractSavesFromCharacter([
      { name: "Strength", modifier: 5 },
      { name: "DEX", modifier: 2 },
      { name: "Constitution", modifier: 4 },
      { name: "Wisdom", modifier: -1 },
      { name: "Unknown", modifier: 99 },
    ]);
    expect(saves).toEqual({ STR: 5, DEX: 2, CON: 4, WIS: -1 });
  });

  it("sanitizes invalid or non-finite values out of metadata saves", () => {
    expect(
      sanitizeAbilitySaves({ STR: 3, DEX: NaN, CON: 1.6, CHA: "bad", FOO: 9 })
    ).toEqual({ STR: 3, CON: 2 });
    expect(sanitizeAbilitySaves(null)).toBeUndefined();
    expect(sanitizeAbilitySaves([])).toBeUndefined();
  });

  it("compares AbilitySaveMap objects accurately", () => {
    expect(abilitySavesEqual(undefined, undefined)).toBe(true);
    expect(abilitySavesEqual({ STR: 2, WIS: 4 }, { STR: 2, WIS: 4 })).toBe(true);
    expect(abilitySavesEqual({ STR: 2 }, { STR: 3 })).toBe(false);
    expect(abilitySavesEqual({ STR: 2 }, undefined)).toBe(false);
  });

  it("falls back to initBonus only for DEX when saves are missing", () => {
    expect(getTokenSaveBonus({ saves: { CON: 6, DEX: 1 }, initBonus: 4 }, "CON")).toBe(6);
    expect(getTokenSaveBonus({ saves: { CON: 6, DEX: 1 }, initBonus: 4 }, "DEX")).toBe(1);
    expect(getTokenSaveBonus({ initBonus: 4 }, "DEX")).toBe(4);
    expect(getTokenSaveBonus({ initBonus: 4 }, "WIS")).toBe(0);
  });

  it("preserves sanitized saves when extracting vitals from OBR items", () => {
    const item = {
      id: "tok-1",
      name: "Vex",
      layer: "CHARACTER",
      type: "IMAGE",
      image: { url: "https://example.com/vex.png" },
      metadata: {
        [TOKEN_VITALS_META_KEY]: {
          tokenId: "tok-1",
          name: "Vex",
          hp: 25,
          maxHp: 30,
          tempHp: 5,
          ac: 15,
          initBonus: 3,
          saves: { DEX: 6, WIS: 2, BOGUS: 99 },
        },
      },
    } as unknown as Item;

    const extracted = extractVitalsFromItems([item]);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].saves).toEqual({ DEX: 6, WIS: 2 });
  });
});

describe("tokenSync HP/Temp HP math", () => {
  const base = {
    tokenId: "tok-1",
    name: "Grog",
    hp: 40,
    maxHp: 50,
    tempHp: 10,
    ac: 16,
    updatedAt: 0,
  };

  it("absorbs damage with tempHp before reducing real HP", () => {
    const afterSmall = applyDamageWithTempHp(base, 6);
    expect(afterSmall.next.tempHp).toBe(4);
    expect(afterSmall.next.hp).toBe(40);
    expect(afterSmall.totalDamageTaken).toBe(6);

    const afterLarge = applyDamageWithTempHp(base, 25);
    expect(afterLarge.next.tempHp).toBe(0);
    expect(afterLarge.next.hp).toBe(25);

    const afterOverkill = applyDamageWithTempHp(base, 999);
    expect(afterOverkill.next.tempHp).toBe(0);
    expect(afterOverkill.next.hp).toBe(0);
  });

  it("heals up to maxHp without changing tempHp", () => {
    expect(applyHealing(base, 5).hp).toBe(45);
    expect(applyHealing(base, 50).hp).toBe(50);
    expect(applyHealing(base, 50).tempHp).toBe(10);
  });
});
