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
  closeCombatCutInModalInObr,
  closeCombatPopoversInObr,
  openCombatCutInModalInObr,
  openCombatPopoversInObr,
  saveLocalCombatState,
} from "@/lib/combatSync";
import { openTrapModalInObr, saveLocalTrap, TrapEvent } from "@/lib/trapSync";
import {
  claimRollDisplayLock,
  closeArenaModalInObr,
  closeDownedModalInObr,
  openArenaModalInObr,
  openDownedModalInObr,
  openRollLogPopoverInObr,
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
    let cutInCloseTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackLogTimer: ReturnType<typeof setTimeout> | null = null;
    let lastCutInAt = 0;
    let cancelled = false;

    const seenRollIds = new Set<string>();
    const seenDownedIds = new Set<string>();
    const loggedRollIds = new Set<string>();
    const pendingLogPayloads = new Map<string, RollPayload>();

    const showPostLandPopupLog = async (payload: RollPayload) => {
      if (loggedRollIds.has(payload.id)) return;
      loggedRollIds.add(payload.id);
      pendingLogPayloads.delete(payload.id);
      await openRollLogPopoverInObr(payload);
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

      // Remove legacy Tiny Hut HP & AC context menu — Stat Bubbles for D&D handles on-map vitals natively
      try {
        await OBR.contextMenu.remove(TOKEN_CONTEXT_MENU_ID);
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
          pendingLogPayloads.set(payload.id, payload);
          if (claimRollDisplayLock(payload.id)) {
            await openArenaModalInObr(payload);
          }

          if (fallbackLogTimer) clearTimeout(fallbackLogTimer);
          fallbackLogTimer = setTimeout(() => {
            const p = pendingLogPayloads.get(payload.id);
            if (p) void showPostLandPopupLog(p);
          }, 3600);

          if (closeTimer) clearTimeout(closeTimer);
          closeTimer = setTimeout(() => {
            void closeArenaModalInObr();
          }, 6200);
        } else {
          setTimeout(() => {
            void showPostLandPopupLog(payload);
          }, 350);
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
        void showPostLandPopupLog(landed);
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          void closeArenaModalInObr();
        }, 2600);
      });

      // Room-wide DOWNED (0 HP) / REVIVED dramatic overlay (no OBR top toast)
      unsubDowned = OBR.broadcast.onMessage(DOWNED_BROADCAST_CHANNEL, (ev) => {
        const evt = ev.data as DownedEvent | undefined;
        if (!evt?.id || seenDownedIds.has(evt.id)) return;
        seenDownedIds.add(evt.id);

        void openDownedModalInObr(evt);

        if (downedCloseTimer) clearTimeout(downedCloseTimer);
        downedCloseTimer = setTimeout(() => {
          void closeDownedModalInObr();
        }, 4200);
      });

      // Combat Mode trigger: open/close BG3 Top Initiative Bar + Anime Cut-In Banner
      unsubCombat = OBR.broadcast.onMessage(COMBAT_BROADCAST_CHANNEL, (ev) => {
        const cState = ev.data as CombatState | undefined;
        if (!cState) return;
        saveLocalCombatState(cState);
        if (cState.active) {
          void openCombatPopoversInObr();
          if (cState.rollInitBannerAt && cState.rollInitBannerAt !== lastCutInAt) {
            lastCutInAt = cState.rollInitBannerAt;
            const lead =
              cState.combatants.find((c) => !c.isEnemy && c.imageUrl) ??
              cState.combatants.find((c) => !c.isEnemy) ??
              cState.combatants[0];
            void openCombatCutInModalInObr({
              id: `cutin-${cState.rollInitBannerAt}`,
              characterName: lead?.name ?? "ADVENTURERS",
              imageUrl: lead?.imageUrl,
              subtitle: "ROLL FOR INITIATIVE",
            });
            if (cutInCloseTimer) clearTimeout(cutInCloseTimer);
            cutInCloseTimer = setTimeout(() => {
              void closeCombatCutInModalInObr();
            }, 3000);
          }
        } else {
          void closeCombatPopoversInObr();
          void closeCombatCutInModalInObr();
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
      if (cutInCloseTimer) clearTimeout(cutInCloseTimer);
      if (fallbackLogTimer) clearTimeout(fallbackLogTimer);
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
