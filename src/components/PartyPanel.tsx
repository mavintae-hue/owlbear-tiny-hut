"use client";

import React, { useEffect, useRef, useState } from "react";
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
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  const visibleList = vitalsList.filter((v) => isGm || !v.hiddenFromPlayers);
  const heroes = visibleList.filter((v) => !v.isEnemy);
  const enemies = visibleList.filter((v) => v.isEnemy);

  const handleLinkClick = async (asEnemy: boolean) => {
    setStatusMsg(null);
    const result = await onLinkSelectedToken(asEnemy);
    if (result) {
      setStatusMsg(result);
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
      statusTimerRef.current = setTimeout(() => setStatusMsg(null), 4000);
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
    const barColor =
      ratio > 50
        ? "linear-gradient(90deg, #217A3A 0%, #34A853 100%)"
        : ratio > 25
        ? "linear-gradient(90deg, #B47821 0%, #D9A441 100%)"
        : "linear-gradient(90deg, #6E141D 0%, #C82828 100%)";
    const isMine = myLinkedTokenId === v.tokenId;
    const canEdit = isGm || isMine;
    const hideEnemyDetails = v.isEnemy && !isGm;

    return (
      <article
        key={v.tokenId}
        className={[
          "fvtt-card flex flex-col gap-2 rounded-[2px] p-2.5 transition-colors",
          isMine
            ? "border-[var(--vtt-brass)] ring-1 ring-[var(--vtt-brass)]/40"
            : v.isEnemy
            ? "border-[var(--vtt-bad)]/65"
            : "border-[var(--vtt-border)]",
        ].join(" ")}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {v.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={v.imageUrl}
                alt=""
                className="h-9 w-9 shrink-0 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] object-cover object-top"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] font-display text-xs font-bold text-[var(--vtt-brass)]">
                {v.isEnemy ? (
                  <Skull className="h-4 w-4 text-[#C82828]" />
                ) : (
                  v.name.charAt(0).toUpperCase()
                )}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-sm font-bold text-[var(--vtt-ivory)]">{v.name}</h3>
                {v.hp <= 0 && (
                  <span className="animate-pulse motion-reduce:animate-none rounded-[2px] bg-[var(--vtt-bad)] px-1.5 py-0.5 text-[9.5px] font-black tracking-wide text-white">
                    DOWNED
                  </span>
                )}
                {isMine && (
                  <span className="rounded-[2px] border border-[var(--vtt-brass)]/60 bg-[var(--vtt-brass)]/15 px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-[var(--vtt-brass-hi)]">
                    You
                  </span>
                )}
                {v.hiddenFromPlayers && isGm && (
                  <span className="rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-[var(--vtt-muted)]">
                    Hidden
                  </span>
                )}
              </div>
              <p className="text-[11px] tabular-nums text-[var(--vtt-muted)]">
                {hideEnemyDetails ? (
                  <strong className="text-[#fca5a5]">{getEnemyHpStatus(v.hp, v.maxHp)}</strong>
                ) : (
                  <>
                    HP <strong className="text-[var(--vtt-ivory)]">{v.hp}</strong>/{v.maxHp}
                    {v.tempHp > 0 && (
                      <span className="ml-1.5 font-bold text-[var(--vtt-brass-hi)]">+{v.tempHp} Temp</span>
                    )}
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!hideEnemyDetails &&
              (canEdit ? (
                <label
                  title="Armor Class (synced with Stat Bubbles)"
                  className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] px-1.5 py-1 text-xs font-bold tabular-nums text-[var(--vtt-ivory)] focus-within:ring-1 focus-within:ring-[#5C161D]"
                >
                  <Shield className="h-3 w-3 text-[var(--vtt-brass)]" />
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
                    className="w-7 bg-transparent text-center focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </label>
              ) : (
                <span
                  title="Armor Class"
                  className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface-alt)] px-2 py-1 text-xs font-bold tabular-nums text-[var(--vtt-ivory)]"
                >
                  <Shield className="h-3 w-3 text-[var(--vtt-brass)]" />
                  <span>{v.ac}</span>
                </span>
              ))}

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
                className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] p-1 text-[var(--vtt-muted)] hover:border-[var(--vtt-brass)] hover:text-[var(--vtt-ivory)]"
              >
                {v.hiddenFromPlayers ? (
                  <EyeOff className="h-3.5 w-3.5 text-[var(--vtt-brass-hi)]" />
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
                className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] p-1 text-[var(--vtt-muted)] hover:border-[var(--vtt-bad)] hover:text-[#fca5a5]"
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
          className="relative h-2.5 w-full overflow-hidden rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface-alt)]"
        >
          <div
            className="h-full transition-all duration-300"
            style={{ width: `${ratio}%`, background: barColor }}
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
              className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-bad)] bg-[var(--fvtt-crimson)] px-2 py-1 text-[10.5px] font-bold text-[var(--vtt-ivory)] hover:bg-[var(--fvtt-crimson-bright)]"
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
              className="w-11 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] py-1 text-center text-xs font-bold tabular-nums text-[var(--vtt-ivory)] focus:border-[var(--vtt-brass)] focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />

            <button
              type="button"
              onClick={() => onUpdateVitals(applyHealing(v, delta))}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-good)] bg-[var(--fvtt-forest)] px-2 py-1 text-[10.5px] font-bold text-[var(--vtt-ivory)] hover:bg-[#2f6849]"
            >
              <Plus className="h-3 w-3" />
              <span>Heal</span>
            </button>

            <label className="ml-auto inline-flex items-center gap-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1.5 py-1 text-[10.5px] font-bold text-[var(--vtt-brass-hi)] focus-within:border-[var(--vtt-brass)]">
              <Sparkles className="h-3 w-3" />
              <span>Tmp</span>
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
                className="w-8 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-ivory)] focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
            </label>

            <label className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-1.5 py-1 text-[10.5px] font-bold text-[var(--vtt-muted)] focus-within:border-[var(--vtt-brass)]">
              <Heart className="h-2.5 w-2.5 text-[var(--vtt-brass-hi)]" />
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
                className="w-8 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-ivory)] focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
            </label>
          </div>
        )}

        {!isMine && !v.isEnemy && (
          <div className="flex items-center justify-end border-t border-[var(--vtt-border)] pt-1.5">
            <button
              type="button"
              onClick={() => onBindAsMyToken(v.tokenId)}
              className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--vtt-muted)] hover:border-[var(--vtt-brass)] hover:text-[var(--vtt-brass-hi)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-brass)]"
            >
              Link to my Sheet
            </button>
          </div>
        )}
      </article>
    );
  };

  return (
    <section
      aria-label="Party Vitals and Token Linker"
      className="fvtt-panel flex flex-col overflow-hidden rounded-[2px]"
    >
      {/* Unified Slate/Brass Header */}
      <header className="vtt-header-slate flex items-start justify-between gap-2 px-3.5 py-3 text-[var(--vtt-ivory)]">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold tracking-wide text-[var(--vtt-ivory)]">
            Party Vitals
          </h2>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--vtt-brass)]">
            Stat Bubbles &amp; Pretty Sordid Sync
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {transport === "owlbear" ? (
            <>
              <button
                type="button"
                onClick={() => void handleLinkClick(false)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-slate)]/90 px-2 py-1 text-[10.5px] font-bold uppercase tracking-wide text-[var(--vtt-ivory)] hover:bg-[var(--vtt-brass)] hover:text-[var(--vtt-slate)]"
              >
                <Link2 className="h-3 w-3" />
                <span>Hero</span>
              </button>
              {isGm && (
                <button
                  type="button"
                  onClick={() => void handleLinkClick(true)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[#C82828] bg-[#2C090D] px-2 py-1 text-[10.5px] font-bold uppercase tracking-wide text-[#FCA5A5] hover:bg-[var(--fvtt-crimson-bright)] hover:text-white"
                >
                  <Skull className="h-3 w-3" />
                  <span>Enemy</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-brass)] px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-[var(--vtt-slate)] hover:bg-[#D8C5A0]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          )}
        </div>
      </header>

      <div className="flex flex-col gap-2.5 p-2.5">
        {statusMsg && (
          <div className="rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--vtt-ivory)]">
            {statusMsg}
          </div>
        )}

        {showAddForm && (
          <form
            onSubmit={handleAddLocal}
            className="fvtt-card grid grid-cols-2 gap-2 rounded-[2px] border-[var(--vtt-brass)]/70 p-2.5"
          >
            <input
              type="text"
              required
              placeholder="Character name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="col-span-2 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2.5 py-1.5 text-xs text-[var(--vtt-ivory)] placeholder:text-[var(--vtt-subtle)] focus:border-[var(--vtt-brass)] focus:outline-none"
            />
            <label className="flex items-center justify-between rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-xs font-semibold text-[var(--vtt-muted)]">
              <span>Max HP</span>
              <input
                type="number"
                min={1}
                value={newMaxHp}
                onChange={(e) => setNewMaxHp(parseInt(e.target.value, 10) || 1)}
                className="w-12 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-ivory)] focus:outline-none"
              />
            </label>
            <label className="flex items-center justify-between rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] px-2 py-1 text-xs font-semibold text-[var(--vtt-muted)]">
              <span>AC</span>
              <input
                type="number"
                min={0}
                value={newAc}
                onChange={(e) => setNewAc(parseInt(e.target.value, 10) || 0)}
                className="w-12 bg-transparent text-right font-bold tabular-nums text-[var(--vtt-brass-hi)] focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--vtt-muted)]">
              <input
                type="checkbox"
                checked={newIsEnemy}
                onChange={(e) => setNewIsEnemy(e.target.checked)}
                className="accent-[var(--vtt-brass)]"
              />
              <span>Mark as Enemy</span>
            </label>
            <button
              type="submit"
              className="cursor-pointer rounded-[2px] bg-[var(--fvtt-crimson)] py-1.5 text-xs font-bold uppercase tracking-wide text-[var(--vtt-ivory)] hover:bg-[var(--fvtt-crimson-bright)]"
            >
              Add Member
            </button>
          </form>
        )}

        {visibleList.length === 0 ? (
          <div className="fvtt-card flex flex-col items-center gap-2 rounded-[2px] border-dashed border-[var(--vtt-brass)]/70 px-4 py-8 text-center">
            <Users className="h-7 w-7 text-[var(--vtt-brass-hi)]" />
            <p className="font-display text-sm font-bold text-[var(--vtt-ivory)]">No linked tokens yet</p>
            <p className="max-w-xs text-xs text-[var(--vtt-muted)]">
              {transport === "owlbear"
                ? "Add HP & AC to any token with Stat Bubbles for D&D — Tiny Hut auto-syncs it and matches your Character Sheet by name."
                : "Add a party member above to preview live HP, Temp HP, and AC."}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {heroes.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-muted)]">
                  Party ({heroes.length})
                </p>
                {heroes.map(renderCard)}
              </div>
            )}

            {enemies.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#fca5a5]">
                  Enemies ({enemies.length})
                </p>
                {enemies.map(renderCard)}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
