"use client";

import React, { useEffect, useState } from "react";
import OBR, { Image, Item } from "@owlbear-rodeo/sdk";
import { Heart, Link2, Minus, Plus, Shield, Sparkles } from "lucide-react";
import {
  HEALTH_BAR_THEME_LIST,
  HEALTH_BAR_THEMES,
  TOKEN_VITALS_META_KEY,
} from "@/lib/constants";
import { broadcastDownedEvent, waitForObrReady } from "@/lib/obrSync";
import {
  applyDamageWithTempHp,
  applyHealing,
  upsertObrTokenVitals,
} from "@/lib/tokenSync";
import { HealthBarTheme, TokenVitals } from "@/lib/types";

function isImageItem(item: Item): item is Image {
  return item.type === "IMAGE" && "image" in item;
}

/**
 * Compact 152px inline Owlbear Context Menu Embed (/token-vitals).
 * Allows editing HP, Temp HP, AC, and Health Bar color theme right on the map token.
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
          setVitals({
            ...existing,
            tokenId: found.id,
            barTheme: existing.barTheme ?? "dynamic",
          });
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
      barTheme: "dynamic",
      isEnemy: false,
      hiddenFromPlayers: false,
      updatedAt: Date.now(),
    };
    setVitals(fresh);
    await upsertObrTokenVitals(fresh);
  };

  const commit = async (next: TokenVitals) => {
    const prevHp = vitals?.hp ?? next.hp;
    setVitals(next);
    await upsertObrTokenVitals(next);

    // Trigger room-wide DOWNED / REVIVED animation if crossing 0 HP on the map token!
    if (prevHp > 0 && next.hp === 0) {
      void broadcastDownedEvent({
        id: `down-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        characterName: next.name,
        imageUrl: next.imageUrl,
        status: "downed",
        actorName: next.name,
        timestamp: Date.now(),
      });
    } else if (prevHp === 0 && next.hp > 0) {
      void broadcastDownedEvent({
        id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        characterName: next.name,
        imageUrl: next.imageUrl,
        status: "revived",
        actorName: next.name,
        timestamp: Date.now(),
      });
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[#120E0D] text-xs text-[#B5A48B]">
        Loading token…
      </div>
    );
  }

  if (!tokenItem) {
    return (
      <div className="flex h-full items-center justify-center bg-[#120E0D] px-3 text-xs text-[#B5A48B]">
        Select a character token to adjust HP &amp; AC.
      </div>
    );
  }

  if (!vitals) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#120E0D] px-3 py-2 text-center">
        <p className="truncate text-xs font-semibold text-[#F5ECD7]">
          {tokenItem.name || "Character Token"}
        </p>
        <button
          type="button"
          onClick={() => void handleLinkToken()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#D9A441] px-3 py-1.5 text-xs font-bold text-[#120E0D] hover:bg-[#E7B657]"
        >
          <Link2 className="h-3.5 w-3.5" />
          <span>Link to Tiny Hut Party</span>
        </button>
      </div>
    );
  }

  const activeTheme: HealthBarTheme = vitals.barTheme ?? "dynamic";

  return (
    <div className="flex h-full flex-col justify-between gap-1.5 bg-[#120E0D] px-2.5 py-2 text-[#F5ECD7]">
      {/* Top row: HP / Max / Temp / AC */}
      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
        <label className="flex flex-col rounded border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1">
          <span className="flex items-center gap-1 text-[#B5A48B]">
            <Heart className="h-2.5 w-2.5 text-[#C82828]" /> HP / {vitals.maxHp}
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
            className="w-full bg-transparent text-xs font-black tabular-nums text-[#F5ECD7] focus:outline-none"
          />
        </label>

        <label className="flex flex-col rounded border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1">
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

        <label className="flex flex-col rounded border border-[#3E2F25] bg-[#1C1614] px-1.5 py-1">
          <span className="flex items-center gap-1 text-[#B5A48B]">
            <Shield className="h-2.5 w-2.5 text-[#D9A441]" /> AC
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
            className="w-full bg-transparent text-xs font-black tabular-nums text-[#D9A441] focus:outline-none"
          />
        </label>
      </div>

      {/* Middle row: Quick -Dmg / Amount / +Heal */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => void commit(applyDamageWithTempHp(vitals, delta).next)}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[#C82828]/60 bg-[#9E1B1B]/30 py-1 text-[11px] font-bold text-[#FCA5A5] hover:bg-[#9E1B1B]/50"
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
          className="w-12 rounded-md border border-[#3E2F25] bg-[#1C1614] py-1 text-center text-xs font-bold tabular-nums text-[#F5ECD7] focus:border-[#D9A441] focus:outline-none"
        />

        <button
          type="button"
          onClick={() => void commit(applyHealing(vitals, delta))}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[#16A34A]/50 bg-[#16A34A]/20 py-1 text-[11px] font-bold text-[#86EFAC] hover:bg-[#16A34A]/35"
        >
          <Plus className="h-3 w-3" />
          <span>Heal</span>
        </button>
      </div>

      {/* Bottom row: 6 selectable Health Bar Color Swatches */}
      <div className="flex items-center justify-between gap-1 pt-0.5">
        <span className="text-[10px] text-[#B5A48B]">Bar</span>
        <div className="flex items-center gap-1.5">
          {HEALTH_BAR_THEME_LIST.map((themeKey) => {
            const spec = HEALTH_BAR_THEMES[themeKey];
            return (
              <button
                key={themeKey}
                type="button"
                title={spec.label}
                aria-label={`${spec.label} health bar`}
                onClick={() => void commit({ ...vitals, barTheme: themeKey })}
                className={[
                  "h-4 w-5 rounded-sm border transition-transform hover:scale-110",
                  activeTheme === themeKey
                    ? "border-[#F5ECD7] ring-1 ring-[#D9A441]"
                    : "border-white/20 opacity-80",
                ].join(" ")}
                style={{ background: spec.swatch }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
