"use client";

import React from "react";
import { Heart, Skull } from "lucide-react";
import { DownedEvent } from "@/lib/types";

interface DownedOverlayProps {
  event: DownedEvent | null;
}

/**
 * Dramatic full-screen transparent click-through overlay shown to EVERYONE in the Owlbear room
 * when a character drops to 0 HP ("DOWNED — Making Death Saves") or gets revived!
 */
export default function DownedOverlay({ event }: DownedOverlayProps) {
  if (!event) return null;

  const isDowned = event.status === "downed";

  return (
    <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center overflow-hidden bg-transparent">
      {/* Subtle radial edge vignette pulse (never blocks map clicks) */}
      <div
        className="animate-downed-vignette pointer-events-none fixed inset-0"
        style={{
          background: isDowned
            ? "radial-gradient(circle at center, transparent 35%, rgba(158, 27, 27, 0.52) 100%)"
            : "radial-gradient(circle at center, transparent 40%, rgba(217, 164, 65, 0.35) 100%)",
        }}
      />

      {/* Center cinematic banner */}
      <div
        key={event.id}
        className={[
          "animate-downed-banner relative flex max-w-md flex-col items-center gap-2 rounded-2xl border-2 px-8 py-5 text-center shadow-2xl backdrop-blur-md",
          isDowned
            ? "border-[#C82828] bg-[#120E0D]/92"
            : "border-[#D9A441] bg-[#120E0D]/92",
        ].join(" ")}
      >
        <div
          className={[
            "flex h-14 w-14 items-center justify-center rounded-full border-2 shadow-lg",
            isDowned
              ? "animate-pulse border-[#FCA5A5] bg-[#9E1B1B]/60 text-[#FCA5A5]"
              : "border-[#FACC15] bg-[#D9A441]/25 text-[#FACC15]",
          ].join(" ")}
        >
          {event.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={event.imageUrl}
              alt=""
              className={[
                "h-12 w-12 rounded-full object-cover",
                isDowned ? "grayscale contrast-125" : "",
              ].join(" ")}
            />
          ) : isDowned ? (
            <Skull className="h-8 w-8" />
          ) : (
            <Heart className="h-8 w-8 fill-current" />
          )}
        </div>

        <p
          className={[
            "font-display text-xs font-bold tracking-[0.26em] uppercase",
            isDowned ? "text-[#FCA5A5]" : "text-[#FACC15]",
          ].join(" ")}
        >
          {isDowned ? "0 HP · Character Downed!" : "Back in the Fight!"}
        </p>

        <h2 className="font-display text-2xl font-bold text-[#F5ECD7] sm:text-3xl">
          {event.characterName}
        </h2>

        <p className="text-xs text-[#B5A48B]">
          {isDowned
            ? "Unconscious — Death Saving Throws begin!"
            : "Stabilized & returned to consciousness!"}
        </p>
      </div>
    </div>
  );
}
