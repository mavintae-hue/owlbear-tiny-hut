import type { Metadata } from "next";
import { Cinzel, Inter } from "next/font/google";
import "./globals.css";

const cinzel = Cinzel({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["600", "700"],
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Evil DM's Tiny Hut — Owlbear Rodeo Dice & Presets",
  description:
    "Multi-dice D&D presets, damage-type breakdowns, PDF character sheet roller, and transparent 3D battlemap dice for Owlbear Rodeo.",
  icons: {
    icon: "/icon.svg",
  },
};

/**
 * Buffers Owlbear Rodeo's initial OBR_READY postMessage before React hydration
 * so /, /background, and /arena never miss the handshake.
 */
const EARLY_OBR_BUFFER_SCRIPT = `
(function() {
  if (typeof window === "undefined") return;
  window.addEventListener("message", function(ev) {
    if (!ev || !ev.data || ev.data.id !== "OBR_READY") return;
    var origin = typeof ev.origin === "string" ? ev.origin : "";
    var isTrusted =
      origin === window.location.origin ||
      /^https:\\/\\/([a-z0-9-]+\\.)?owlbear\\.rodeo$/i.test(origin);
    if (!isTrusted) return;
    window.__tinyHutEarlyObrReady = { data: ev.data, origin: ev.origin };
  });
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${cinzel.variable} ${inter.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: EARLY_OBR_BUFFER_SCRIPT }} />
      </head>
      <body className="antialiased selection:bg-[var(--vtt-brass)]/30 selection:text-[var(--vtt-ivory)]">
        {children}
      </body>
    </html>
  );
}
