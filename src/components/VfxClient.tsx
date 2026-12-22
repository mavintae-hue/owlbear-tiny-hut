"use client";

import React, { useEffect, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import SpellVfxOverlay from "@/components/SpellVfxOverlay";
import { closeSpellVfxModalInObr, SpellVfxEvent } from "@/lib/aoeSync";
import { JB2A_SPELLS, SpellVfxEntry } from "@/lib/jb2aIndex";
import { decodeJsonFromUrl, waitForObrReady } from "@/lib/obrSync";
import { playSpellSound } from "@/lib/sfx";

export default function VfxClient() {
  const [evt, setEvt] = useState<SpellVfxEvent | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("v");
    return raw ? decodeJsonFromUrl<SpellVfxEvent>(raw) : null;
  });

  useEffect(() => {
    let active = true;
    const run = async () => {
      await waitForObrReady(2000);
      if (!active) return;
      playSpellSound();
      const t = setTimeout(() => {
        if (OBR.isAvailable && OBR.isReady) {
          void closeSpellVfxModalInObr();
        } else {
          setEvt(null);
        }
      }, 1900);
      return () => clearTimeout(t);
    };
    let cleanup: (() => void) | undefined;
    void run().then((fn) => {
      cleanup = fn;
    });
    return () => {
      active = false;
      cleanup?.();
    };
  }, []);

  if (!evt) return null;

  const spell: SpellVfxEntry =
    JB2A_SPELLS.find((s) => s.id === evt.spellId) ?? {
      id: evt.spellId,
      name: evt.spellName,
      level: 1,
      path: "",
      aoeShape: evt.aoeShape ?? "sphere",
      aoeFeet: 20,
      accentColor: evt.accentColor ?? "#D9A441",
      keywords: [],
    };

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden bg-transparent">
      <SpellVfxOverlay
        spell={spell}
        playKey={evt.id}
        angleDeg={evt.angleDeg ?? 0}
        originRatio={evt.originRatio}
        targetRatio={evt.targetRatio}
      />
    </div>
  );
}
