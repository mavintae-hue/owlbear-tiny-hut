"use client";

import dynamic from "next/dynamic";

const VfxClient = dynamic(() => import("@/components/VfxClient"), {
  ssr: false,
});

export default function VfxPage() {
  return <VfxClient />;
}
