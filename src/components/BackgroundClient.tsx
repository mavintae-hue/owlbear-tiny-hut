"use client";

import { useEffect } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
  COMBAT_BROADCAST_CHANNEL,
  COMBAT_STATE_META_KEY,
  DOWNED_BROADCAST_CHANNEL,
  PLAYER_LAST_ROLL_META_KEY,
  ROLL_BROADCAST_CHANNEL,
  ROLL_LANDED_CHANNEL,
  SECRET_ROLL_CHANNEL,
  SPELL_VFX_CHANNEL,
  TOKEN_CONTEXT_MENU_ID,
  TRAP_BROADCAST_CHANNEL,
} from "@/lib/constants";
import {
  closeCombatCutInModalInObr,
  closeCombatPopoversInObr,
  mergeCombatRollUpdate,
  openCombatCutInModalInObr,
  openCombatPopoversInObr,
  readLocalCombatState,
  saveLocalCombatState,
  syncTurnToPrettySordid,
} from "@/lib/combatSync";
import {
  openSpellVfxModalInObr,
  SpellVfxEvent,
} from "@/lib/aoeSync";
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
    let unsubVfx: (() => void) | null = null;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    let downedCloseTimer: ReturnType<typeof setTimeout> | null = null;
    const fallbackLogTimers = new Map<string, ReturnType<typeof setTimeout>>();
    let lastCutInAt = 0;
    let activeArenaRollId: string | null = null;
    let cancelled = false;

    const seenRollIds = new Set<string>();
    const seenDownedIds = new Set<string>();
    const loggedRollIds = new Set<string>();
    const pendingLogPayloads = new Map<string, RollPayload>();

    const capSet = (s: Set<string>, limit = 250) => {
      if (s.size > limit) {
        const oldest = s.values().next().value;
        if (oldest) s.delete(oldest);
      }
    };

    const showPostLandPopupLog = async (payload: RollPayload, isGmFlag: boolean) => {
      if (loggedRollIds.has(payload.id)) return;
      loggedRollIds.add(payload.id);
      capSet(loggedRollIds);
      const pendingTimer = fallbackLogTimers.get(payload.id);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        fallbackLogTimers.delete(payload.id);
      }
      pendingLogPayloads.delete(payload.id);
      // Record to Room Roll Log strictly AFTER 3D dice stop so results are never spoiled early!
      if (isGmFlag && !payload.isSecret) {
        void persistRollToObrRoomLog(payload);
      }
      await openRollLogPopoverInObr(payload);
    };

    const start = async () => {
      const ready = await waitForObrReady(5000);
      if (!ready || cancelled) return;

      const [myRole, initialParty] = await Promise.all([
        OBR.player.getRole(),
        OBR.party.getPlayers().catch(() => []),
      ]);
      if (cancelled) return;
      const isGm = myRole === "GM";

      // Seed only pre-existing roll IDs on room join so historical rolls don't replay,
      // while EVERY subsequent roll triggers regardless of computer clock skew!
      for (const p of initialParty) {
        const existingLast = (p.metadata as Record<string, unknown> | undefined)?.[
          PLAYER_LAST_ROLL_META_KEY
        ] as RollPayload | undefined;
        if (existingLast?.id) seenRollIds.add(existingLast.id);
      }

      // Remove legacy Tiny Hut HP & AC context menu and any stale ceremony modal on room join
      try {
        await OBR.contextMenu.remove(TOKEN_CONTEXT_MENU_ID);
      } catch {
        // ignore
      }
      if (cancelled) return;
      void closeCombatCutInModalInObr();

      const handleRoll = async (payload: RollPayload | undefined, isSecret: boolean) => {
        if (!payload?.id || seenRollIds.has(payload.id)) return;
        seenRollIds.add(payload.id);
        capSet(seenRollIds);
        const effectivePayload = isSecret ? { ...payload, isSecret: true } : payload;

        const settings = loadSettings();
        if (effectivePayload.inCeremony) {
          // Ceremony rolls render their 3D dice directly inside /combat-cutin so
          // opening /arena never replaces or closes the active ceremony modal.
          pendingLogPayloads.set(effectivePayload.id, effectivePayload);
          const prevTimer = fallbackLogTimers.get(effectivePayload.id);
          if (prevTimer) clearTimeout(prevTimer);
          const timer = setTimeout(() => {
            fallbackLogTimers.delete(effectivePayload.id);
            const p = pendingLogPayloads.get(effectivePayload.id);
            if (p) void showPostLandPopupLog(p, isGm);
          }, settings.enable3D ? 4500 : 2200);
          fallbackLogTimers.set(effectivePayload.id, timer);
        } else if (settings.enable3D) {
          pendingLogPayloads.set(effectivePayload.id, effectivePayload);
          if (claimRollDisplayLock(effectivePayload.id)) {
            activeArenaRollId = effectivePayload.id;
            await openArenaModalInObr(effectivePayload);
          }

          const prevTimer = fallbackLogTimers.get(effectivePayload.id);
          if (prevTimer) clearTimeout(prevTimer);
          const timer = setTimeout(() => {
            fallbackLogTimers.delete(effectivePayload.id);
            const p = pendingLogPayloads.get(effectivePayload.id);
            if (p) void showPostLandPopupLog(p, isGm);
          }, 3600);
          fallbackLogTimers.set(effectivePayload.id, timer);

          if (closeTimer) clearTimeout(closeTimer);
          closeTimer = setTimeout(() => {
            activeArenaRollId = null;
            void closeArenaModalInObr();
          }, 6200);
        } else {
          // Enforce a 2200ms settle floor in Owlbear rooms so totals never spoil while other players watch 3D dice.
          const revealDelayMs = effectivePayload.isSecret ? 350 : 2200;
          const prevTimer = fallbackLogTimers.get(effectivePayload.id);
          if (prevTimer) clearTimeout(prevTimer);
          const timer = setTimeout(() => {
            fallbackLogTimers.delete(effectivePayload.id);
            void showPostLandPopupLog(effectivePayload, isGm);
          }, revealDelayMs);
          fallbackLogTimers.set(effectivePayload.id, timer);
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
        void showPostLandPopupLog(landed, isGm);
        if (activeArenaRollId && landed.id !== activeArenaRollId) return;
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          activeArenaRollId = null;
          void closeArenaModalInObr();
        }, 2600);
      });

      // Room-wide DOWNED (0 HP) / REVIVED dramatic overlay (no OBR top toast)
      unsubDowned = OBR.broadcast.onMessage(DOWNED_BROADCAST_CHANNEL, (ev) => {
        const evt = ev.data as DownedEvent | undefined;
        if (!evt?.id || seenDownedIds.has(evt.id)) return;
        seenDownedIds.add(evt.id);
        capSet(seenDownedIds);

        void openDownedModalInObr(evt);

        if (downedCloseTimer) clearTimeout(downedCloseTimer);
        downedCloseTimer = setTimeout(() => {
          void closeDownedModalInObr();
        }, 4200);
      });

      // Combat Mode trigger: 4-Beat Anime Cut-In + Interactive Initiative Ceremony -> Compact Top BG3 Bar
      unsubCombat = OBR.broadcast.onMessage(COMBAT_BROADCAST_CHANNEL, (ev) => {
        const incoming = ev.data as CombatState | undefined;
        if (!incoming) return;
        const merged = mergeCombatRollUpdate(readLocalCombatState(), incoming);
        saveLocalCombatState(merged);

        // GM authoritatively persists merged ceremony/combat rolls to room metadata & Pretty Sordid automatically
        if (isGm && merged.active) {
          if (
            merged.ceremonyPhase === "rolling" ||
            merged.ceremonyPhase === "gm-monsters" ||
            merged.ceremonyPhase === "locked" ||
            merged.ceremonyPhase === "done"
          ) {
            void OBR.room
              .setMetadata({ [COMBAT_STATE_META_KEY]: merged })
              .catch(() => {});
          }
          if (merged.combatants.some((c) => c.hasRolled && c.tokenId)) {
            void syncTurnToPrettySordid(
              merged.combatants,
              merged.turnIndex,
              merged.round,
              true
            );
          }
        }

        if (!merged.active) {
          void closeCombatPopoversInObr();
          void closeCombatCutInModalInObr();
          return;
        }
        if (
          merged.ceremonyPhase === "rolling" &&
          merged.rollInitBannerAt &&
          merged.rollInitBannerAt !== lastCutInAt
        ) {
          lastCutInAt = merged.rollInitBannerAt;
          void openCombatCutInModalInObr(undefined, merged.rollInitBannerAt);
        } else if (!merged.ceremonyPhase || merged.ceremonyPhase === "done") {
          void openCombatPopoversInObr();
        }
      });

      // Shared Spectator Trap Challenge (opens for EVERYONE on briefing or active)
      unsubTrap = OBR.broadcast.onMessage(TRAP_BROADCAST_CHANNEL, (ev) => {
        const tEvt = ev.data as TrapEvent | undefined;
        if (!tEvt?.id) return;
        saveLocalTrap(tEvt);
        if (tEvt.phase === "briefing" || tEvt.phase === "active") {
          void openTrapModalInObr(tEvt);
        }
      });

      // Room-wide full-screen Spell VFX on the Owlbear battlemap
      unsubVfx = OBR.broadcast.onMessage(SPELL_VFX_CHANNEL, (ev) => {
        const vfx = ev.data as SpellVfxEvent | undefined;
        if (!vfx?.id || !vfx.spellId) return;
        void openSpellVfxModalInObr(vfx);
      });
    };

    void start();

    return () => {
      cancelled = true;
      if (closeTimer) clearTimeout(closeTimer);
      if (downedCloseTimer) clearTimeout(downedCloseTimer);
      for (const timer of fallbackLogTimers.values()) {
        clearTimeout(timer);
      }
      fallbackLogTimers.clear();
      unsubPublic?.();
      unsubSecret?.();
      unsubParty?.();
      unsubLanded?.();
      unsubDowned?.();
      unsubCombat?.();
      unsubTrap?.();
      unsubVfx?.();
    };
  }, []);

  return null;
}
