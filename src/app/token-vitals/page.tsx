"use client";

import dynamic from "next/dynamic";

const TokenVitalsEmbed = dynamic(() => import("@/components/TokenVitalsEmbed"), {
  ssr: false,
});

export default function TokenVitalsPage() {
  return <TokenVitalsEmbed />;
}
