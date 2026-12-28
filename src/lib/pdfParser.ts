"use client";

import * as pdfjsLib from "pdfjs-dist";
import {
  ActionCategory,
  ParsedAction,
  ParsedCharacter,
  ParsedFeat,
  ParsedSpell,
  SpellKind,
  SpellSlotsMap,
} from "./types";

if (typeof window !== "undefined") {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
}

interface PdfAnnotation {
  fieldName?: string;
  fieldValue?: unknown;
  buttonValue?: unknown;
  exportValue?: unknown;
}

function cleanVal(ann: PdfAnnotation | undefined): string {
  if (!ann) return "";
  return String(ann.fieldValue || ann.buttonValue || ann.exportValue || "").trim();
}

function extractFirstDice(text: string): string {
  const m = text.match(/(\d+d\d+(?:\s*[+-]\s*\d+)?)/i);
  return m ? m[1].replace(/\s+/g, "") : "";
}

/**
 * Parses D&D Beyond's "=== ACTIONS ===", "=== BONUS ACTIONS ===", "=== REACTIONS ==="
 * multiline text blocks (commonly stored in Actions1 / Actions2 / FeaturesTraits fields).
 */
function parseStructuredActionText(
  rawText: string,
  outActions: ParsedAction[],
  outBonus: ParsedAction[],
  outReactions: ParsedAction[]
) {
  if (!rawText.trim()) return;
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let currentBucket: ActionCategory = "action";
  const seen = new Set<string>(
    [...outActions, ...outBonus, ...outReactions].map((a) => a.name.toLowerCase())
  );

  for (const line of lines) {
    if (/===\s*ACTIONS\s*===/i.test(line)) {
      currentBucket = "action";
      continue;
    }
    if (/===\s*BONUS\s+ACTIONS\s*===/i.test(line)) {
      currentBucket = "bonus";
      continue;
    }
    if (/===\s*REACTIONS\s*===/i.test(line)) {
      currentBucket = "reaction";
      continue;
    }
    if (/===\s*(SPECIAL|LIMITED|OTHER)/i.test(line)) {
      currentBucket = "action";
      continue;
    }

    // D&D Beyond formats entries like "• Second Wind: 1/Short Rest — 1d10+5" or "Cunning Action (Bonus Action)"
    const bulletMatch = line.match(/^[•*-]?\s*([A-Z][A-Za-z0-9'’\-\s]{2,40}?)(?:\s*[:•(—-]\s*(.*))?$/);
    if (!bulletMatch) continue;
    const rawName = bulletMatch[1].trim();
    const rest = (bulletMatch[2] || "").trim();

    // Skip generic boilerplate lines from D&D Beyond's Standard Actions list
    if (
      /^(Standard Actions|Attack, Cast a Spell|Dash, Disengage|Opportunity Attack|Two-Weapon Fighting)$/i.test(
        rawName
      )
    ) {
      continue;
    }

    let bucket = currentBucket;
    if (/bonus\s+action/i.test(rest) || /bonus\s+action/i.test(rawName)) {
      bucket = "bonus";
    } else if (/reaction/i.test(rest)) {
      bucket = "reaction";
    }

    const key = `${bucket}:${rawName.toLowerCase()}`;
    if (seen.has(key) || seen.has(rawName.toLowerCase())) continue;
    seen.add(key);

    const dice = extractFirstDice(rest);
    const hitMatch = rest.match(/([+-]\d+)\s*to\s*hit/i);
    const item: ParsedAction = {
      name: rawName,
      category: bucket,
      hitBonus: hitMatch ? parseInt(hitMatch[1], 10) || 0 : 0,
      damageDice: dice || "",
      range: /self/i.test(rest) ? "Self" : /touch/i.test(rest) ? "Touch" : "—",
      notes: rest.slice(0, 120),
    };

    if (bucket === "bonus") outBonus.push(item);
    else if (bucket === "reaction") outReactions.push(item);
    else outActions.push(item);
  }
}

function classifySpellKind(
  name: string,
  saveOrAttack: string,
  notes: string,
  damageDice: string
): SpellKind {
  const hay = `${name} ${saveOrAttack} ${notes}`.toLowerCase();
  if (
    /\b(cure wounds|healing word|heal|mass healing|prayer of healing|aid|revivify|spare the dying|regen|vigor)\b/.test(
      hay
    ) ||
    /\b(regains?|restore[sd]?)\b.*\b(hit points?|hp)\b/.test(hay)
  ) {
    return "healing";
  }
  if (
    /\b(mage armor|shield|absorb elements|bless|bane|guidance|resistance|detect magic|identify|misty step|dimension door|invisibility|fly|haste|slow|counterspell|dispel magic|pass without trace|darkvision|feather fall|find familiar|alarm|comprehend languages|speak with|light|prestidigitation|thaumaturgy|druidcraft|mage hand|message|minor illusion|mending|false life|longstrider|jump|sanctuary|silence|darkness|mirror image|blur|spider climb|water breathing|tongues|sending|tiny hut)\b/.test(
      name.toLowerCase()
    ) &&
    !damageDice
  ) {
    return "utility";
  }
  if (/([+-]\d+|attack|ranged spell|melee spell|to hit)/i.test(saveOrAttack)) {
    return "attack";
  }
  if (/\b(str|dex|con|int|wis|cha|strength|dexterity|constitution|intelligence|wisdom|charisma)\b.*\b(save|saving|\d+)\b|\bDC\s*\d+/i.test(hay)) {
    return "save";
  }
  return damageDice ? "save" : "utility";
}

function parseFeatsFromText(rawText: string, outFeats: ParsedFeat[]) {
  if (!rawText.trim()) return;
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let currentSource = "Feature";
  const seen = new Set<string>(outFeats.map((f) => f.name.toLowerCase()));

  for (const line of lines) {
    const headerMatch = line.match(/^===\s*([^=]+?)\s*===$/);
    if (headerMatch) {
      const h = headerMatch[1].trim();
      if (/feat/i.test(h)) currentSource = "Feat";
      else if (/racial|species|trait/i.test(h)) currentSource = "Species";
      else if (/class/i.test(h)) currentSource = "Class";
      else currentSource = h.slice(0, 18);
      continue;
    }

    const bulletMatch = line.match(
      /^[•*-]\s*([A-Z][A-Za-z0-9'’\-\s()]{2,46}?)(?:\s*[:•—-]\s*(.*))?$/
    );
    if (!bulletMatch) continue;
    const rawName = bulletMatch[1].trim();
    const summary = (bulletMatch[2] || "").trim();
    if (
      /^(Standard Actions|Attack, Cast a Spell|Dash, Disengage|Opportunity Attack|Two-Weapon Fighting|Spellcasting)$/i.test(
        rawName
      )
    ) {
      continue;
    }
    const key = rawName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    outFeats.push({
      name: rawName,
      source: currentSource,
      summary: summary.slice(0, 140),
    });
  }
}

export async function parseDnDBeyondPdf(file: File): Promise<ParsedCharacter> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  // Read annotations and text from EVERY page (Page 1 = stats/weapons, Pages 2-4 = actions & spells!)
  const allAnnotations: PdfAnnotation[] = [];
  let page1Text = "";
  const allPagesText: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const [anns, textContent] = await Promise.all([
      page.getAnnotations() as Promise<PdfAnnotation[]>,
      page.getTextContent(),
    ]);
    allAnnotations.push(...anns);
    const pageStr = (textContent.items as { str?: string }[])
      .map((item) => item.str ?? "")
      .join(" ");
    if (pageNum === 1) page1Text = pageStr;
    allPagesText.push(pageStr);
  }

  const result: ParsedCharacter = {
    name: "Adventurer",
    classLevel: "",
    race: "",
    ac: 10,
    hpMax: 10,
    hpCurrent: 10,
    tempHp: 0,
    initiative: 0,
    speed: "30 ft.",
    proficiencyBonus: 2,
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    skills: [],
    saves: [],
    actions: [],
    bonusActions: [],
    reactions: [],
    spells: [],
    feats: [],
    senses: {
      passive_perception: 10,
      passive_investigation: 10,
      passive_insight: 10,
      darkvision: "",
    },
  };

  const getAnn = (name: string | RegExp): string => {
    const ann = allAnnotations.find((a) => {
      if (!a.fieldName) return false;
      const field = a.fieldName.trim();
      if (typeof name === "string") {
        const target = name.trim();
        return field === target || field.toLowerCase() === target.toLowerCase();
      }
      return name.test(field);
    });
    return cleanVal(ann);
  };

  result.name = getAnn("CharacterName") || result.name;
  result.classLevel = getAnn("CLASS  LEVEL") || getAnn(/class.*level/i) || "";
  result.race = getAnn("RACE") || "";

  const hpRaw = getAnn("MaxHP") || getAnn(/hp.*max/i);
  const parsedHpMax = parseInt(hpRaw, 10);
  if (Number.isFinite(parsedHpMax) && parsedHpMax > 0) {
    result.hpMax = parsedHpMax;
  } else {
    const hpMatch = page1Text.match(/(\d+)\s*\/\s*(\d+)/);
    result.hpMax = hpMatch ? parseInt(hpMatch[2], 10) || 10 : 10;
  }
  result.hpCurrent = result.hpMax;

  const acRaw = getAnn("AC");
  const parsedAc = parseInt(acRaw, 10);
  if (Number.isFinite(parsedAc) && parsedAc > 0) {
    result.ac = parsedAc;
  } else {
    const acMatch = page1Text.match(/AC\s*(\d+)/i);
    result.ac = acMatch ? parseInt(acMatch[1], 10) || 10 : 10;
  }

  result.initiative = parseInt(getAnn("Init").replace(/[^-0-9]/g, ""), 10) || 0;
  result.speed = getAnn("Speed") || "30 ft.";
  result.proficiencyBonus = parseInt(getAnn("ProfBonus").replace(/[^-0-9]/g, ""), 10) || 2;

  const spellDcRaw = getAnn("spellSaveDC0") || getAnn(/spell.*save.*dc/i);
  const spellAtkRaw = getAnn("spellAtkBonus0") || getAnn(/spell.*atk.*bonus/i);
  if (spellDcRaw) result.spellSaveDc = parseInt(spellDcRaw.replace(/[^0-9]/g, ""), 10) || undefined;
  if (spellAtkRaw)
    result.spellAttackBonus = parseInt(spellAtkRaw.replace(/[^-0-9]/g, ""), 10) || undefined;

  // --- Ability Scores ---
  const scoreKeys: [string, string][] = [
    ["str", "STR"],
    ["dex", "DEX"],
    ["con", "CON"],
    ["int", "INT"],
    ["wis", "WIS"],
    ["cha", "CHA"],
  ];
  for (const [key, field] of scoreKeys) {
    const v = parseInt(getAnn(field), 10);
    if (!Number.isNaN(v)) result.abilityScores[key] = v;
  }

  // --- Weapons / Attacks (Page 1) ---
  for (let i = 1; i <= 10; i++) {
    const wpnName = getAnn(`Wpn Name ${i}`) || (i === 1 ? getAnn("Wpn Name") : "");
    if (!wpnName) continue;

    const hitVal =
      getAnn(`Wpn${i} AtkBonus`) ||
      getAnn(`Wpn ${i} AtkBonus`) ||
      getAnn(new RegExp(`Wpn.*${i}.*AtkBonus`, "i"));
    const hitBonus = parseInt(hitVal.replace(/[^-0-9]/g, ""), 10) || 0;

    const damageVal =
      getAnn(`Wpn${i} Damage`) ||
      getAnn(`Wpn ${i} Damage`) ||
      getAnn(new RegExp(`Wpn.*${i}.*Damage`, "i"));
    const notes = getAnn(`Wpn Notes ${i}`) || getAnn(new RegExp(`Wpn.*Notes.*${i}`, "i")) || "";

    const lower = `${notes} ${wpnName}`.toLowerCase();
    const range =
      lower.includes("range") ||
      lower.includes("bow") ||
      lower.includes("crossbow") ||
      lower.includes("rifle") ||
      lower.includes("pistol")
        ? "Ranged"
        : "5 ft.";

    const isBonus = /off-?hand|bonus\s+action/i.test(lower);
    const entry: ParsedAction = {
      name: wpnName,
      category: isBonus ? "bonus" : "action",
      hitBonus,
      damageDice: damageVal || "1d6",
      range,
      notes,
    };

    if (isBonus) {
      result.bonusActions?.push(entry);
    } else {
      result.actions.push(entry);
    }
  }

  // --- Actions / Bonus Actions / Reactions blocks (D&D Beyond Actions1, Actions2, FeaturesTraits) ---
  const actionBlockFields = allAnnotations.filter(
    (a) => a.fieldName && /^(Actions\d*|FeaturesTraits\d*)$/i.test(a.fieldName.trim())
  );
  for (const ann of actionBlockFields) {
    const raw = cleanVal(ann);
    parseStructuredActionText(
      raw,
      result.actions,
      result.bonusActions!,
      result.reactions!
    );
    if (ann.fieldName && /^FeaturesTraits/i.test(ann.fieldName.trim())) {
      parseFeatsFromText(raw, result.feats!);
    }
  }

  // --- Spells across ALL pages (D&D Beyond PDF form fields: spellName0..N, spellHeader0..N) ---
  const spellMap = new Map<string, string>();
  for (const ann of allAnnotations) {
    if (!ann.fieldName) continue;
    const val = cleanVal(ann);
    if (val) spellMap.set(ann.fieldName.trim(), val);
  }

  // Track current spell level using spellHeader / spellName sequential indices
  let currentLevel = 0;
  const seenSpells = new Set<string>();
  const spellIndices = new Set<number>();

  for (const key of spellMap.keys()) {
    const m = key.match(/^spell(?:Name|Header)(\d+)$/i);
    if (m) spellIndices.add(parseInt(m[1], 10));
  }

  const sortedIndices = Array.from(spellIndices).sort((a, b) => a - b);
  for (const idx of sortedIndices) {
    const header = spellMap.get(`spellHeader${idx}`) || "";
    if (header) {
      if (/cantrip/i.test(header)) currentLevel = 0;
      else {
        const lvlMatch = header.match(/(\d+)/);
        if (lvlMatch) currentLevel = Math.min(9, Math.max(0, parseInt(lvlMatch[1], 10)));
      }
    }

    const sName = spellMap.get(`spellName${idx}`) || "";
    if (!sName) continue;
    const cleanName = sName.replace(/\s*\([A-Z, ]+\)\s*$/, "").trim();
    if (!cleanName || seenSpells.has(cleanName.toLowerCase())) continue;
    seenSpells.add(cleanName.toLowerCase());

    const castTime =
      spellMap.get(`spellCastingTime${idx}`) ||
      spellMap.get(`spellTime${idx}`) ||
      "1 Action";
    const sRange = spellMap.get(`spellRange${idx}`) || "—";
    const saveHit =
      spellMap.get(`spellSaveHit${idx}`) ||
      spellMap.get(`spellHitDC${idx}`) ||
      "";
    const sNotes =
      spellMap.get(`spellNotes${idx}`) ||
      spellMap.get(`spellEffect${idx}`) ||
      "";

    const detectedDice = extractFirstDice(`${sNotes} ${saveHit}`);
    const kind = classifySpellKind(cleanName, saveHit, sNotes, detectedDice);

    const parsedSpell: ParsedSpell = {
      name: cleanName,
      level: currentLevel,
      kind,
      castingTime: castTime,
      range: sRange,
      saveOrAttack: saveHit,
      damageDice: kind === "utility" ? "" : detectedDice,
      notes: sNotes.slice(0, 110),
    };
    result.spells!.push(parsedSpell);

    // If a spell's casting time is a Bonus Action, also surface it under Bonus Actions!
    if (/1\s*BA|bonus/i.test(castTime)) {
      result.bonusActions!.push({
        name: cleanName,
        category: "bonus",
        hitBonus: result.spellAttackBonus ?? 0,
        damageDice: detectedDice,
        range: sRange,
        notes: `Spell (Lv ${currentLevel === 0 ? "Cantrip" : currentLevel}) · ${sNotes}`.slice(
          0,
          110
        ),
        spellLevel: currentLevel > 0 ? currentLevel : undefined,
      });
    }
  }

  // Fallback for older classic 5e PDF field naming (`Spells 1014`, `Spells 1016`...)
  if (result.spells!.length === 0) {
    for (const [key, val] of spellMap.entries()) {
      if (!/^Spells\s+\d+$/i.test(key)) continue;
      const cleanName = val.trim();
      if (!cleanName || seenSpells.has(cleanName.toLowerCase())) continue;
      seenSpells.add(cleanName.toLowerCase());
      result.spells!.push({
        name: cleanName,
        level: 1,
        kind: classifySpellKind(cleanName, "", "", extractFirstDice(cleanName)),
        castingTime: "1 Action",
        range: "—",
        saveOrAttack: "",
        damageDice: extractFirstDice(cleanName),
        notes: "",
      });
    }
  }

  // --- Extract Spell Slots (1st–9th level) across ALL pages ---
  const parsedSlots: SpellSlotsMap = {
    1: { max: 0, used: 0 },
    2: { max: 0, used: 0 },
    3: { max: 0, used: 0 },
    4: { max: 0, used: 0 },
    5: { max: 0, used: 0 },
    6: { max: 0, used: 0 },
    7: { max: 0, used: 0 },
    8: { max: 0, used: 0 },
    9: { max: 0, used: 0 },
  };
  let foundAnySlots = false;

  // Pattern A: D&D Beyond PDF fields `spellSlotHeader1`..`spellSlotHeader9` (e.g. "4 Slots OOOO")
  // or classic 5e fillable PDF fields `SlotsTotal 19` (Lv 1) .. `SlotsTotal 27` (Lv 9)
  for (let lvl = 1; lvl <= 9; lvl++) {
    const rawHeader =
      spellMap.get(`spellSlotHeader${lvl}`) ||
      spellMap.get(`spellSlotHeader ${lvl}`) ||
      spellMap.get(`spellSlots${lvl}`) ||
      spellMap.get(`SlotsTotal ${18 + lvl}`) ||
      spellMap.get(`SlotsTotal${18 + lvl}`) ||
      "";
    if (rawHeader) {
      const slotNumMatch = rawHeader.match(/(\d+)\s*slot/i) || rawHeader.match(/^(\d+)$/);
      const circleCount = (rawHeader.match(/[O○●☐]/g) || []).length;
      const maxSlots = slotNumMatch
        ? parseInt(slotNumMatch[1], 10)
        : circleCount > 0
        ? circleCount
        : 0;
      if (maxSlots > 0 && maxSlots <= 9) {
        parsedSlots[lvl] = { max: maxSlots, used: 0 };
        foundAnySlots = true;
      }
    }
  }

  // Pattern B: D&D Beyond spellHeader0..N pairs containing "1st Level ... 4 Slots"
  if (!foundAnySlots) {
    for (const [key, val] of spellMap.entries()) {
      if (!/^spell(?:Header|SlotHeader)\d+$/i.test(key)) continue;
      const lvlM = val.match(/([1-9])(?:st|nd|rd|th)?\s*level/i);
      const slotM = val.match(/(\d+)\s*slot/i);
      if (lvlM && slotM) {
        const lvl = parseInt(lvlM[1], 10);
        const max = Math.min(9, parseInt(slotM[1], 10));
        if (lvl >= 1 && lvl <= 9 && max > 0) {
          parsedSlots[lvl] = { max, used: 0 };
          foundAnySlots = true;
        }
      }
    }
  }

  // Pattern C: Page text fallback ("1ST LEVEL ... 4 Slots" / "LEVEL 2 ... 3 Slots")
  if (!foundAnySlots) {
    const joinedText = allPagesText.join(" ");
    for (let lvl = 1; lvl <= 9; lvl++) {
      const ord = lvl === 1 ? "1st" : lvl === 2 ? "2nd" : lvl === 3 ? "3rd" : `${lvl}th`;
      const rx = new RegExp(
        `(?:${ord}\\s+level|level\\s+${lvl})[^\\n]{0,40}?(\\d+)\\s+slots?`,
        "i"
      );
      const m = joinedText.match(rx);
      if (m) {
        const max = Math.min(9, parseInt(m[1], 10));
        if (max > 0) {
          parsedSlots[lvl] = { max, used: 0 };
          foundAnySlots = true;
        }
      }
    }
  }

  if (foundAnySlots) {
    result.spellSlots = parsedSlots;
  }

  // --- Skills ---
  const skillList = [
    "Acrobatics",
    "Animal",
    "Arcana",
    "Athletics",
    "Deception",
    "History",
    "Insight",
    "Intimidation",
    "Investigation",
    "Medicine",
    "Nature",
    "Perception",
    "Performance",
    "Persuasion",
    "Religion",
    "SleightofHand",
    "Stealth",
    "Survival",
  ];
  for (const skill of skillList) {
    const val = getAnn(skill) || getAnn(new RegExp(`^${skill}`, "i"));
    if (!val) continue;
    result.skills.push({
      name:
        skill === "Animal"
          ? "Animal Handling"
          : skill === "SleightofHand"
          ? "Sleight of Hand"
          : skill,
      modifier: parseInt(val.replace(/[^-0-9]/g, ""), 10) || 0,
      isProficient:
        Boolean(getAnn(`${skill}Prof`)) || getAnn(`${skill.replace(/\s/g, "")}Prof`) !== "",
    });
  }

  // --- Saving Throws ---
  const saveList = [
    { key: "str", name: "Strength" },
    { key: "dex", name: "Dexterity" },
    { key: "con", name: "Constitution" },
    { key: "int", name: "Intelligence" },
    { key: "wis", name: "Wisdom" },
    { key: "cha", name: "Charisma" },
  ];
  for (const save of saveList) {
    const val =
      getAnn(`ST ${save.name}`) ||
      getAnn(`${save.name} ST`) ||
      getAnn(`${save.key.toUpperCase()} ST`) ||
      getAnn(new RegExp(`ST.*${save.name}`, "i")) ||
      getAnn(new RegExp(`${save.name}.*ST`, "i"));
    const prof =
      getAnn(`ST ${save.name} Prof`) ||
      getAnn(`${save.name} ST Prof`) ||
      getAnn(`Check Box ${save.name} ST`) ||
      getAnn(`${save.key.charAt(0).toUpperCase()}${save.key.slice(1)}Prof`) ||
      getAnn(`${save.name.substring(0, 3)}Prof`) ||
      getAnn(new RegExp(`ST.*${save.name}.*Prof`, "i"));

    const fallbackMod = Math.floor(((result.abilityScores[save.key] ?? 10) - 10) / 2);
    result.saves.push({
      name: save.name,
      modifier: val ? parseInt(val.replace(/[^-0-9]/g, ""), 10) || 0 : fallbackMod,
      isProficient:
        Boolean(prof) && !["Off", "No", "", "0", "false"].includes(prof.toString().trim()),
    });
  }

  result.senses = {
    passive_perception: parseInt(getAnn("Passive1"), 10) || 10,
    passive_investigation: parseInt(getAnn("Passive2"), 10) || 10,
    passive_insight: parseInt(getAnn("Passive3"), 10) || 10,
    darkvision: getAnn("AdditionalSenses") || "",
  };

  return result;
}
