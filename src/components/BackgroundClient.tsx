"use client";

import { useEffect } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
  PLAYER_LAST_ROLL_META_KEY,
  ROLL_BROADCAST_CHANNEL,
  ROLL_LANDED_CHANNEL,
  SECRET_ROLL_CHANNEL,
  TOKEN_CONTEXT_MENU_ID,
} from "@/lib/constants";
import {
  claimRollDisplayLock,
  closeArenaModalInObr,
  formatNotificationText,
  openArenaModalInObr,
  persistRollToObrRoomLog,
  waitForObrReady,
} from "@/lib/obrSync";
import { loadSettings } from "@/lib/storage";
import { RollPayload } from "@/lib/types";

/**
 * Persistent Owlbear Rodeo background listener (manifest.json -> background_url).
 * 1. Listens on BOTH OBR.broadcast AND OBR.party.onChange so the DM NEVER misses a player's roll.
 * 2. Opens transparent full-screen click-through 3D dice modal (/arena).
 * 3. Waits for ROLL_LANDED_CHANNEL (dice stopped bouncing!) before showing the Owlbear notification
 *    and closing the 3D arena 3.4s later for maximum tabletop suspense.
 * 4. Registers the native Character Token Context Menu embed (/token-vitals) for 2-way HP/TempHP/AC editing.
 */
export default function BackgroundClient() {
  useEffect(() => {
    let unsubPublic: (() => void) | null = null;
    let unsubSecret: (() => void) | null = null;
    let unsubParty: (() => void) | null = null;
    let unsubLanded: (() => void) | null = null;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackNotifTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const seenRollIds = new Set<string>();
    const notifiedRollIds = new Set<string>();
    const pendingNotifPayloads = new Map<string, RollPayload>();

    const showPostLandNotification = async (payload: RollPayload) => {
      if (payload.isSecret || notifiedRollIds.has(payload.id)) return;
      notifiedRollIds.add(payload.id);
      pendingNotifPayloads.delete(payload.id);
      try {
        await OBR.notification.show(
          formatNotificationText(payload),
          payload.isNat20 ? "SUCCESS" : payload.isNat1 ? "ERROR" : "INFO"
        );
      } catch {
        // ignore
      }
    };

    const start = async () => {
      const ready = await waitForObrReady(5000);
      if (!ready || cancelled) return;

      const myRole = await OBR.player.getRole();
      const isGm = myRole === "GM";

      // Register native inline HP / Temp HP / AC adjuster on Character map tokens
      try {
        await OBR.contextMenu.create({
          id: TOKEN_CONTEXT_MENU_ID,
          icons: [
            {
              icon: "/icon.svg",
              label: "Tiny Hut HP & AC",
              filter: {
                every: [{ key: "layer", value: "CHARACTER" }],
                max: 1,
              },
            },
          ],
          embed: {
            url: "/token-vitals",
            height: 118,
          },
        });
      } catch {
        // Non-fatal if context menu already exists
      }

      const handleRoll = async (payload: RollPayload | undefined, isSecret: boolean) => {
        if (!payload?.id || seenRollIds.has(payload.id)) return;
        if (Date.now() - payload.timestamp > 12_000) {
          seenRollIds.add(payload.id);
          return;
        }
        seenRollIds.add(payload.id);

        // GM persists every public player roll to room metadata so DM Roll Log never misses a roll
        if (isGm && !isSecret && !payload.isSecret) {
          void persistRollToObrRoomLog(payload);
        }

        const settings = loadSettings();
        if (settings.enable3D) {
          pendingNotifPayloads.set(payload.id, payload);
          if (claimRollDisplayLock(payload.id)) {
            await openArenaModalInObr(payload);
          }

          // Safety fallback in case /arena never fires landed within 5.5s
          if (fallbackNotifTimer) clearTimeout(fallbackNotifTimer);
          fallbackNotifTimer = setTimeout(() => {
            const p = pendingNotifPayloads.get(payload.id);
            if (p) void showPostLandNotification(p);
          }, 5500);

          if (closeTimer) clearTimeout(closeTimer);
          closeTimer = setTimeout(() => {
            void closeArenaModalInObr();
          }, 8500);
        } else {
          // Even in Instant mode, add a brief 750ms suspense beat before notifying
          setTimeout(() => {
            void showPostLandNotification(payload);
          }, 750);
        }
      };

      // Primary: real-time broadcast
      unsubPublic = OBR.broadcast.onMessage(ROLL_BROADCAST_CHANNEL, (ev) => {
        void handleRoll(ev.data as RollPayload | undefined, false);
      });

      // Secret local roll (GM private)
      unsubSecret = OBR.broadcast.onMessage(SECRET_ROLL_CHANNEL, (ev) => {
        void handleRoll(ev.data as RollPayload | undefined, true);
      });

      // Redundant backup: watch every party member's player metadata for last_roll
      unsubParty = OBR.party.onChange((partyPlayers) => {
        for (const p of partyPlayers) {
          const lastRoll = (p.metadata as Record<string, unknown> | undefined)?.[
            PLAYER_LAST_ROLL_META_KEY
          ] as RollPayload | undefined;
          if (lastRoll && !lastRoll.isSecret) {
            void handleRoll(lastRoll, false);
          }
        }
      });

      // Fired by /arena the exact millisecond the 3D dice stop bouncing!
      unsubLanded = OBR.broadcast.onMessage(ROLL_LANDED_CHANNEL, (ev) => {
        const landed = ev.data as RollPayload | undefined;
        if (!landed?.id) return;
        void showPostLandNotification(landed);
        // Keep the settled 3D dice + result pill visible for 3.4s AFTER landing, then close cleanly
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          void closeArenaModalInObr();
        }, 3400);
      });
    };

    void start();

    return () => {
      cancelled = true;
      if (closeTimer) clearTimeout(closeTimer);
      if (fallbackNotifTimer) clearTimeout(fallbackNotifTimer);
      unsubPublic?.();
      unsubSecret?.();
      unsubParty?.();
      unsubLanded?.();
    };
  }, []);

  return null;
}
