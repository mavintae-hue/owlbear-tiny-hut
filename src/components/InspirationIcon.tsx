"use client";

import React, { useId } from "react";

interface InspirationIconProps {
  active: boolean;
  className?: string;
}

/**
 * Ornate D&D Heroic Inspiration Sunburst & D20 Emblem.
 * Glows in burnished dragon gold when active; rests like engraved dark bronze when spent.
 */
export default function InspirationIcon({
  active,
  className = "h-5 w-5",
}: InspirationIconProps) {
  const gradId = useId();

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={[className, active ? "animate-inspiration-glow" : "opacity-65"].join(" ")}
    >
      {/* 8-point radiant starburst */}
      <path
        d="M32 3L37 19L53 11L45 27L61 32L45 37L53 53L37 45L32 61L27 45L11 53L19 37L3 32L19 27L11 11L27 19L32 3Z"
        fill={active ? `url(#${gradId})` : "#261E1A"}
        stroke={active ? "#FEF08A" : "#7A654F"}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Inner faceted d20 diamond */}
      <polygon
        points="32,14 47,23 47,41 32,50 17,41 17,23"
        fill={active ? "#1C1209" : "#120E0D"}
        stroke={active ? "#FACC15" : "#6B523E"}
        strokeWidth="2.2"
      />
      <polygon
        points="32,18 42,38 22,38"
        fill={active ? "#D9A441" : "none"}
        fillOpacity={active ? "0.28" : "0"}
        stroke={active ? "#FEF08A" : "#8A735A"}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Bright center spark */}
      <circle
        cx="32"
        cy="31"
        r="3.2"
        fill={active ? "#FEF9C3" : "#6B523E"}
      />
      <defs>
        <linearGradient
          id={gradId}
          x1="8"
          y1="8"
          x2="56"
          y2="56"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="50%" stopColor="#D9A441" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
      </defs>
    </svg>
  );
}
