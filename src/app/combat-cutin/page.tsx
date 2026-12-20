"use client";

import dynamic from "next/dynamic";

const CombatCutInOverlay = dynamic(
  () => import("@/components/CombatCutInOverlay"),
  { ssr: false }
);

export default function CombatCutInPage() {
  return <CombatCutInOverlay />;
}
