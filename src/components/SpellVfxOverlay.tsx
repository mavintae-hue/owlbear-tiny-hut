"use client";

import React, { useState } from "react";
import { getJb2aUrl, SpellVfxEntry } from "@/lib/jb2aIndex";

interface SpellVfxOverlayProps {
  spell: SpellVfxEntry | null;
  playKey: string;
}

/**
 * Streams a transparent JB2A .webm spell animation on demand via jsDelivr CDN,
 * with a crisp zero-dependency CSS radial energy burst fallback if blocked/offline.
 * Attribution: JB2A (CC BY-NC-SA 4.0)
 */
export default function SpellVfxOverlay({ spell, playKey }: SpellVfxOverlayProps) {
  const [failedKey, setFailedKey] = useState<string | null>(null);

  if (!spell) return null;

  const videoFailed = failedKey === playKey;

  return (
    <div
      key={playKey}
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center overflow-hidden"
    >
      {!videoFailed ? (
        <video
          src={getJb2aUrl(spell)}
          autoPlay
          muted
          playsInline
          onError={() => setFailedKey(playKey)}
          className="max-h-[72vh] max-w-[72vw] object-contain opacity-95 drop-shadow-2xl"
        />
      ) : (
        <div
          className="h-72 w-72 rounded-full animate-ping motion-reduce:animate-none opacity-75"
          style={{
            background: `radial-gradient(circle, ${spell.accentColor}CC 0%, ${spell.accentColor}44 45%, transparent 72%)`,
          }}
        />
      )}
    </div>
  );
}
