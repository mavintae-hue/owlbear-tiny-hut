"use client";

import dynamic from "next/dynamic";

const TrapMinigame = dynamic(() => import("@/components/TrapMinigame"), {
  ssr: false,
});

export default function TrapPage() {
  return <TrapMinigame />;
}
