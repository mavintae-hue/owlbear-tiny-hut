"use client";

import dynamic from "next/dynamic";

const RollLogPopup = dynamic(() => import("@/components/RollLogPopup"), {
  ssr: false,
});

export default function RollLogPage() {
  return <RollLogPopup />;
}
