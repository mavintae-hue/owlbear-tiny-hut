"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import SpellVfxOverlay from "@/components/SpellVfxOverlay";
import { closeSpellVfxModalInObr, SpellVfxEvent } from "@/lib/aoeSync";
import { JB2A_SPELLS, matchSpellVfx, SpellVfxEntry } from "@/lib/jb2aIndex";
import { decodeJsonFromUrl, waitForObrReady } from "@/lib/obrSync";
import { playSpellSound } from "@/lib/sfx";

export default function VfxClient() {
  const [evt, setEvt] = useState<SpellVfxEvent | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = new URLSearchParams(window.location.search).get("v");
    const decoded = raw ? decodeJsonFromUrl<SpellVfxEvent>(raw) : null;
    if (decoded) {
      queueMicrotask(() => setEvt(decoded));
    }
  }, []);

  const spell: SpellVfxEntry | null = useMemo(() => {
    if (!evt) return null;
    return (
      JB2A_SPELLS.find((s) => s.id === evt.spellId) ??
      matchSpellVfx(evt.spellName) ?? {
        id: evt.spellId,
        name: evt.spellName,
        level: 1,
        path: "",
        durationMs: 2600,
        aoeShape: evt.aoeShape ?? "sphere",
        aoeFeet: 20,
        accentColor: evt.accentColor ?? "#D9A441",
        keywords: [],
      }
    );
  }, [evt]);

  const dismiss = useCallback(() => {
    if (OBR.isAvailable && OBR.isReady) {
      void closeSpellVfxModalInObr();
    } else {
      setEvt(null);
    }
  }, []);

  useEffect(() => {
    if (!spell) return;
    let active = true;
    const beamPadding = spell.beamPath ? 1500 : 600;
    const maxWaitMs = Math.max(2600, Math.min(6200, (spell.durationMs ?? 3200) + beamPadding));
    let timer: ReturnType<typeof setTimeout> | null = null;

    void waitForObrReady(2000).then(() => {
      if (!active) return;
      timer = setTimeout(dismiss, maxWaitMs);
      try {
        playSpellSound();
      } catch {
        // ignore audio playback errors
      }
    });

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [spell, dismiss]);

  if (!evt || !spell) return null;

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden bg-transparent">
      <SpellVfxOverlay
        spell={spell}
        playKey={evt.id}
        angleDeg={evt.angleDeg ?? 0}
        originRatio={evt.originRatio}
        targetRatio={evt.targetRatio}
        onFinished={dismiss}
      />
    </div>
  );
}
