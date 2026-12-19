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
    const barColor =
      ratio > 50 ? "#22C55E" : ratio > 25 ? "#E8A838" : "#E0533C";
    const isMine = myLinkedTokenId === v.tokenId;

    return (
      <article
        key={v.tokenId}
        className={[
          "flex flex-col gap-2 rounded-xl border p-3 transition-colors",
          isMine
            ? "border-[#E8A838]/70 bg-[#171B24]"
            : v.isEnemy
            ? "border-[#E0533C]/40 bg-[#171B24]"
            : "border-[#283042] bg-[#171B24]",
        ].join(" ")}
      >
        {/* Top line: avatar + name + AC + actions */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {v.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={v.imageUrl}
                alt=""
                className="h-8 w-8 shrink-0 rounded-full border border-[#283042] object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#283042] bg-[#0F1117] text-xs font-black text-[#E8A838]">
                {v.isEnemy ? <Skull className="h-4 w-4 text-[#E0533C]" /> : v.name.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-sm font-bold text-[#F2EFE9]">{v.name}</h3>
                {isMine && (
                  <span className="rounded bg-[#E8A838]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#E8A838]">
                    You
                  </span>
                )}
                {v.hiddenFromPlayers && isGm && (
                  <span className="rounded bg-[#8B6CE8]/25 px-1.5 py-0.5 text-[9px] font-bold text-[#C4B5FD]">
                    Hidden
                  </span>
                )}
              </div>
              <p className="text-[11px] tabular-nums text-[#939CAE]">
                HP <strong className="text-[#F2EFE9]">{v.hp}</strong>/{v.maxHp}
                {v.tempHp > 0 && (
                  <span className="ml-1.5 font-bold text-[#38BDF8]">+{v.tempHp} Temp</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* Editable AC badge */}
            <label
              title="Armor Class"
              className="inline-flex items-center gap-1 rounded-lg border border-[#283042] bg-[#0F1117] px-2 py-1 text-xs font-bold tabular-nums text-[#E8A838]"
            >
              <Shield className="h-3 w-3 text-[#60A5FA]" />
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
                className="w-7 bg-transparent text-center focus:outline-none"
              />
            </label>

            {isGm && (
              <button
                type="button"
                title={v.hiddenFromPlayers ? "Hidden from players (click to reveal)" : "Visible on map (click to hide from players)"}
                onClick={() =>
                  onUpdateVitals({ ...v, hiddenFromPlayers: !v.hiddenFromPlayers })
                }
                className="rounded p-1 text-[#939CAE] hover:bg-[#202634] hover:text-[#F2EFE9]"
              >
                {v.hiddenFromPlayers ? (
                  <EyeOff className="h-3.5 w-3.5 text-[#C4B5FD]" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              title="Unlink token from Party tracker"
              onClick={() => onUnlinkToken(v.tokenId)}
              className="rounded p-1 text-[#939CAE] hover:bg-[#202634] hover:text-[#E0533C]"
            >
              <Unlink className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Visual HP + Temp HP bar */}
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#0F1117] ring-1 ring-[#283042]">
          <div
            className="h-full transition-all duration-300"
            style={{ width: `${ratio}%`, backgroundColor: barColor }}
          />
          {v.tempHp > 0 && (
            <div
              className="absolute inset-y-0 left-0 h-1 bg-[#38BDF8]"
              style={{
                width: `${Math.min(100, Math.max(8, Math.round((v.tempHp / Math.max(1, v.maxHp)) * 100)))}%`,
              }}
            />
          )}
        </div>

        {/* Quick controls: -Dmg / Amount / +Heal + Temp HP + Max HP */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onUpdateVitals(applyDamageWithTempHp(v, delta).next)}
            className="inline-flex items-center gap-1 rounded-md border border-[#E0533C]/50 bg-[#E0533C]/18 px-2 py-1 text-[11px] font-bold text-[#FCA5A5] hover:bg-[#E0533C]/32"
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
            className="w-11 rounded-md border border-[#283042] bg-[#0F1117] py-1 text-center text-xs font-bold tabular-nums text-[#F2EFE9] focus:border-[#E8A838] focus:outline-none"
          />

          <button
            type="button"
            onClick={() => onUpdateVitals(applyHealing(v, delta))}
            className="inline-flex items-center gap-1 rounded-md border border-[#4ADE80]/50 bg-[#4ADE80]/15 px-2 py-1 text-[11px] font-bold text-[#86EFAC] hover:bg-[#4ADE80]/28"
          >
            <Plus className="h-3 w-3" />
            <span>Heal</span>
          </button>

          <label className="ml-auto inline-flex items-center gap-1 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-[10px] text-[#38BDF8]">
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
              className="w-9 bg-transparent text-right font-bold tabular-nums text-[#38BDF8] focus:outline-none"
            />
          </label>

          <label className="inline-flex items-center gap-1 rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-[10px] text-[#939CAE]">
            <Heart className="h-2.5 w-2.5 text-[#E0533C]" />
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
              className="w-9 bg-transparent text-right font-bold tabular-nums text-[#F2EFE9] focus:outline-none"
            />
          </label>

          {!isMine && !v.isEnemy && (
            <button
              type="button"
              onClick={() => onBindAsMyToken(v.tokenId)}
              className="rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-[10px] font-semibold text-[#939CAE] hover:border-[#E8A838] hover:text-[#E8A838]"
            >
              Link to my Sheet
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <section aria-label="Party Vitals and Token Linker" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-[#F2EFE9]">
            Party Vitals
          </h2>
          <p className="text-[11px] text-[#939CAE]">
            Two-way live HP, Temp HP &amp; AC synced with Owlbear map tokens.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {transport === "owlbear" ? (
            <>
              <button
                type="button"
                onClick={() => void handleLinkClick(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#E8A838] px-2.5 py-1.5 text-xs font-bold text-[#0F1117] hover:bg-[#F3B94F]"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Link Hero</span>
              </button>
              {isGm && (
                <button
                  type="button"
                  onClick={() => void handleLinkClick(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E0533C]/60 bg-[#E0533C]/18 px-2 py-1.5 text-xs font-bold text-[#FCA5A5] hover:bg-[#E0533C]/30"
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
              className="inline-flex items-center gap-1 rounded-lg bg-[#E8A838] px-2.5 py-1.5 text-xs font-bold text-[#0F1117]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add member</span>
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-[#E8A838]/60 bg-[#E8A838]/14 px-3 py-2 text-xs text-[#F2EFE9]">
          {statusMsg}
        </div>
      )}

      {/* Standalone add member form */}
      {showAddForm && (
        <form
          onSubmit={handleAddLocal}
          className="grid grid-cols-2 gap-2 rounded-xl border border-[#E8A838]/50 bg-[#171B24] p-3"
        >
          <input
            type="text"
            required
            placeholder="Character name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="col-span-2 rounded-md border border-[#283042] bg-[#0F1117] px-2.5 py-1.5 text-xs text-[#F2EFE9]"
          />
          <label className="flex items-center justify-between rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-xs text-[#939CAE]">
            <span>Max HP</span>
            <input
              type="number"
              min={1}
              value={newMaxHp}
              onChange={(e) => setNewMaxHp(parseInt(e.target.value, 10) || 1)}
              className="w-12 bg-transparent text-right font-bold text-[#F2EFE9]"
            />
          </label>
          <label className="flex items-center justify-between rounded-md border border-[#283042] bg-[#0F1117] px-2 py-1 text-xs text-[#939CAE]">
            <span>AC</span>
            <input
              type="number"
              min={0}
              value={newAc}
              onChange={(e) => setNewAc(parseInt(e.target.value, 10) || 0)}
              className="w-12 bg-transparent text-right font-bold text-[#E8A838]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-[#939CAE]">
            <input
              type="checkbox"
              checked={newIsEnemy}
              onChange={(e) => setNewIsEnemy(e.target.checked)}
              className="accent-[#E0533C]"
            />
            <span>Mark as Enemy</span>
          </label>
          <button
            type="submit"
            className="rounded-md bg-[#E8A838] py-1.5 text-xs font-bold text-[#0F1117]"
          >
            Add
          </button>
        </form>
      )}

      {/* How-to hint when empty */}
      {visibleList.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[#283042] bg-[#171B24]/60 px-4 py-8 text-center">
          <Users className="h-7 w-7 text-[#E8A838]" />
          <p className="text-sm font-semibold text-[#F2EFE9]">No linked tokens yet</p>
          <p className="max-w-xs text-xs text-[#939CAE]">
            {transport === "owlbear"
              ? 'Click any Character token on the Owlbear map, then either click "Link Hero" above or use the token\'s inline "Tiny Hut HP & AC" menu.'
              : 'Add a party member above to preview live HP, Temp HP, and AC tracking.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {heroes.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-[11px] font-bold text-[#939CAE]">
                Party ({heroes.length})
              </p>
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
