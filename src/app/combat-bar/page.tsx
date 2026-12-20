"use client";

import dynamic from "next/dynamic";

const CombatInitiativeBar = dynamic(() => import("@/components/CombatInitiativeBar"), {
  ssr: false,
});

export default function CombatBarPage() {
  return <CombatInitiativeBar />;
}
