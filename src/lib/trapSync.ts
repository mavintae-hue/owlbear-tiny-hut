"use client";

import OBR from "@owlbear-rodeo/sdk";
import { TRAP_BROADCAST_CHANNEL, TRAP_MODAL_ID } from "./constants";
import { panCameraToToken } from "./combatSync";
import { encodeJsonForUrl } from "./obrSync";

export type TrapGameType = "lockpick" | "memory" | "dino" | "falling" | "mash";

export const TRAP_GAME_META: Record<
  TrapGameType,
  { label: string; skill: string; hint: string }
> = {
  lockpick: {
    label: "Lockpick",
    skill: "Sleight of Hand",
    hint: "Rotate pick (A/D or slider) to the sweet spot, then Turn (Space).",
  },
  memory: {
    label: "Memory Runes",
    skill: "Investigation",
    hint: "Watch the rune sequence flash, then repeat it in exact order.",
  },
  dino: {
    label: "Spike Runner",
    skill: "Acrobatics",
    hint: "Jump over swinging blades (Space / Tap) until you clear the hall.",
  },
  falling: {
    label: "Falling Trap",
    skill: "DEX Save",
    hint: "Dodge falling rubble & darts (A/D or Arrows) until dust settles.",
  },
  mash: {
    label: "Button Struggle",
    skill: "Athletics",
    hint: "Spam Space or the Strive button to pry the trap open in time!",
  },
};

export const TRAP_GAME_LIST: TrapGameType[] = [
  "lockpick",
  "memory",
  "dino",
  "falling",
  "mash",
];

export interface TrapLiveTelemetry {
  actionCount: number;
  lastAction: string;
  elapsedSec: number;
  updatedAt: number;
}

export interface TrapEvent {
  id: string;
  trapName: string;
  targetName: string;
  targetPlayerId?: string;
  tokenId?: string;
  dexBonus: number;
  dc: number;
  damageAmount: number;
  gameType?: TrapGameType;
  skillLabel?: string;
  phase: "briefing" | "active" | "disarmed" | "triggered";
  startedAt?: number;
  liveTelemetry?: TrapLiveTelemetry;
  finalNeedlePos?: number;
  timestamp: number;
}

const LOCAL_TRAP_KEY = "tinyhut_active_trap_v1";

export function computeSweetSpotWidthPct(dexBonus: number, dc: number): number {
  const raw = 24 + (dexBonus - (dc - 12)) * 2.5;
  return Math.max(12, Math.min(44, Math.round(raw)));
}

export function isNeedleInSweetSpot(needlePos: number, sweetWidthPct: number): boolean {
  const half = sweetWidthPct / 2;
  return needlePos >= 50 - half && needlePos <= 50 + half;
}

/**
 * Hardened memory length formula (3..10):
 * Scaled cleanly by DC and reduced by positive skill bonus.
 */
export function computeMemoryLength(dc: number, skillBonus: number): number {
  const raw = Math.round((dc - 8) / 2) + 2 - Math.floor(Math.max(0, skillBonus) / 3);
  return Math.max(3, Math.min(10, raw));
}

export function saveLocalTrap(evt: TrapEvent | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!evt) window.localStorage.removeItem(LOCAL_TRAP_KEY);
    else window.localStorage.setItem(LOCAL_TRAP_KEY, JSON.stringify(evt));
  } catch {
    // ignore
  }
}

export function loadLocalTrap(): TrapEvent | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_TRAP_KEY);
    return raw ? (JSON.parse(raw) as TrapEvent) : null;
  } catch {
    return null;
  }
}

export async function broadcastTrapEvent(evt: TrapEvent): Promise<void> {
  saveLocalTrap(evt);
  if (OBR.isAvailable && OBR.isReady) {
    try {
      await OBR.broadcast.sendMessage(TRAP_BROADCAST_CHANNEL, evt, {
        destination: "ALL",
      });
    } catch {
      // ignore
    }
  }
}

export async function openTrapModalInObr(evt: TrapEvent): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  if (evt.tokenId) {
    void panCameraToToken(evt.tokenId);
  }
  let vw = 1280;
  let vh = 720;
  try {
    const [hostW, hostH] = await Promise.all([
      OBR.viewport.getWidth(),
      OBR.viewport.getHeight(),
    ]);
    if (hostW > 0) vw = hostW;
    if (hostH > 0) vh = hostH;
  } catch {
    // fallback
  }
  try {
    const encoded = encodeJsonForUrl(evt);
    await OBR.modal.open({
      id: TRAP_MODAL_ID,
      url: `/trap?t=${encoded}`,
      fullScreen: false,
      width: Math.min(540, Math.max(320, vw - 100)),
      height: Math.min(480, Math.max(340, vh - 100)),
      hideBackdrop: true,
      hidePaper: true,
      disablePointerEvents: false,
    });
  } catch {
    // ignore
  }
}

export async function closeTrapModalInObr(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.modal.close(TRAP_MODAL_ID);
  } catch {
    // ignore
  }
}
