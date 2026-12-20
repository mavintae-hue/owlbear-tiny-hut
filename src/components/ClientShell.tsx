"use client";

import dynamic from "next/dynamic";

const TinyHutApp = dynamic(() => import("./TinyHutApp"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-[#120E0D] text-sm text-[#B5A48B]">
      Warming up the Tiny Hut forge…
    </div>
  ),
});

export default function ClientShell() {
  return <TinyHutApp />;
}
