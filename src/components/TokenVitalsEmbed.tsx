"use client";

import React, { useEffect, useState } from "react";
import OBR, { Image, Item } from "@owlbear-rodeo/sdk";
import { Heart, Link2, Minus, Plus, Shield, Sparkles } from "lucide-react";
import { TOKEN_VITALS_META_KEY } from "@/lib/constants";
import { waitForObrReady } from "@/lib/obrSync";
import {
  applyDamageWithTempHp,
  applyHealing,
  upsertObrTokenVitals,
} from "@/lib/tokenSync";
import { TokenVitals } from "@/lib/types";

function isImageItem(item: Item): item is Image {
  return item.type === "IMAGE" && "image" in item;
}

/**
 * Compact 118px inline Owlbear Context Menu Embed (/token-vitals).
 * Appears directly when clicking any Character token on the Owlbear battlemap,
 * staying synced two-way with the Party Vitals tab and the token's attached HP bar.
 */
export default function TokenVitalsEmbed() {
  const [vitals, setVitals] = useState<TokenVitals | null>(null);
  const [tokenItem, setTokenItem] = useState<Item | null>(null);
  const [delta, setDelta] = useState<number>(5);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsubItems: (() => void) | null = null;
    let cancelled = false;

    const loadSelected = async () => {
      const ready = await waitForObrReady(3000);
      if (!ready || cancelled) {
        setLoading(false);
        return;
      }

      const sel = await OBR.player.getSelection();
      const targetId = sel?.[0];
      if (!targetId) {
        setLoading(false);
        return;
      }

      const syncFromItems = (items: Item[]) => {
        const found = items.find((i) => i.id === targetId);
        if (!found) return;
        setTokenItem(found);
        const existing = (found.metadata as Record<string, unknown> | undefined)?.[
          TOKEN_VITALS_META_KEY
        ] as TokenVitals | undefined;
        if (existing && typeof existing.maxHp === "number") {
          setVitals({ ...existing, tokenId: found.id });
        } else {
          setVitals(null);
        }
        setLoading(false);
      };

      const initialItems = await OBR.scene.items.getItems([targetId]);
      if (!cancelled) syncFromItems(initialItems);

      unsubItems = OBR.scene.items.onChange((items) => {
        if (!cancelled) syncFromItems(items);
      });
    };

    void loadSelected();
    return () => {
      cancelled = true;
      unsubItems?.();
    };
  }, []);

  const handleLinkToken = async () => {
    if (!tokenItem) return;
    const imgUrl = isImageItem(tokenItem) ? tokenItem.image?.url : undefined;
    const fresh: TokenVitals = {
      tokenId: tokenItem.id,
      name: tokenItem.name || "Character",
      imageUrl: imgUrl,
      hp: 30,
      maxHp: 30,
      tempHp: 0,
      ac: 14,
      isEnemy: false,
      hiddenFromPlayers: false,
      updatedAt: Date.now(),
    };
    setVitals(fresh);
    await upsertObrTokenVitals(fresh);
  };

  const commit = async (next: TokenVitals) => {
    setVitals(next);
    await upsertObrTokenVitals(next);
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0F1117] text-xs text-[#939CAE]">
        Loading token…
      </div>
    );
  }

  if (!tokenItem) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0F1117] px-3 text-xs text-[#939CAE]">
        Select a character token to adjust HP &amp; AC.
      </div>
    );
  }

  if (!vitals) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#0F1117] px-3 py-2 text-center">
        <p className="truncate text-xs font-semibold text-[#F2EFE9]">
          {tokenItem.name || "Character Token"}
        </p>
        <button
          type="button"
          onClick={() => void handleLinkToken()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#E8A838] px-3 py-1.5 text-xs font-bold text-[#0F1117] hover:bg-[#F3B94F]"
        >
          <Link2 className="h-3.5 w-3.5" />
          <span>Link to Tiny Hut Party</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col justify-between gap-1.5 bg-[#0F1117] px-2.5 py-2 text-[#F2EFE9]">
      {/* Top row: HP / Max / Temp / AC inline inputs */}
      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
        <label className="flex flex-col rounded border border-[#283042] bg-[#171B24] px-1.5 py-1">
          <span className="flex items-center gap-1 text-[#939CAE]">
            <Heart className="h-2.5 w-2.5 text-[#E0533C]" /> HP / {vitals.maxHp}
          </span>
          <input
            type="number"
            value={vitals.hp}
            onChange={(e) =>
              void commit({
                ...vitals,
                hp: Math.max(0, Math.min(vitals.maxHp, parseInt(e.target.value, 10) || 0)),
              })
            }
            className="w-full bg-transparent text-xs font-black tabular-nums text-[#F2EFE9] focus:outline-none"
          />
        </label>

        <label className="flex flex-col rounded border border-[#283042] bg-[#171B24] px-1.5 py-1">
          <span className="flex items-center gap-1 text-[#38BDF8]">
            <Sparkles className="h-2.5 w-2.5" /> Temp
          </span>
          <input
            type="number"
            min={0}
            value={vitals.tempHp}
            onChange={(e) =>
              void commit({
                ...vitals,
                tempHp: Math.max(0, parseInt(e.target.value, 10) || 0),
              })
            }
            className="w-full bg-transparent text-xs font-black tabular-nums text-[#38BDF8] focus:outline-none"
          />
        </label>

        <label className="flex flex-col rounded border border-[#283042] bg-[#171B24] px-1.5 py-1">
          <span className="flex items-center gap-1 text-[#939CAE]">
            <Shield className="h-2.5 w-2.5 text-[#60A5FA]" /> AC
          </span>
          <input
            type="number"
            min={0}
            value={vitals.ac}
            onChange={(e) =>
              void commit({
                ...vitals,
                ac: Math.max(0, parseInt(e.target.value, 10) || 0),
              })
            }
            className="w-full bg-transparent text-xs font-black tabular-nums text-[#E8A838] focus:outline-none"
          />
        </label>
      </div>

      {/* Bottom row: Quick -Dmg / Amount / +Heal */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => void commit(applyDamageWithTempHp(vitals, delta).next)}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[#E0533C]/60 bg-[#E0533C]/20 py-1 text-[11px] font-bold text-[#FCA5A5] hover:bg-[#E0533C]/35"
        >
          <Minus className="h-3 w-3" />
          <span>Dmg</span>
        </button>

        <input
          type="number"
          min={1}
          value={delta}
          onChange={(e) => setDelta(Math.max(1, parseInt(e.target.value, 10) || 1))}
          aria-label="HP change amount"
          className="w-12 rounded-md border border-[#283042] bg-[#171B24] py-1 text-center text-xs font-bold tabular-nums text-[#F2EFE9] focus:border-[#E8A838] focus:outline-none"
        />

        <button
          type="button"
          onClick={() => void commit(applyHealing(vitals, delta))}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[#4ADE80]/50 bg-[#4ADE80]/15 py-1 text-[11px] font-bold text-[#86EFAC] hover:bg-[#4ADE80]/30"
        >
          <Plus className="h-3 w-3" />
          <span>Heal</span>
        </button>
      </div>
    </div>
  );
}
