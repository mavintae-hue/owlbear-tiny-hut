"use client";

import { useEffect } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { ROLL_BROADCAST_CHANNEL, SECRET_ROLL_CHANNEL } from "@/lib/constants";
import {
  closeArenaModalInObr,
  openArenaModalInObr,
  waitForObrReady,
} from "@/lib/obrSync";
import { loadSettings } from "@/lib/storage";
import { RollPayload } from "@/lib/types";

function formatNotificationText(p: RollPayload): string {
  if (p.hitResult && p.damageTotal !== undefined) {
    return `${p.playerName} — ${p.actionName}: Hit ${p.hitResult.total}, Dmg ${p.damageTotal}`;
  }
  if (p.isNat20) {
    return `NAT 20! ${p.playerName} rolled ${p.grandTotal} on ${p.actionName}`;
  }
  if (p.isNat1) {
    return `NAT 1! ${p.playerName} rolled ${p.grandTotal} on ${p.actionName}`;
  }
  return `${p.playerName} rolled ${p.grandTotal} (${p.actionName})`;
}

export default function BackgroundClient() {
  useEffect(() => {
    let unsubPublic: (() => void) | null = null;
    let unsubSecret: (() => void) | null = null;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const handleRoll = async (payload: RollPayload | undefined, isSecret: boolean) => {
      if (!payload?.id) return;

      const settings = loadSettings();
      if (settings.enable3D) {
        await openArenaModalInObr(payload);
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          void closeArenaModalInObr();
        }, 5600);
      }

      if (!isSecret) {
        try {
          await OBR.notification.show(
            formatNotificationText(payload),
            payload.isNat20 ? "SUCCESS" : payload.isNat1 ? "ERROR" : "INFO"
          );
        } catch {
          // ignore
        }
      }
    };

    const start = async () => {
      const ready = await waitForObrReady(5000);
      if (!ready || cancelled) return;

      unsubPublic = OBR.broadcast.onMessage(ROLL_BROADCAST_CHANNEL, (ev) => {
        void handleRoll(ev.data as RollPayload | undefined, false);
      });

      unsubSecret = OBR.broadcast.onMessage(SECRET_ROLL_CHANNEL, (ev) => {
        void handleRoll(ev.data as RollPayload | undefined, true);
      });
    };

    void start();

    return () => {
      cancelled = true;
      if (closeTimer) clearTimeout(closeTimer);
      unsubPublic?.();
      unsubSecret?.();
    };
  }, []);

  return null;
}
