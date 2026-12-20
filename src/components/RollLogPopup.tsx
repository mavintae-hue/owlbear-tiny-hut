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

  if (entries.length === 0) return null;

  return (
    <div className="flex h-full w-full flex-col justify-end p-1.5 select-none">
      <div className="flex max-h-full flex-col overflow-hidden rounded-xl border border-[#D9A441]/60 bg-[#120E0D]/95 text-[#F5ECD7] shadow-2xl backdrop-blur-md">
        {/* Compact D&D Grimoire Log Header */}
        <div className="flex items-center justify-between border-b border-[#3E2F25] bg-[#1C1614] px-3 py-1.5">
          <div className="flex items-center gap-1.5 font-display text-[11px] font-bold tracking-wider text-[#D9A441]">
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
            className="cursor-pointer rounded p-0.5 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#F5ECD7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Scrollable Latest Rolls */}
        <div className="flex flex-col gap-1.5 overflow-y-auto p-2">
          {entries.map((roll) => (
            <div
              key={roll.id}
              className={[
                "rounded-lg border px-2.5 py-1.5 text-xs tabular-nums",
                roll.isSecret
                  ? "border-[#7C3AED]/70 bg-[#7C3AED]/15"
                  : roll.isNat20
                  ? "border-[#D9A441] bg-[#D9A441]/15"
                  : roll.isNat1
                  ? "border-[#C82828] bg-[#9E1B1B]/25"
                  : "border-[#3E2F25] bg-[#1C1614]/90",
              ].join(" ")}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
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
                      <span className="rounded bg-[#D9A441]/20 px-1.5 py-0.5 text-[11px] font-bold text-[#D9A441]">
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
                          ? "text-[#FACC15]"
                          : roll.isNat1
                          ? "text-[#FCA5A5]"
                          : "text-[#D9A441]",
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
                        className="rounded px-1.5 py-0.5 font-semibold"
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
          ))}
        </div>
      </div>
    </div>
  );
}
