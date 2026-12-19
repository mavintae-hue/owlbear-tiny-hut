"use client";

import dynamic from "next/dynamic";

const BackgroundClient = dynamic(() => import("@/components/BackgroundClient"), {
  ssr: false,
});

export default function BackgroundPage() {
  return <BackgroundClient />;
}
