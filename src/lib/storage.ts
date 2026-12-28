"use client";

import {
  DEFAULT_BUFFS,
  DEFAULT_SETTINGS,
  DEFAULT_SPELL_SLOTS,
  STARTER_PRESETS,
} from "./constants";
import { ActionPreset, ExportBundle, ParsedCharacter, UserSettings } from "./types";

const PRESETS_KEY = "tinyhut_presets_v1";
const CHARACTER_KEY = "tinyhut_character_v1";
const SETTINGS_KEY = "tinyhut_settings_v1";

export function loadPresets(): ActionPreset[] {
  if (typeof window === "undefined") return STARTER_PRESETS;
  try {
    const raw = window.localStorage.getItem(PRESETS_KEY);
    if (!raw) return STARTER_PRESETS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      // Backfill v2/v3 defaults on starter presets for returning users
      return (parsed as ActionPreset[]).map((p) => {
        if (p.id === "starter-fireball" && !p.spellLevel) {
          return {
            ...p,
            category: p.category ?? "spell",
            spellLevel: 3,
            upcastDiceCount: p.upcastDiceCount ?? 1,
            upcastDieSides: p.upcastDieSides ?? 6,
          };
        }
        return {
          ...p,
          category: p.category ?? (p.spellLevel ? "spell" : "action"),
        };
      });
    }
  } catch {
    // ignore
  }
  return STARTER_PRESETS;
}

export function savePresets(presets: ActionPreset[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // ignore
  }
}

export function loadCharacter(): ParsedCharacter | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CHARACTER_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as ParsedCharacter;
  } catch {
    return null;
  }
}

export function saveCharacter(character: ParsedCharacter | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!character) {
      window.localStorage.removeItem(CHARACTER_KEY);
    } else {
      window.localStorage.setItem(CHARACTER_KEY, JSON.stringify(character));
    }
  } catch {
    // ignore
  }
}

export function loadSettings(): UserSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const rawParsed: unknown = JSON.parse(raw);
    if (!rawParsed || typeof rawParsed !== "object" || Array.isArray(rawParsed)) {
      return DEFAULT_SETTINGS;
    }
    const parsed = rawParsed as Partial<UserSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      buffs: {
        ...DEFAULT_BUFFS,
        ...(parsed.buffs ?? {}),
        rageBonus: ([1, 2, 3, 4].includes(Number(parsed.buffs?.rageBonus))
          ? Number(parsed.buffs?.rageBonus)
          : 2) as 1 | 2 | 3 | 4,
      },
      deathSaves: {
        successes: parsed.deathSaves?.successes ?? 0,
        failures: parsed.deathSaves?.failures ?? 0,
      },
      spellSlots: { ...DEFAULT_SPELL_SLOTS, ...(parsed.spellSlots ?? {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: UserSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function buildExportBundle(
  presets: ActionPreset[],
  character: ParsedCharacter | null,
  settings: UserSettings
): ExportBundle {
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    presets,
    character,
    settings,
  };
}
