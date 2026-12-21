"use client";

import React, { useState } from "react";
import {
  Eye,
  EyeOff,
  Heart,
  Link2,
  Minus,
  Plus,
  Shield,
  Skull,
  Sparkles,
  Unlink,
  Users,
} from "lucide-react";
import { getEnemyHpStatus } from "@/lib/constants";
import { applyDamageWithTempHp, applyHealing } from "@/lib/tokenSync";
import { TokenVitals } from "@/lib/types";

interface PartyPanelProps {
  vitalsList: TokenVitals[];
  transport: "owlbear" | "local";
  isGm: boolean;
  myLinkedTokenId: string | null;
  onLinkSelectedToken: (asEnemy: boolean) => Promise<string | null>;
  onAddLocalMember: (name: string, maxHp: number, ac: number, isEnemy: boolean) => void;
  onUpdateVitals: (next: TokenVitals) => void;
  onUnlinkToken: (tokenId: string) => void;
  onBindAsMyToken: (tokenId: string) => void;
}

export default function PartyPanel({
  vitalsList,
  transport,
  isGm,
  myLinkedTokenId,
  onLinkSelectedToken,
  onAddLocalMember,
  onUpdateVitals,
  onUnlinkToken,
  onBindAsMyToken,
}: PartyPanelProps) {
  const [deltas, setDeltas] = useState<Record<string, number>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newMaxHp, setNewMaxHp] = useState(32);
  const [newAc, setNewAc] = useState(15);
  const [newIsEnemy, setNewIsEnemy] = useState(false);

  const visibleList = vitalsList.filter((v) => isGm || !v.hiddenFromPlayers);
  const heroes = visibleList.filter((v) => !v.isEnemy);
  const enemies = visibleList.filter((v) => v.isEnemy);

  const handleLinkClick = async (asEnemy: boolean) => {
    setStatusMsg(null);
    const result = await onLinkSelectedToken(asEnemy);
    if (result) {
      setStatusMsg(result);
      setTimeout(() => setStatusMsg(null), 4000);
    }
  };

  const handleAddLocal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onAddLocalMember(newName.trim(), Math.max(1, newMaxHp), Math.max(0, newAc), newIsEnemy);
    setNewName("");
    setShowAddForm(false);
  };

  const renderCard = (v: TokenVitals) => {
    const delta = deltas[v.tokenId] ?? 5;
    const ratio = Math.max(0, Math.min(100, Math.round((v.hp / Math.max(1, v.maxHp)) * 100)));
    const barColor = ratio > 50 ? "#4D6B45" : ratio > 25 ? "#B87A2E" : "#9E1B1B";
    const isMine = myLinkedTokenId === v.tokenId;
    const canEdit = isGm || isMine;
    const hideEnemyDetails = v.isEnemy && !isGm;

    return (
      <article
        key={v.tokenId}
        className={[
          "flex flex-col gap-2 rounded-[2px] border p-3 transition-colors",
          isMine
            ? "border-[#D9A441]/80 bg-[#1C1614]"
            : v.isEnemy
            ? "border-[#9E1B1B]/75 bg-[#1C1614]"
            : "border-[#3E2F25] bg-[#1C1614]",
        ].join(" ")}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {v.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={v.imageUrl}
                alt=""
                className="h-8 w-8 shrink-0 rounded-[2px] border border-[#D9A441]/50 object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-[#3E2F25] bg-[#120E0D] text-xs font-black text-[#D9A441]">
                {v.isEnemy ? (
                  <Skull className="h-4 w-4 text-[#C82828]" />
                ) : (
                  v.name.charAt(0).toUpperCase()
                )}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-sm font-bold text-[#F5ECD7]">{v.name}</h3>
                {v.hp <= 0 && (
                  <span className="animate-pulse motion-reduce:animate-none rounded-[2px] bg-[#9E1B1B] px-1.5 py-0.5 text-[10px] font-black tracking-wide text-[#F5ECD7]">
                    DOWNED
                  </span>
                )}
                {isMine && (
                  <span className="rounded-[2px] border border-[#D9A441]/50 bg-[#D9A441]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#D9A441]">
                    You
                  </span>
                )}
                {v.hiddenFromPlayers && isGm && (
                  <span className="rounded-[2px] border border-[#6B523E] bg-[#261E1A] px-1.5 py-0.5 text-[10px] font-bold text-[#B5A48B]">
                    Hidden
                  </span>
                )}
              </div>
              <p className="text-[11px] tabular-nums text-[#B5A48B]">
                {hideEnemyDetails ? (
                  <strong className="text-[#F5ECD7]">{getEnemyHpStatus(v.hp, v.maxHp)}</strong>
                ) : (
                  <>
                    HP <strong className="text-[#F5ECD7]">{v.hp}</strong>/{v.maxHp}
                    {v.tempHp > 0 && (
                      <span className="ml-1.5 font-bold text-[#D9A441]">+{v.tempHp} Temp</span>
                    )}
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* AC badge: hidden for enemy if non-GM, editable only for GM or own linked hero */}
            {!hideEnemyDetails && (
              canEdit ? (
                <label
                  title="Armor Class (synced with Stat Bubbles)"
                  className="inline-flex items-center gap-1 rounded-[2px] border border-[#D9A441]/55 bg-[#120E0D] px-2 py-1 text-xs font-bold tabular-nums text-[#D9A441] focus-within:border-[#D9A441] focus-within:ring-1 focus-within:ring-[#D9A441]"
                >
                  <Shield className="h-3 w-3 text-[#D9A441]" />
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={v.ac}
                    onChange={(e) =>
                      onUpdateVitals({
                        ...v,
                        ac: Math.max(0, parseInt(e.target.value, 10) || 0),
                      })
                    }
                    aria-label={`${v.name} AC`}
                    className="w-8 bg-transparent text-center focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </label>
              ) : (
                <span
                  title="Armor Class"
                  className="inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-xs font-bold tabular-nums text-[#D9A441]"
                >
                  <Shield className="h-3 w-3 text-[#D9A441]" />
                  <span>{v.ac}</span>
                </span>
              )
            )}

            {isGm && (
              <button
                type="button"
                title={
                  v.hiddenFromPlayers
                    ? "Hidden from players (click to reveal)"
                    : "Visible on map (click to hide from players)"
                }
                onClick={() =>
                  onUpdateVitals({ ...v, hiddenFromPlayers: !v.hiddenFromPlayers })
                }
                className="rounded p-1 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#F5ECD7]"
              >
                {v.hiddenFromPlayers ? (
                  <EyeOff className="h-3.5 w-3.5 text-[#D9A441]" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                title="Unlink token from Party tracker"
                onClick={() => onUnlinkToken(v.tokenId)}
                className="rounded p-1 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#C82828]"
              >
                <Unlink className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Visual HP + Temp HP bar (omit exact aria-valuenow/max when enemy HP is hidden) */}
        <div
          role="progressbar"
          aria-label={`${v.name} HP`}
          aria-valuenow={hideEnemyDetails ? undefined : v.hp}
          aria-valuemin={0}
          aria-valuemax={hideEnemyDetails ? undefined : v.maxHp}
          aria-valuetext={hideEnemyDetails ? getEnemyHpStatus(v.hp, v.maxHp) : `${v.hp}/${v.maxHp}`}
          className="relative h-2.5 w-full overflow-hidden rounded-[1px] bg-[#120E0D] ring-1 ring-[#3E2F25]"
        >
          <div
            className="h-full transition-all duration-300"
            style={{ width: `${ratio}%`, backgroundColor: barColor }}
          />
          {!hideEnemyDetails && v.tempHp > 0 && (
            <div
              className="absolute inset-y-0 left-0 h-1 bg-[#D9A441]"
              style={{
                width: `${Math.min(
                  100,
                  Math.max(8, Math.round((v.tempHp / Math.max(1, v.maxHp)) * 100))
                )}%`,
              }}
            />
          )}
        </div>

        {/* Quick controls: -Dmg / Amount / +Heal + Temp HP + Max HP (GM or own linked hero only) */}
        {canEdit && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onUpdateVitals(applyDamageWithTempHp(v, delta).next)}
            className="inline-flex items-center gap-1 rounded-[2px] border border-[#9E1B1B]/80 bg-[#9E1B1B]/28 px-2 py-1 text-[11px] font-bold text-[#FCA5A5] hover:bg-[#9E1B1B]/45"
          >
            <Minus className="h-3 w-3" />
            <span>Dmg</span>
          </button>

          <input
            type="number"
            min={1}
            value={delta}
            onChange={(e) =>
              setDeltas((prev) => ({
                ...prev,
                [v.tokenId]: Math.max(1, parseInt(e.target.value, 10) || 1),
              }))
            }
            aria-label={`HP delta for ${v.name}`}
            className="w-11 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] py-1 text-center text-xs font-bold tabular-nums text-[#F5ECD7] focus:border-[#D9A441] focus:outline-none"
          />

          <button
            type="button"
            onClick={() => onUpdateVitals(applyHealing(v, delta))}
            className="inline-flex items-center gap-1 rounded-[2px] border border-[#4D6B45] bg-[#2C3E2A]/60 px-2 py-1 text-[11px] font-bold text-[#B8D4AD] hover:bg-[#3A5237]/75"
          >
            <Plus className="h-3 w-3" />
            <span>Heal</span>
          </button>

          <label className="ml-auto inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[11px] text-[#D9A441] focus-within:border-[#D9A441]">
            <Sparkles className="h-3 w-3" />
            <span>Temp</span>
            <input
              type="number"
              min={0}
              value={v.tempHp}
              onChange={(e) =>
                onUpdateVitals({
                  ...v,
                  tempHp: Math.max(0, parseInt(e.target.value, 10) || 0),
                })
              }
              className="w-9 bg-transparent text-right font-bold tabular-nums text-[#D9A441] focus:outline-none"
            />
          </label>

          <label className="inline-flex items-center gap-1 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-[11px] text-[#B5A48B] focus-within:border-[#D9A441]">
            <Heart className="h-2.5 w-2.5 text-[#9E1B1B]" />
            <span>Max</span>
            <input
              type="number"
              min={1}
              value={v.maxHp}
              onChange={(e) => {
                const nextMax = Math.max(1, parseInt(e.target.value, 10) || 1);
                onUpdateVitals({
                  ...v,
                  maxHp: nextMax,
                  hp: Math.min(v.hp, nextMax),
                });
              }}
              className="w-9 bg-transparent text-right font-bold tabular-nums text-[#F5ECD7] focus:outline-none"
            />
          </label>
        </div>
        )}

        {/* Bind to Sheet (only shown for unlinked hero tokens) */}
        {!isMine && !v.isEnemy && (
          <div className="flex items-center justify-end border-t border-[#3E2F25]/70 pt-1.5">
            <button
              type="button"
              onClick={() => onBindAsMyToken(v.tokenId)}
              className="cursor-pointer rounded-md border border-[#3E2F25] bg-[#120E0D] px-2 py-0.5 text-[11px] font-semibold text-[#B5A48B] hover:border-[#D9A441] hover:text-[#D9A441] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
            >
              Link to my Sheet
            </button>
          </div>
        )}
      </article>
    );
  };

  return (
    <section aria-label="Party Vitals and Token Linker" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold tracking-wide text-[#F5ECD7]">
            Party Vitals
          </h2>
          <p className="text-[11px] text-[#B5A48B]">
            Synced two-way with Stat Bubbles for D&amp;D &amp; Pretty Sordid Initiative.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {transport === "owlbear" ? (
            <>
              <button
                type="button"
                onClick={() => void handleLinkClick(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D9A441]/60 bg-gradient-to-b from-[#B91C1C] to-[#8C1414] px-2.5 py-1.5 text-xs font-bold text-[#F5ECD7] hover:from-[#C82828] hover:to-[#9E1B1B]"
              >
                <Link2 className="h-3.5 w-3.5 text-[#D9A441]" />
                <span>Link Hero</span>
              </button>
              {isGm && (
                <button
                  type="button"
                  onClick={() => void handleLinkClick(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#C82828]/60 bg-[#9E1B1B]/25 px-2 py-1.5 text-xs font-bold text-[#FCA5A5] hover:bg-[#9E1B1B]/42"
                >
                  <Skull className="h-3.5 w-3.5" />
                  <span>Enemy</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-[2px] bg-[#D9A441] px-2.5 py-1.5 text-xs font-bold text-[#120E0D]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add member</span>
            </button>
          )}
        </div>
      </div>
      <div className="dnd-rule" />

      {statusMsg && (
        <div className="rounded-lg border border-[#D9A441]/60 bg-[#D9A441]/14 px-3 py-2 text-xs text-[#F5ECD7]">
          {statusMsg}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddLocal}
          className="grid grid-cols-2 gap-2 rounded-[2px] border border-[#D9A441]/55 bg-[#1C1614] p-3"
        >
          <input
            type="text"
            required
            placeholder="Character name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="col-span-2 rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2.5 py-1.5 text-xs text-[#F5ECD7]"
          />
          <label className="flex items-center justify-between rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-xs text-[#B5A48B]">
            <span>Max HP</span>
            <input
              type="number"
              min={1}
              value={newMaxHp}
              onChange={(e) => setNewMaxHp(parseInt(e.target.value, 10) || 1)}
              className="w-12 bg-transparent text-right font-bold tabular-nums text-[#F5ECD7]"
            />
          </label>
          <label className="flex items-center justify-between rounded-[2px] border border-[#3E2F25] bg-[#120E0D] px-2 py-1 text-xs text-[#B5A48B]">
            <span>AC</span>
            <input
              type="number"
              min={0}
              value={newAc}
              onChange={(e) => setNewAc(parseInt(e.target.value, 10) || 0)}
              className="w-12 bg-transparent text-right font-bold tabular-nums text-[#D9A441]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-[#B5A48B]">
            <input
              type="checkbox"
              checked={newIsEnemy}
              onChange={(e) => setNewIsEnemy(e.target.checked)}
              className="accent-[#C82828]"
            />
            <span>Mark as Enemy</span>
          </label>
          <button
            type="submit"
            className="rounded-[2px] bg-[#D9A441] py-1.5 text-xs font-bold text-[#120E0D]"
          >
            Add
          </button>
        </form>
      )}

      {visibleList.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[2px] border border-dashed border-[#3E2F25] bg-[#1C1614]/70 px-4 py-8 text-center">
          <Users className="h-7 w-7 text-[#D9A441]" />
          <p className="font-display text-sm font-bold text-[#F5ECD7]">No linked tokens yet</p>
          <p className="max-w-xs text-xs text-[#B5A48B]">
            {transport === "owlbear"
              ? "Add HP & AC to any token with Stat Bubbles for D&D — Tiny Hut auto-syncs it and matches your Character Sheet by name."
              : "Add a party member above to preview live HP, Temp HP, and AC."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {heroes.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] font-bold text-[#B5A48B]">Party ({heroes.length})</p>
              {heroes.map(renderCard)}
            </div>
          )}

          {enemies.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] font-bold text-[#FCA5A5]">
                Enemies ({enemies.length})
              </p>
              {enemies.map(renderCard)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
