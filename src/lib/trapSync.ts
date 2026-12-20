"use client";

import OBR from "@owlbear-rodeo/sdk";
import { TRAP_BROADCAST_CHANNEL, TRAP_MODAL_ID } from "./constants";
import { panCameraToToken } from "./combatSync";
import { encodeJsonForUrl } from "./obrSync";

export interface TrapEvent {
  id: string;
  trapName: string;
  targetName: string;
  targetPlayerId?: string;
  tokenId?: string;
  dexBonus: number;
  dc: number;
  damageAmount: number;
  phase: "active" | "disarmed" | "triggered";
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
  try {
    const encoded = encodeJsonForUrl(evt);
    await OBR.modal.open({
      id: TRAP_MODAL_ID,
      url: `/trap?t=${encoded}`,
      fullScreen: true,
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
