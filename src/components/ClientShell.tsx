"use client";

import dynamic from "next/dynamic";

const TinyHutApp = dynamic(() => import("./TinyHutApp"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen items-center justify-center bg-[#0F1117] text-sm text-[#939CAE]">
      Warming up the Tiny Hut forge…
    </div>
  ),
});

export default function ClientShell() {
  return <TinyHutApp />;
}
