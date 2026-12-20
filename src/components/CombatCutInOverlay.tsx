"use client";

import React, { useEffect, useState } from "react";
import { decodeJsonFromUrl } from "@/lib/obrSync";
import { loadSavedBanner, loadSavedPortrait } from "@/lib/imageUtils";
import { playInitiativeSound } from "@/lib/sfx";

export interface CombatCutInPayload {
  id: string;
  characterName: string;
  imageUrl?: string;
  subtitle?: string;
}

interface CombatCutInOverlayProps {
  payload?: CombatCutInPayload | null;
}

/**
 * Persona 5 / Guilty Gear style narrow horizontal RPG ultimate skill cut-in banner.
 * Extreme close-up on the character's fierce glowing eyes, vibrant cel-shaded speed lines,
 * energy sparks, dramatic angled composition, and bold black borders.
 */
export default function CombatCutInOverlay({ payload: propPayload }: CombatCutInOverlayProps) {
  const [data] = useState<CombatCutInPayload | null>(() => {
    if (propPayload) return propPayload;
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("c");
    if (raw) {
      const decoded = decodeJsonFromUrl<CombatCutInPayload>(raw);
      if (decoded) return decoded;
    }
    return {
      id: "combat-start",
      characterName: "PARTY AMBUSH",
      subtitle: "ROLL FOR INITIATIVE",
    };
  });

  useEffect(() => {
    if (data) {
      playInitiativeSound();
    }
  }, [data]);

  if (!data) return null;

  const localPortrait = typeof window !== "undefined" ? loadSavedPortrait() : null;
  const localBanner = typeof window !== "undefined" ? loadSavedBanner() : null;
  const artUrl = data.imageUrl || localBanner || localPortrait || null;
  const isWideBanner = Boolean(!data.imageUrl && localBanner);

  return (
    <div className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center overflow-hidden bg-transparent select-none">
      {/* Dramatic Angled Narrow Horizontal Cut-In Strip */}
      <div
        key={data.id}
        className="animate-anime-cutin relative w-[112vw] max-w-none"
      >
        {/* Top Electric Gold & Crimson Cel-Shaded Accent Slash */}
        <div className="h-2.5 w-full border-y-[3px] border-black bg-[#FACC15]" />

        {/* Main Narrow Horizontal Cut-In Bar */}
        <div
          className="relative flex h-[142px] w-full items-center justify-center overflow-hidden border-y-[6px] border-black sm:h-[164px]"
          style={{
            background:
              "linear-gradient(100deg, #09090B 0%, #9E1B1B 24%, #DC2626 52%, #18181B 82%, #09090B 100%)",
            boxShadow: "0 14px 0 #000000, 0 -10px 0 #000000",
          }}
        >
          {/* Vibrant Cel-Shaded Speed Lines & Energy Sparks (SVG) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 1400 180"
            preserveAspectRatio="none"
            className="animate-anime-speed absolute inset-0 h-full w-[125%] opacity-90"
          >
            {/* High-speed horizontal action streaks */}
            <polygon points="0,12 1400,2 1400,16 0,24" fill="#000000" opacity="0.55" />
            <polygon points="80,36 1400,28 1400,34 80,44" fill="#FACC15" opacity="0.9" />
            <polygon points="0,58 1400,52 1400,66 0,70" fill="#FFFFFF" opacity="0.22" />
            <polygon points="140,86 1400,82 1400,90 140,94" fill="#000000" opacity="0.7" />
            <polygon points="0,118 1400,110 1400,117 0,126" fill="#FACC15" opacity="0.85" />
            <polygon points="60,146 1400,138 1400,152 60,158" fill="#000000" opacity="0.65" />
            <polygon points="0,164 1400,160 1400,170 0,172" fill="#FFFFFF" opacity="0.35" />

            {/* Jagged Guilty Gear / Persona 5 lightning sparks */}
            <polygon
              points="180,30 265,52 240,66 340,96 225,84 248,68 165,42"
              fill="#FACC15"
              stroke="#000000"
              strokeWidth="3"
            />
            <polygon
              points="1080,140 1190,104 1165,92 1275,54 1148,74 1172,90 1055,126"
              fill="#FEF08A"
              stroke="#000000"
              strokeWidth="3"
            />
            <polygon
              points="760,20 820,40 802,48 860,64 786,54 804,44 745,26"
              fill="#FFFFFF"
              stroke="#000000"
              strokeWidth="2.5"
            />
          </svg>

          {/* Diagonal Black Comic Gutter Panel */}
          <div className="relative z-10 flex h-full w-full max-w-5xl items-center justify-between gap-4 px-6 sm:px-12">
            {/* Extreme Close-Up Eye Portrait Frame (Sharp Cel-Shaded Angled Cutout) */}
            <div
              className="relative h-[126px] w-[260px] shrink-0 overflow-hidden border-[5px] border-black bg-[#09090B] sm:h-[144px] sm:w-[340px]"
              style={{
                clipPath: "polygon(6% 0%, 100% 0%, 94% 100%, 0% 100%)",
                boxShadow: "8px 8px 0 #000000",
              }}
            >
              {artUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={artUrl}
                  alt={data.characterName}
                  className={[
                    "h-full w-full object-cover",
                    isWideBanner
                      ? "scale-110 object-center"
                      : "scale-[2.25] object-[50%_24%]",
                  ].join(" ")}
                  style={{
                    filter: "contrast(1.32) saturate(1.35) brightness(1.06)",
                  }}
                />
              ) : (
                /* Fierce Cel-Shaded Anime Glowing Eyes Silhouette Fallback */
                <svg
                  viewBox="0 0 340 144"
                  className="h-full w-full bg-[#120E0D]"
                  aria-hidden="true"
                >
                  <polygon points="0,0 340,0 340,144 0,144" fill="#181214" />
                  <polygon points="0,18 340,0 340,46 0,68" fill="#000000" />
                  {/* Fierce angled glowing eyes */}
                  <polygon
                    points="64,62 146,78 134,94 76,84"
                    fill="#FACC15"
                    stroke="#000000"
                    strokeWidth="4"
                  />
                  <polygon
                    points="276,58 194,78 206,94 264,82"
                    fill="#FACC15"
                    stroke="#000000"
                    strokeWidth="4"
                  />
                  <circle cx="112" cy="80" r="6" fill="#FFFFFF" />
                  <circle cx="228" cy="79" r="6" fill="#FFFFFF" />
                </svg>
              )}

              {/* Cel-Shaded Eye-Glow Energy Slash Overlay */}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "linear-gradient(115deg, rgba(0,0,0,0.45) 0%, transparent 32%, rgba(250,204,21,0.22) 52%, transparent 72%, rgba(0,0,0,0.6) 100%)",
                }}
              />
              {/* Sharp 4-Point Anime Eye-Glint Flare */}
              <svg
                aria-hidden="true"
                viewBox="0 0 100 100"
                className="pointer-events-none absolute top-4 right-10 h-14 w-14 drop-shadow-[0_0_8px_#FACC15]"
              >
                <polygon
                  points="50,2 56,44 98,50 56,56 50,98 44,56 2,50 44,44"
                  fill="#FEF08A"
                  stroke="#000000"
                  strokeWidth="2.5"
                />
              </svg>
            </div>

            {/* Bold Persona 5 / Guilty Gear Angled Callout Typography */}
            <div className="flex min-w-0 flex-1 flex-col items-start justify-center -skew-x-12">
              <span
                className="inline-block border-[3px] border-black bg-[#FACC15] px-3 py-0.5 text-xs font-black uppercase tracking-[0.22em] text-black"
                style={{ boxShadow: "4px 4px 0 #000000" }}
              >
                {data.subtitle || "ROLL FOR INITIATIVE"}
              </span>

              <h2
                className="font-display mt-1 text-3xl font-black uppercase italic leading-none tracking-wider text-white sm:text-5xl"
                style={{
                  WebkitTextStroke: "2.5px #000000",
                  textShadow: "5px 5px 0 #000000, -2px -2px 0 #000000",
                }}
              >
                BATTLE START!
              </h2>

              <div
                className="mt-1.5 inline-block max-w-full truncate border-[3px] border-black bg-black px-3 py-0.5 text-xs font-extrabold uppercase tracking-[0.18em] text-[#FACC15] sm:text-sm"
                style={{ boxShadow: "4px 4px 0 #DC2626" }}
              >
                {data.characterName}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Bold Black & Crimson Speed Edge */}
        <div className="h-2 w-full border-b-[3px] border-black bg-[#DC2626]" />
      </div>
    </div>
  );
}
