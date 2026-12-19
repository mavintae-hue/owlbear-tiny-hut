"use client";

import * as pdfjsLib from "pdfjs-dist";
import { ParsedCharacter } from "./types";

if (typeof window !== "undefined") {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
}

interface PdfAnnotation {
  fieldName?: string;
  fieldValue?: unknown;
  buttonValue?: unknown;
  exportValue?: unknown;
}

export async function parseDnDBeyondPdf(file: File): Promise<ParsedCharacter> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const page = await pdf.getPage(1);
  const annotations = (await page.getAnnotations()) as PdfAnnotation[];
  const textContent = await page.getTextContent();
  const textItems = (textContent.items as { str?: string }[])
    .map((item) => item.str ?? "")
    .join(" ");

  const result: ParsedCharacter = {
    name: "Adventurer",
    classLevel: "",
    race: "",
    ac: 10,
    hpMax: 10,
    hpCurrent: 10,
    initiative: 0,
    speed: "30 ft.",
    proficiencyBonus: 2,
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    skills: [],
    saves: [],
    actions: [],
    senses: {
      passive_perception: 10,
      passive_investigation: 10,
      passive_insight: 10,
      darkvision: "",
    },
  };

  const getAnn = (name: string | RegExp): string => {
    const ann = annotations.find((a) => {
      if (!a.fieldName) return false;
      const field = a.fieldName.trim();
      if (typeof name === "string") {
        const target = name.trim();
        return field === target || field.toLowerCase() === target.toLowerCase();
      }
      return name.test(field);
    });
    if (!ann) return "";
    return String(ann.fieldValue || ann.buttonValue || ann.exportValue || "");
  };

  result.name = getAnn("CharacterName") || result.name;
  result.classLevel = getAnn("CLASS  LEVEL") || getAnn(/class.*level/i) || "";
  result.race = getAnn("RACE") || "";

  const hpRaw = getAnn("MaxHP") || getAnn(/hp.*max/i);
  result.hpMax = parseInt(hpRaw, 10) || 10;
  if (result.hpMax === 10) {
    const hpMatch = textItems.match(/(\d+)\s*\/\s*(\d+)/);
    if (hpMatch) result.hpMax = parseInt(hpMatch[2], 10) || 10;
  }
  result.hpCurrent = result.hpMax;

  const acRaw = getAnn("AC");
  result.ac = parseInt(acRaw, 10) || 10;
  if (result.ac === 10) {
    const acMatch = textItems.match(/AC\s*(\d+)/i);
    if (acMatch) result.ac = parseInt(acMatch[1], 10) || 10;
  }

  result.initiative = parseInt(getAnn("Init").replace(/[^-0-9]/g, ""), 10) || 0;
  result.speed = getAnn("Speed") || "30 ft.";
  result.proficiencyBonus = parseInt(getAnn("ProfBonus").replace(/[^-0-9]/g, ""), 10) || 2;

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

    result.actions.push({
      name: wpnName,
      hitBonus,
      damageDice: damageVal || "1d6",
      range,
      notes,
    });
  }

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
