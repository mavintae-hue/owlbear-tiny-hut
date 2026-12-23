"use client";

import React, { useEffect, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { ScrollText, X } from "lucide-react";
import {
  DAMAGE_TYPE_META,
  ROLL_LOG_BROADCAST_CHANNEL,
  ROLL_LOG_POPOVER_ID,
} from "@/lib/constants";
import { formatSigned } from "@/lib/diceEngine";
import {
  decodePayloadFromUrl,
  pushPopupRollLogHistory,
  readPopupRollLogHistory,
  waitForObrReady,
} from "@/lib/obrSync";
import { subscribeObrTheme } from "@/lib/obrTheme";
import { RollPayload } from "@/lib/types";

export default function RollLogPopup() {
  const [entries, setEntries] = useState<RollPayload[]>(() => {
    if (typeof window === "undefined") return [];
    const stored = readPopupRollLogHistory();
    const raw = new URLSearchParams(window.location.search).get("p");
    const initial = raw ? decodePayloadFromUrl(raw) : null;
    if (initial) {
      return pushPopupRollLogHistory(initial);
    }
    return stored;
  });
  const autoCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleAutoClose = () => {
    if (autoCloseRef.current) clearTimeout(autoCloseRef.current);
    autoCloseRef.current = setTimeout(() => {
      if (OBR.isAvailable && OBR.isReady) {
        void OBR.popover.close(ROLL_LOG_POPOVER_ID).catch(() => {});
      }
    }, 10500);
  };

  useEffect(() => {
    return subscribeObrTheme();
  }, []);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;

    scheduleAutoClose();

    const connect = async () => {
      const ready = await waitForObrReady(3000);
      if (!ready || cancelled) return;

      unsub = OBR.broadcast.onMessage(ROLL_LOG_BROADCAST_CHANNEL, (ev) => {
        const next = ev.data as RollPayload | undefined;
        if (!next?.id) return;
        const merged = pushPopupRollLogHistory(next);
        setEntries(merged);
        scheduleAutoClose();
      });
    };

    void connect();
    return () => {
      cancelled = true;
      if (autoCloseRef.current) clearTimeout(autoCloseRef.current);
      unsub?.();
    };
  }, []);

  return (
    <div className="obr-theme-root flex h-full w-full flex-col justify-end p-1.5 select-none">
      <div className="flex max-h-full flex-col overflow-hidden rounded-[2px] border border-[var(--vtt-brass)]/70 bg-[var(--vtt-slate)]/96 text-[var(--vtt-ivory)] shadow-2xl">
        {/* Compact VTT Roll Log Header */}
        <div className="flex items-center justify-between border-b border-[var(--vtt-border)] bg-[var(--vtt-surface)] px-3 py-1.5">
          <div className="flex items-center gap-1.5 font-display text-[11px] font-bold tracking-wider uppercase text-[var(--vtt-brass-hi)]">
            <ScrollText className="h-3.5 w-3.5" />
            <span>Roll Log</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (OBR.isAvailable && OBR.isReady) {
                void OBR.popover.close(ROLL_LOG_POPOVER_ID).catch(() => {});
              } else {
                setEntries([]);
              }
            }}
            aria-label="Close roll log"
            className="cursor-pointer rounded-[2px] p-0.5 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#F5ECD7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Scrollable Latest Rolls (dark empty fallback prevents blank white iframe) */}
        <div className="flex flex-col gap-1.5 overflow-y-auto p-2">
          {entries.length === 0 ? (
            <div className="rounded-[2px] border border-[#3E2F25] bg-[#1C1614]/80 px-3 py-4 text-center text-[11px] text-[#B5A48B]">
              Awaiting settled dice rolls…
            </div>
          ) : (
            entries.map((roll) => (
            <div
              key={roll.id}
              className={[
                "rounded-[2px] border px-2.5 py-1.5 text-xs tabular-nums transition-colors duration-200",
                roll.isSecret
                  ? "border-[var(--vtt-bad)]/80 bg-[var(--fvtt-crimson-deep)]/90"
                  : roll.isNat20
                  ? "border-[var(--vtt-brass)] bg-[var(--vtt-brass)]/14"
                  : roll.isNat1
                  ? "border-[var(--vtt-bad)] bg-[var(--vtt-bad)]/20"
                  : "border-[var(--vtt-border)] bg-[var(--vtt-surface)]/95",
              ].join(" ")}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-[1px]"
                    style={{ backgroundColor: roll.playerColor }}
                  />
                  <span className="truncate font-bold text-[#F5ECD7]">
                    {roll.playerName}
                  </span>
                  <span className="truncate text-[11px] text-[#B5A48B]">
                    {roll.actionName}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {roll.hitResult && roll.damageTotal !== undefined ? (
                    <>
                      <span className="rounded-[2px] bg-[#D9A441]/20 px-1.5 py-0.5 text-[11px] font-bold text-[#D9A441]">
                        Hit {roll.hitResult.total}
                      </span>
                      <span className="text-sm font-black text-[#F5ECD7]">
                        {roll.damageTotal}
                      </span>
                    </>
                  ) : (
                    <span
                      className={[
                        "text-sm font-black",
                        roll.isNat20
                          ? "text-[#D9A441]"
                          : roll.isNat1
                          ? "text-[#FCA5A5]"
                          : "text-[#F5ECD7]",
                      ].join(" ")}
                    >
                      {roll.grandTotal}
                    </span>
                  )}
                </div>
              </div>

              {roll.hitResult && (
                <p className="mt-0.5 text-[10px] text-[#B5A48B]">
                  d20 [{roll.hitResult.rawRolls.join(", ")}]
                  {roll.hitResult.modifier !== 0
                    ? ` ${formatSigned(roll.hitResult.modifier)}`
                    : ""}
                  {roll.isNat20 ? " · NAT 20!" : roll.isNat1 ? " · NAT 1!" : ""}
                </p>
              )}

              {roll.damageGroups && roll.damageGroups.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
                  {roll.damageGroups.map((g, i) => {
                    const meta = g.damageType ? DAMAGE_TYPE_META[g.damageType] : null;
                    return (
                      <span
                        key={i}
                        className="rounded-[2px] px-1.5 py-0.5 font-semibold"
                        style={{
                          backgroundColor: meta?.bg ?? "rgba(255,255,255,0.08)",
                          color: meta?.color ?? "#F5ECD7",
                        }}
                      >
                        {g.label} {g.subtotal}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )))}
        </div>
      </div>
    </div>
  );
}
