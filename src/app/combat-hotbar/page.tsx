"use client";

import dynamic from "next/dynamic";

const CombatHotbarDock = dynamic(() => import("@/components/CombatHotbarDock"), {
  ssr: false,
});

export default function CombatHotbarPage() {
  return <CombatHotbarDock />;
}
