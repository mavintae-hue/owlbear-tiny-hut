"use client";

import { useEffect } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
  COMBAT_BROADCAST_CHANNEL,
  DOWNED_BROADCAST_CHANNEL,
  PLAYER_LAST_ROLL_META_KEY,
  ROLL_BROADCAST_CHANNEL,
  ROLL_LANDED_CHANNEL,
  SECRET_ROLL_CHANNEL,
  TOKEN_CONTEXT_MENU_ID,
  TRAP_BROADCAST_CHANNEL,
} from "@/lib/constants";
import {
  closeCombatPopoversInObr,
  openCombatPopoversInObr,
  saveLocalCombatState,
} from "@/lib/combatSync";
import { openTrapModalInObr, saveLocalTrap, TrapEvent } from "@/lib/trapSync";
import {
  claimRollDisplayLock,
  closeArenaModalInObr,
  closeDownedModalInObr,
  formatNotificationText,
  openArenaModalInObr,
  openDownedModalInObr,
  persistRollToObrRoomLog,
  waitForObrReady,
} from "@/lib/obrSync";
import { loadSettings } from "@/lib/storage";
import { CombatState, DownedEvent, RollPayload } from "@/lib/types";

/**
 * Persistent Owlbear Rodeo background listener (manifest.json -> background_url).
 * Clock-skew-proof: snapshots existing party roll IDs at startup, then handles EVERY new
 * roll ID from either OBR.broadcast OR OBR.party.onChange regardless of system clock differences.
 */
export default function BackgroundClient() {
  useEffect(() => {
    let unsubPublic: (() => void) | null = null;
    let unsubSecret: (() => void) | null = null;
    let unsubParty: (() => void) | null = null;
    let unsubLanded: (() => void) | null = null;
    let unsubDowned: (() => void) | null = null;
    let unsubCombat: (() => void) | null = null;
    let unsubTrap: (() => void) | null = null;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    let downedCloseTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackNotifTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const seenRollIds = new Set<string>();
    const seenDownedIds = new Set<string>();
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

      const [myRole, initialParty] = await Promise.all([
        OBR.player.getRole(),
        OBR.party.getPlayers().catch(() => []),
      ]);
      const isGm = myRole === "GM";

      // Seed only pre-existing roll IDs on room join so historical rolls don't replay,
      // while EVERY subsequent roll triggers regardless of computer clock skew!
      for (const p of initialParty) {
        const existingLast = (p.metadata as Record<string, unknown> | undefined)?.[
          PLAYER_LAST_ROLL_META_KEY
        ] as RollPayload | undefined;
        if (existingLast?.id) seenRollIds.add(existingLast.id);
      }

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
            height: 152,
          },
        });
      } catch {
        // ignore
      }

      const handleRoll = async (payload: RollPayload | undefined, isSecret: boolean) => {
        if (!payload?.id || seenRollIds.has(payload.id)) return;
        seenRollIds.add(payload.id);

        // GM persists every public player roll to room metadata
        if (isGm && !isSecret && !payload.isSecret) {
          void persistRollToObrRoomLog(payload);
        }

        const settings = loadSettings();
        if (settings.enable3D) {
          pendingNotifPayloads.set(payload.id, payload);
          if (claimRollDisplayLock(payload.id)) {
            await openArenaModalInObr(payload);
          }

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
          setTimeout(() => {
            void showPostLandNotification(payload);
          }, 750);
        }
      };

      unsubPublic = OBR.broadcast.onMessage(ROLL_BROADCAST_CHANNEL, (ev) => {
        void handleRoll(ev.data as RollPayload | undefined, false);
      });

      unsubSecret = OBR.broadcast.onMessage(SECRET_ROLL_CHANNEL, (ev) => {
        void handleRoll(ev.data as RollPayload | undefined, true);
      });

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

      unsubLanded = OBR.broadcast.onMessage(ROLL_LANDED_CHANNEL, (ev) => {
        const landed = ev.data as RollPayload | undefined;
        if (!landed?.id) return;
        void showPostLandNotification(landed);
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          void closeArenaModalInObr();
        }, 3400);
      });

      // Room-wide DOWNED (0 HP) / REVIVED dramatic overlay!
      unsubDowned = OBR.broadcast.onMessage(DOWNED_BROADCAST_CHANNEL, (ev) => {
        const evt = ev.data as DownedEvent | undefined;
        if (!evt?.id || seenDownedIds.has(evt.id)) return;
        seenDownedIds.add(evt.id);

        void openDownedModalInObr(evt);
        try {
          void OBR.notification.show(
            evt.status === "downed"
              ? `${evt.characterName} dropped to 0 HP — Making Death Saves!`
              : `${evt.characterName} is back in the fight!`,
            evt.status === "downed" ? "ERROR" : "SUCCESS"
          );
        } catch {
          // ignore
        }

        if (downedCloseTimer) clearTimeout(downedCloseTimer);
        downedCloseTimer = setTimeout(() => {
          void closeDownedModalInObr();
        }, 4200);
      });

      // Combat Mode trigger: open/close BG3 Initiative Bar + Bottom Hotbar Dock for everyone
      unsubCombat = OBR.broadcast.onMessage(COMBAT_BROADCAST_CHANNEL, (ev) => {
        const cState = ev.data as CombatState | undefined;
        if (!cState) return;
        saveLocalCombatState(cState);
        if (cState.active) {
          void openCombatPopoversInObr();
        } else {
          void closeCombatPopoversInObr();
        }
      });

      // Darkest Dungeon Trap Freeze-Frame + Spectator Minigame
      unsubTrap = OBR.broadcast.onMessage(TRAP_BROADCAST_CHANNEL, (ev) => {
        const tEvt = ev.data as TrapEvent | undefined;
        if (!tEvt?.id) return;
        saveLocalTrap(tEvt);
        if (tEvt.phase === "active") {
          void openTrapModalInObr(tEvt);
        }
      });
    };

    void start();

    return () => {
      cancelled = true;
      if (closeTimer) clearTimeout(closeTimer);
      if (downedCloseTimer) clearTimeout(downedCloseTimer);
      if (fallbackNotifTimer) clearTimeout(fallbackNotifTimer);
      unsubPublic?.();
      unsubSecret?.();
      unsubParty?.();
      unsubLanded?.();
      unsubDowned?.();
      unsubCombat?.();
      unsubTrap?.();
    };
  }, []);

  return null;
}
