"use client";

import React, { useEffect, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import DiceArenaView from "./DiceArenaView";
import { ARENA_ROLL_CHANNEL } from "@/lib/constants";
import { decodePayloadFromUrl, waitForObrReady } from "@/lib/obrSync";
import { RollPayload } from "@/lib/types";

export default function ArenaClient() {
  const [payload, setPayload] = useState<RollPayload | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("p");
    return raw ? decodePayloadFromUrl(raw) : null;
  });

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;

    const connect = async () => {
      const ready = await waitForObrReady(3000);
      if (!ready || cancelled) return;

      unsub = OBR.broadcast.onMessage(ARENA_ROLL_CHANNEL, (ev) => {
        const next = ev.data as RollPayload | undefined;
        if (next?.id) {
          setPayload(next);
        }
      });
    };

    void connect();
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  return <DiceArenaView payload={payload} />;
}
