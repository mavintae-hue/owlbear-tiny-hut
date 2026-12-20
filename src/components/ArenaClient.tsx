"use client";

import React, { useCallback, useEffect, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import DiceArenaView from "./DiceArenaView";
import { ARENA_ROLL_CHANNEL, ROLL_LANDED_CHANNEL } from "@/lib/constants";
import { decodePayloadFromUrl, waitForObrReady } from "@/lib/obrSync";
import { RollPayload } from "@/lib/types";

export default function ArenaClient() {
  const [payload, setPayload] = useState<RollPayload | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("p");
    return raw ? decodePayloadFromUrl(raw) : null;
  });
  const [localPlayerId, setLocalPlayerId] = useState<string | undefined>(undefined);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;

    const connect = async () => {
      const ready = await waitForObrReady(3000);
      if (!ready || cancelled) return;

      try {
        const pid = await OBR.player.getId();
        if (!cancelled) setLocalPlayerId(pid);
      } catch {
        // ignore
      }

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

  const handleRollLanded = useCallback((landedPayload: RollPayload) => {
    // Notify local /background and popover the exact millisecond the 3D dice stop!
    void OBR.broadcast
      .sendMessage(ROLL_LANDED_CHANNEL, landedPayload, { destination: "LOCAL" })
      .catch(() => {
        // ignore if standalone
      });
  }, []);

  return (
    <DiceArenaView
      payload={payload}
      localPlayerId={localPlayerId}
      onRollLanded={handleRollLanded}
    />
  );
}
