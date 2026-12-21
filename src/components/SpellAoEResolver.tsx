"use client";

import React, { useEffect, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
  Crosshair,
  Dices,
  Flame,
  RotateCw,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  AoeSaveReply,
  AoeSessionState,
  AoeTargetState,
  AoETemplateResult,
  broadcastAoeSaveReply,
  broadcastAoeSession,
  clearLocalAoETemplate,
  computeFinalDamage,
  DamageModifier,
  detectTokensInAoE,
  readLocalAoETemplateCenter,
  spawnFloatingDamageLabel,
  spawnLocalAoETemplate,
  subscribeLocalTemplateMove,
  worldPointToScreenRatio,
} from "@/lib/aoeSync";
import {
  AOE_BROADCAST_CHANNEL,
  AOE_SAVE_REPLY_CHANNEL,
} from "@/lib/constants";
import { JB2A_SPELLS, SpellVfxEntry } from "@/lib/jb2aIndex";
import { playLandSound, playRollSound, playSpellSound } from "@/lib/sfx";
import { applyDamageWithTempHp } from "@/lib/tokenSync";
import { TokenVitals } from "@/lib/types";

interface SpellAoEResolverProps {
  defaultSaveDc: number;
  partyVitals: TokenVitals[];
  transport: "owlbear" | "local";
  initialSpellId?: string | null;
  playerId?: string;
  playerName?: string;
  isGm?: boolean;
  onApplyTokenVitals: (next: TokenVitals) => void;
  onTriggerVfxRoll?: (
    spell: SpellVfxEntry,
    totalDamage: number,
    angleDeg: number,
    originRatio?: { x: number; y: number },
    targetRatio?: { x: number; y: number }
  ) => void;
  onRollDamageFormula?: (spell: SpellVfxEntry, formula: string) => Promise<number> | number;
}

const AOE_SPELLS = JB2A_SPELLS.filter((s) => s.aoeShape !== "single" || s.saveAbility);

const DEFAULT_FORMULAS: Record<string, string> = {
  fireball: "8d6",
  "burning-hands": "3d6",
  thunderwave: "2d8",
  "lightning-bolt": "8d6",
  "cone-of-cold": "8d8",
  shatter: "3d8",
  "arms-of-hadar": "2d6",
  "spirit-guardians": "3d8",
  "call-lightning": "3d10",
  "moonbeam": "2d10",
};

const KNOWN_DAMAGE_TYPES = [
  "fire",
  "cold",
  "frost",
  "lightning",
  "thunder",
  "acid",
  "poison",
  "necrotic",
  "radiant",
  "psychic",
  "force",
];

function inferSpellDamageType(spell: SpellVfxEntry): string | undefined {
  const haystack = `${spell.name} ${spell.keywords.join(" ")}`.toLowerCase();
  const match = KNOWN_DAMAGE_TYPES.find((t) => haystack.includes(t));
  if (match === "frost") return "cold";
  return match;
}

function inferDamageModifier(
  vitals: TokenVitals,
  damageType?: string
): DamageModifier {
  if (!damageType) return "none";
  const norm = damageType.toLowerCase();
  const has = (list?: string[]) =>
    Boolean(list?.some((entry) => entry.toLowerCase().includes(norm)));
  if (has(vitals.immunities)) return "immune";
  if (has(vitals.vulnerabilities)) return "vulnerable";
  if (has(vitals.resistances)) return "resist";
  return "none";
}

function rollFormulaFallback(formula: string): number {
  const m = formula.trim().match(/^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?$/i);
  if (!m) return Math.max(0, parseInt(formula, 10) || 0);
  const count = Math.min(40, Math.max(1, parseInt(m[1], 10)));
  const sides = Math.min(100, Math.max(2, parseInt(m[2], 10)));
  const sign = m[3] === "-" ? -1 : 1;
  const mod = m[4] ? parseInt(m[4], 10) * sign : 0;
  let total = mod;
  for (let i = 0; i < count; i++) {
    total += Math.floor(Math.random() * sides) + 1;
  }
  return Math.max(0, total);
}

const COMPASS_LABELS: Record<number, string> = {
  0: "E",
  45: "SE",
  90: "S",
  135: "SW",
  180: "W",
  225: "NW",
  270: "N",
  315: "NE",
};

function rollD20Value(): number {
  return Math.floor(Math.random() * 20) + 1;
}

function nowMs(): number {
  return Date.now();
}

export default function SpellAoEResolver({
  defaultSaveDc,
  partyVitals,
  transport,
  initialSpellId,
  playerId = "local",
  playerName = "Caster",
  isGm = true,
  onApplyTokenVitals,
  onTriggerVfxRoll,
  onRollDamageFormula,
}: SpellAoEResolverProps) {
  const [selectedId, setSelectedId] = useState<string>(initialSpellId || "fireball");
  const [saveDcOverride, setSaveDcOverride] = useState<number | null>(null);
  const [formula, setFormula] = useState<string>(
    DEFAULT_FORMULAS[initialSpellId || "fireball"] ?? "6d6"
  );
  const [angleDeg, setAngleDeg] = useState<number>(0);
  const [halfOnSave, setHalfOnSave] = useState<boolean>(true);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [templateMeta, setTemplateMeta] = useState<AoETemplateResult | null>(null);
  const [session, setSession] = useState<AoeSessionState | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [isRollingDmg, setIsRollingDmg] = useState<boolean>(false);
  const sessionRef = useRef<AoeSessionState | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const saveDc = saveDcOverride ?? (defaultSaveDc || 15);
  const spell = AOE_SPELLS.find((s) => s.id === selectedId) ?? AOE_SPELLS[0];
  const needsDirection = spell.aoeShape === "cone" || spell.aoeShape === "line";

  // Listen for race-free per-target save replies & remote session updates
  useEffect(() => {
    if (transport !== "owlbear" || !OBR.isAvailable || !OBR.isReady) return;
    const unsubSession = OBR.broadcast.onMessage(AOE_BROADCAST_CHANNEL, (ev) => {
      const incoming = ev.data as AoeSessionState | undefined;
      if (!incoming?.id) return;
      if (incoming.casterId === playerId && sessionRef.current?.id === incoming.id) return;
      setSession(incoming);
    });
    const unsubReply = OBR.broadcast.onMessage(AOE_SAVE_REPLY_CHANNEL, (ev) => {
      const reply = ev.data as AoeSaveReply | undefined;
      const cur = sessionRef.current;
      if (!reply || !cur || cur.id !== reply.sessionId) return;
      const nextTargets: AoeTargetState[] = cur.targets.map((t) =>
        t.tokenId === reply.tokenId
          ? {
              ...t,
              d20: reply.d20,
              saveBonus: reply.bonus,
              saveRoll: reply.total,
              status: reply.total >= cur.saveDc ? "saved" : "failed",
            }
          : t
      );
      const updated: AoeSessionState = {
        ...cur,
        targets: nextTargets,
        updatedAt: Date.now(),
      };
      setSession(updated);
      if (cur.casterId === playerId || isGm) {
        void broadcastAoeSession(updated);
      }
    });
    return () => {
      unsubSession();
      unsubReply();
    };
  }, [isGm, playerId, transport]);

  // Live drag-select: automatically update targets as the caster drags the AoE template on the map!
  useEffect(() => {
    if (transport !== "owlbear" || !templateId || !templateMeta) return;
    let active = true;
    const unsub = subscribeLocalTemplateMove(templateId, (newCenter) => {
      void detectTokensInAoE(
        newCenter,
        templateMeta.radiusPx,
        templateMeta.shape,
        templateMeta.widthPx,
        angleDeg
      ).then((found) => {
        if (!active) return;
        setTemplateMeta((prev) => (prev ? { ...prev, center: newCenter } : prev));
        setSession((cur) => {
          if (!cur || cur.phase !== "place") return cur;
          return {
            ...cur,
            targets: found.map((v) => ({
              tokenId: v.tokenId,
              name: v.name,
              ownerPlayerId: v.linkedPlayerId,
              isEnemy: v.isEnemy,
              saveBonus: spell.saveAbility === "DEX" ? v.initBonus ?? 0 : 0,
              status: "pending",
              modifier: inferDamageModifier(v, inferSpellDamageType(spell)),
            })),
            updatedAt: Date.now(),
          };
        });
        setStatusMsg(`Dragging template — ${found.length} target(s) inside.`);
      });
    });
    return () => {
      active = false;
      unsub();
    };
  }, [angleDeg, spell, templateId, templateMeta, transport]);

  const buildPendingTargets = (list: TokenVitals[]): AoeTargetState[] =>
    list.map((v) => ({
      tokenId: v.tokenId,
      name: v.name,
      ownerPlayerId: v.linkedPlayerId,
      isEnemy: v.isEnemy,
      saveBonus: spell.saveAbility === "DEX" ? v.initBonus ?? 0 : 0,
      status: "pending",
      modifier: inferDamageModifier(v, inferSpellDamageType(spell)),
    }));

  const handlePlaceTemplate = async (nextAngle = angleDeg, reuseCenter = false) => {
    const prevCenter = reuseCenter ? templateMeta?.center : undefined;
    await clearLocalAoETemplate(templateId);
    let detected: TokenVitals[] = partyVitals;
    if (transport === "owlbear") {
      const placed = await spawnLocalAoETemplate(spell, nextAngle, prevCenter);
      if (placed) {
        setTemplateId(placed.itemId);
        setTemplateMeta(placed);
        const found = await detectTokensInAoE(
          placed.center,
          placed.radiusPx,
          placed.shape,
          placed.widthPx,
          nextAngle
        );
        detected = found.length > 0 ? found : partyVitals;
        setStatusMsg(
          found.length > 0
            ? `Detected ${found.length} token(s) in ${spell.aoeFeet}ft ${spell.aoeShape}${
                needsDirection ? ` (${COMPASS_LABELS[nextAngle] ?? `${nextAngle}°`})` : ""
              }. Move template if needed, then click Scan.`
            : `Template placed locally (select a token first to aim at it, or move & click Scan).`
        );
      }
    } else {
      setStatusMsg(`Loaded ${detected.length} target(s) for ${spell.name} (DC ${saveDc}).`);
    }

    const nextSession: AoeSessionState = {
      id: `aoe_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      spellId: spell.id,
      spellName: spell.name,
      shape: spell.aoeShape,
      feet: spell.aoeFeet,
      saveAbility: spell.saveAbility ?? "DEX",
      saveDc,
      damageFormula: formula,
      halfOnSave,
      casterId: playerId,
      casterName: playerName,
      phase: "place",
      targets: buildPendingTargets(detected),
      updatedAt: Date.now(),
    };
    setSession(nextSession);
  };

  const handleScanMovedTemplate = async () => {
    if (!templateMeta) {
      await handlePlaceTemplate(angleDeg, false);
      return;
    }
    const currentCenter = await readLocalAoETemplateCenter(
      templateId,
      templateMeta.center
    );
    const found = await detectTokensInAoE(
      currentCenter,
      templateMeta.radiusPx,
      templateMeta.shape,
      templateMeta.widthPx,
      angleDeg
    );
    setTemplateMeta({ ...templateMeta, center: currentCenter });
    setSession((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        targets: buildPendingTargets(found),
        updatedAt: Date.now(),
      };
    });
    setStatusMsg(
      found.length > 0
        ? `Rescanned template: ${found.length} token(s) inside.`
        : `Rescanned template: 0 tokens inside.`
    );
  };

  const handleRotate = async () => {
    const nextAngle = (angleDeg + 45) % 360;
    setAngleDeg(nextAngle);
    await handlePlaceTemplate(nextAngle, true);
  };

  const handleRequestSaves = async () => {
    if (!session) return;
    const next: AoeSessionState = {
      ...session,
      phase: "saves",
      saveDc,
      damageFormula: formula,
      halfOnSave,
      updatedAt: Date.now(),
    };
    setSession(next);
    await broadcastAoeSession(next);
    setStatusMsg(`Save prompts sent (${next.saveAbility} DC ${next.saveDc}). Waiting for owners or Roll NPCs.`);
  };

  const handleRollTargetSave = async (target: AoeTargetState) => {
    if (!session) return;
    playRollSound();
    const d20 = rollD20Value();
    const total = d20 + target.saveBonus;
    const reply: AoeSaveReply = {
      sessionId: session.id,
      tokenId: target.tokenId,
      d20,
      bonus: target.saveBonus,
      total,
    };
    const nextTargets: AoeTargetState[] = session.targets.map((t) =>
      t.tokenId === target.tokenId
        ? { ...t, d20, saveRoll: total, status: total >= session.saveDc ? "saved" : "failed" }
        : t
    );
    const updated: AoeSessionState = { ...session, targets: nextTargets, updatedAt: nowMs() };
    setSession(updated);
    if (transport === "owlbear") {
      await broadcastAoeSaveReply(reply);
    }
    playLandSound();
  };

  const handleRollPendingNpcs = async () => {
    if (!session) return;
    playRollSound();
    const nextTargets: AoeTargetState[] = session.targets.map((t) => {
      if (t.status !== "pending") return t;
      const d20 = Math.floor(Math.random() * 20) + 1;
      const total = d20 + t.saveBonus;
      return {
        ...t,
        d20,
        saveRoll: total,
        status: total >= session.saveDc ? "saved" : "failed",
      };
    });
    const updated: AoeSessionState = {
      ...session,
      phase: "damage",
      targets: nextTargets,
      updatedAt: Date.now(),
    };
    setSession(updated);
    await broadcastAoeSession(updated);
    playLandSound();
    setStatusMsg("All saves settled — Caster may now roll damage dice!");
  };

  const handleRollCasterDamage = async () => {
    if (!session) return;
    setIsRollingDmg(true);
    playRollSound();
    let rolled = 0;
    try {
      if (onRollDamageFormula) {
        rolled = await onRollDamageFormula(spell, formula);
      } else {
        rolled = rollFormulaFallback(formula);
      }
    } catch {
      rolled = rollFormulaFallback(formula);
    } finally {
      setIsRollingDmg(false);
    }
    playLandSound();
    const updated: AoeSessionState = {
      ...session,
      phase: "damage",
      damageFormula: formula,
      rolledDamage: rolled,
      updatedAt: Date.now(),
    };
    setSession(updated);
    await broadcastAoeSession(updated);
    setStatusMsg(`Caster rolled ${rolled} (${formula})! Review damage & click Apply & VFX.`);
  };

  const handleApplyAll = async () => {
    if (!session || typeof session.rolledDamage !== "number") return;
    playSpellSound();
    const byId = new Map(partyVitals.map((v) => [v.tokenId, v]));
    let appliedCount = 0;
    let skippedCount = 0;
    for (const row of session.targets) {
      const saved = row.status === "saved";
      const dmg = computeFinalDamage(session.rolledDamage, saved, halfOnSave, row.modifier);
      if (dmg <= 0) continue;
      const vitals = byId.get(row.tokenId);
      if (vitals) {
        const { next } = applyDamageWithTempHp(vitals, dmg);
        onApplyTokenVitals(next);
        appliedCount++;
      } else {
        skippedCount++;
      }
      if (transport === "owlbear") {
        await spawnFloatingDamageLabel(row.tokenId, dmg, false);
      }
    }
    let originRatio: { x: number; y: number } | undefined;
    let targetRatio: { x: number; y: number } | undefined;
    if (transport === "owlbear" && templateMeta) {
      const targetWorld = await readLocalAoETemplateCenter(templateId, templateMeta.center);
      targetRatio = await worldPointToScreenRatio(targetWorld);
      const casterVitals = partyVitals.find((v) => v.linkedPlayerId === playerId && !v.isEnemy);
      if (casterVitals) {
        try {
          const cItems = await OBR.scene.items.getItems([casterVitals.tokenId]);
          if (cItems.length > 0) {
            originRatio = await worldPointToScreenRatio(cItems[0].position);
          }
        } catch {
          // ignore
        }
      }
    }
    onTriggerVfxRoll?.(spell, session.rolledDamage, angleDeg, originRatio, targetRatio);
    await clearLocalAoETemplate(templateId);
    setTemplateId(null);
    setTemplateMeta(null);
    const resolved: AoeSessionState = { ...session, phase: "resolved", updatedAt: Date.now() };
    setSession(resolved);
    await broadcastAoeSession(resolved);
    setStatusMsg(
      skippedCount > 0
        ? `Applied HP damage to ${appliedCount} token(s); ${skippedCount} unlinked token(s) got floating label only.`
        : `Applied ${spell.name} (${session.rolledDamage} raw dmg) to ${appliedCount} token(s) & played VFX!`
    );
  };

  const pendingCount = session?.targets.filter((t) => t.status === "pending").length ?? 0;

  return (
    <div className="fvtt-card space-y-2 rounded-[2px] p-3 text-[#1E1B18]">
      <div className="flex items-center justify-between gap-2 border-b border-[#C9BFA9] pb-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#5C161D]">
          <Sparkles className="h-3.5 w-3.5" />
          <span>AoE Spell &amp; Save Flow</span>
        </div>
        {templateId && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleScanMovedTemplate()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#B89F6B] bg-[#2C2825] px-1.5 py-0.5 text-[10px] font-bold text-[#D9A441] hover:bg-[#3A342F]"
            >
              Scan
            </button>
            <button
              type="button"
              onClick={() => {
                void clearLocalAoETemplate(templateId);
                setTemplateId(null);
                setTemplateMeta(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#8B1E2B] bg-[#5C161D]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#5C161D] hover:bg-[#5C161D] hover:text-white"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Step 1: Spell, DC, Formula & Direction */}
      <div className="space-y-1.5 text-xs">
        <div className="flex gap-1.5">
          <select
            aria-label="Select AoE spell"
            value={selectedId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedId(id);
              setFormula(DEFAULT_FORMULAS[id] ?? "6d6");
            }}
            className="min-w-0 flex-1 rounded-[2px] border border-[#C9BFA9] bg-[#EFEADE] px-2 py-1 text-xs font-bold text-[#1E1B18] focus:border-[#5C161D] focus:outline-none"
          >
            {AOE_SPELLS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.aoeFeet}ft {s.aoeShape})
              </option>
            ))}
          </select>
          {needsDirection && (
            <button
              type="button"
              onClick={() => void handleRotate()}
              title="Rotate cone/line 45°"
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[2px] border border-[#B89F6B] bg-[#2C2825] px-2 py-1 text-[10.5px] font-bold text-[#D9A441] hover:bg-[#5C161D] hover:text-[#F9F7F2]"
            >
              <RotateCw className="h-3 w-3" />
              <span className="tabular-nums">{COMPASS_LABELS[angleDeg] ?? `${angleDeg}°`}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <label className="flex items-center justify-between gap-1 rounded-[2px] border border-[#C9BFA9] bg-[#EFEADE] px-2 py-1 text-[10.5px]">
            <span className="font-bold text-[#5F5649]">DC</span>
            <input
              type="number"
              value={saveDc}
              onChange={(e) => setSaveDcOverride(Number(e.target.value) || 10)}
              className="w-10 bg-transparent text-right font-bold tabular-nums text-[#5C161D] focus:outline-none"
            />
          </label>
          <label className="col-span-2 flex items-center justify-between gap-1 rounded-[2px] border border-[#C9BFA9] bg-[#EFEADE] px-2 py-1 text-[10.5px]">
            <span className="font-bold text-[#5F5649]">Damage</span>
            <input
              type="text"
              aria-label="Damage dice formula"
              value={formula}
              onChange={(e) => setFormula(e.target.value)}
              placeholder="8d6"
              className="w-20 bg-transparent text-right font-bold tabular-nums text-[#1E1B18] focus:outline-none"
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] font-semibold text-[#5F5649]">
            <input
              type="checkbox"
              checked={halfOnSave}
              onChange={(e) => setHalfOnSave(e.target.checked)}
              className="accent-[#5C161D]"
            />
            Half on {spell.saveAbility ?? "DEX"} save
          </label>
          <button
            type="button"
            onClick={() => void handlePlaceTemplate()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#B89F6B] bg-[#2C2825] px-2.5 py-1 text-[10.5px] font-bold text-[#F9F7F2] hover:bg-[#5C161D]"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#D9A441]" />
            1. Target AoE
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-[2px] border border-[#C9BFA9] bg-[#EFEADE] px-2 py-1 text-[10.5px] font-medium text-[#1E1B18]">
          {statusMsg}
        </div>
      )}

      {/* Steps 2–4 */}
      {session && session.targets.length > 0 && (
        <div className="space-y-1.5 border-t border-[#C9BFA9] pt-2">
          {session.targets.map((row, idx) => {
            const isOwner = row.ownerPlayerId === playerId || isGm || transport === "local";
            const finalDmg =
              typeof session.rolledDamage === "number"
                ? computeFinalDamage(
                    session.rolledDamage,
                    row.status === "saved",
                    halfOnSave,
                    row.modifier
                  )
                : null;
            return (
              <div
                key={row.tokenId}
                className="flex flex-wrap items-center justify-between gap-1.5 rounded-[2px] border border-[#C9BFA9] bg-[#EFEADE] px-2 py-1 text-[11px] tabular-nums"
              >
                <span className="min-w-0 flex-1 truncate font-bold text-[#1E1B18]">
                  {row.name}
                </span>
                <input
                  type="number"
                  min={-10}
                  max={20}
                  value={row.saveBonus}
                  onChange={(e) => {
                    const nextBonus = parseInt(e.target.value, 10) || 0;
                    setSession((cur) => {
                      if (!cur) return cur;
                      const targets = cur.targets.map((t, i) =>
                        i === idx ? { ...t, saveBonus: nextBonus } : t
                      );
                      return { ...cur, targets };
                    });
                  }}
                  aria-label={`${row.name} save bonus`}
                  title={`${session.saveAbility} save bonus`}
                  className="w-9 rounded-[2px] border border-[#C9BFA9] bg-[#F9F7F2] px-1 py-0.5 text-center text-[10.5px] font-bold text-[#5C161D]"
                />
                {row.status === "pending" ? (
                  <button
                    type="button"
                    disabled={!isOwner}
                    onClick={() => void handleRollTargetSave(row)}
                    className="cursor-pointer rounded-[2px] border border-[#5C161D] bg-[#5C161D] px-1.5 py-0.5 text-[10px] font-bold text-[#F9F7F2] hover:bg-[#8B1E2B] disabled:opacity-45"
                  >
                    Roll Save
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSession((cur) => {
                        if (!cur) return cur;
                        const targets = cur.targets.map((t, i) =>
                          i === idx
                            ? { ...t, status: t.status === "saved" ? "failed" as const : "saved" as const }
                            : t
                        );
                        return { ...cur, targets };
                      });
                    }}
                    className={[
                      "cursor-pointer rounded-[2px] border px-1.5 py-0.5 text-[10px] font-bold",
                      row.status === "saved"
                        ? "border-[#2D5E2E] bg-[#2D5E2E] text-[#F9F7F2]"
                        : "border-[#8B1E2B] bg-[#8B1E2B] text-[#F9F7F2]",
                    ].join(" ")}
                  >
                    {row.status === "saved" ? "SAVE" : "FAIL"}
                    {typeof row.saveRoll === "number" ? ` (${row.saveRoll})` : ""}
                  </button>
                )}
                <select
                  aria-label={`Damage modifier for ${row.name}`}
                  value={row.modifier}
                  onChange={(e) => {
                    const mod = e.target.value as DamageModifier;
                    setSession((cur) => {
                      if (!cur) return cur;
                      const targets = cur.targets.map((t, i) =>
                        i === idx ? { ...t, modifier: mod } : t
                      );
                      return { ...cur, targets };
                    });
                  }}
                  className="rounded-[2px] border border-[#C9BFA9] bg-[#F9F7F2] px-1 py-0.5 text-[10px] font-semibold text-[#1E1B18]"
                >
                  <option value="none">1×</option>
                  <option value="resist">½</option>
                  <option value="immune">0×</option>
                  <option value="vulnerable">2×</option>
                </select>
                {finalDmg !== null && (
                  <span className="w-8 text-right text-xs font-black text-[#5C161D]">
                    -{finalDmg}
                  </span>
                )}
              </div>
            );
          })}

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            {session.phase === "place" && (
              <button
                type="button"
                onClick={() => void handleRequestSaves()}
                className="col-span-2 inline-flex cursor-pointer items-center justify-center gap-1 rounded-[2px] border border-[#B89F6B] bg-[#2C2825] py-1.5 text-[11px] font-bold text-[#D9A441] hover:bg-[#3A342F]"
              >
                <Send className="h-3.5 w-3.5" />
                2. Ask Owners to Roll Saves
              </button>
            )}

            {session.phase !== "place" && pendingCount > 0 && isGm && (
              <button
                type="button"
                onClick={() => void handleRollPendingNpcs()}
                className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-[2px] border border-[#2C2825] bg-[#2C2825] py-1.5 text-[10.5px] font-bold text-[#F9F7F2] hover:bg-[#3A342F]"
              >
                <Dices className="h-3.5 w-3.5 text-[#D9A441]" />
                Roll {pendingCount} Pending
              </button>
            )}

            <button
              type="button"
              disabled={isRollingDmg}
              onClick={() => void handleRollCasterDamage()}
              className={[
                "inline-flex cursor-pointer items-center justify-center gap-1 rounded-[2px] border border-[#B89F6B] bg-[#5C161D] py-1.5 text-[10.5px] font-bold text-[#F9F7F2] hover:bg-[#8B1E2B] disabled:opacity-50",
                session.phase === "place" || pendingCount === 0 ? "col-span-2" : "",
              ].join(" ")}
            >
              <Dices className="h-3.5 w-3.5 text-[#D9A441]" />
              {typeof session.rolledDamage === "number"
                ? `Re-roll ${formula} (${session.rolledDamage})`
                : `3. Roll Damage (${formula})`}
            </button>

            {typeof session.rolledDamage === "number" && (
              <button
                type="button"
                onClick={() => void handleApplyAll()}
                className="col-span-2 inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-[#2D5E2E] bg-[#2D5E2E] py-1.5 text-xs font-bold text-[#F9F7F2] hover:bg-[#3A7A3B]"
              >
                <Flame className="h-3.5 w-3.5" />
                4. Apply Damage &amp; Play Spell VFX
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
