"use client";

import dynamic from "next/dynamic";

const DownedClient = dynamic(() => import("@/components/DownedClient"), {
  ssr: false,
});

export default function DownedPage() {
  return <DownedClient />;
}
