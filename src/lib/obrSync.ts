"use client";

import OBR from "@owlbear-rodeo/sdk";
import {
  ARENA_MODAL_ID,
  ARENA_ROLL_CHANNEL,
  ROLL_BROADCAST_CHANNEL,
  ROOM_LOG_META_KEY,
  SECRET_ROLL_CHANNEL,
} from "./constants";
import { RollPayload } from "./types";

export interface ObrIdentity {
  transport: "owlbear" | "local";
  playerId: string;
  playerName: string;
  playerColor: string;
  role: "GM" | "PLAYER";
  roomId: string;
}

const LOCAL_LOG_KEY = "tinyhut_local_roll_log_v1";
const LOCAL_BC_NAME = "tinyhut_local_bc_v1";

/**
 * Replays any early OBR_READY postMessage captured in <head> before hydration
 * and resolves true if OBR becomes ready within timeoutMs.
 */
export async function waitForObrReady(timeoutMs = 4000): Promise<boolean> {
  if (typeof window === "undefined" || !OBR || !OBR.isAvailable) {
    return false;
  }

  if (!OBR.isReady) {
    const early = (
      window as unknown as {
        __tinyHutEarlyObrReady?: { data: unknown; origin: string };
      }
    ).__tinyHutEarlyObrReady;
    if (early) {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: early.data,
          origin: early.origin,
        })
      );
    }
  }

  return Promise.race<boolean>([
    new Promise<boolean>((resolve) => {
      if (OBR.isReady) resolve(true);
      else OBR.onReady(() => resolve(true));
    }),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
  ]);
}

export function encodePayloadForUrl(payload: RollPayload): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodePayloadFromUrl(encoded: string): RollPayload | null {
  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as RollPayload;
  } catch {
    return null;
  }
}

export interface TinyHutConnection {
  identity: ObrIdentity;
  initialLogs: RollPayload[];
  dispatchRoll: (payload: RollPayload) => Promise<void>;
  clearPublicLogs: () => Promise<void>;
  destroy: () => void;
}

function readLocalLogs(): RollPayload[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RollPayload[]) : [];
  } catch {
    return [];
  }
}

function writeLocalLogs(logs: RollPayload[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_LOG_KEY, JSON.stringify(logs.slice(0, 30)));
  } catch {
    // ignore
  }
}

export async function connectTinyHut(callbacks: {
  onPublicLogsChange: (logs: RollPayload[]) => void;
  onIncomingRoll: (payload: RollPayload) => void;
  onIdentityChange?: (partial: Partial<ObrIdentity>) => void;
}): Promise<TinyHutConnection> {
  const ready = await waitForObrReady(4000);

  if (ready) {
    const [playerId, playerName, playerColor, role, rawMeta] = await Promise.all([
      OBR.player.getId(),
      OBR.player.getName(),
      OBR.player.getColor(),
      OBR.player.getRole(),
      OBR.room.getMetadata(),
    ]);

    const identity: ObrIdentity = {
      transport: "owlbear",
      playerId,
      playerName: playerName || "Adventurer",
      playerColor: playerColor || "#E8A838",
      role: role === "GM" ? "GM" : "PLAYER",
      roomId: OBR.room.id || "obr-room",
    };

    const metaObj = rawMeta as Record<string, unknown>;
    const initialLogs = Array.isArray(metaObj[ROOM_LOG_META_KEY])
      ? (metaObj[ROOM_LOG_META_KEY] as RollPayload[])
      : [];

    const unsubMeta = OBR.room.onMetadataChange((meta) => {
      const m = meta as Record<string, unknown>;
      if (Array.isArray(m[ROOM_LOG_META_KEY])) {
        callbacks.onPublicLogsChange(m[ROOM_LOG_META_KEY] as RollPayload[]);
      }
    });

    const unsubPublic = OBR.broadcast.onMessage(ROLL_BROADCAST_CHANNEL, (ev) => {
      const payload = ev.data as RollPayload | undefined;
      if (payload?.id) callbacks.onIncomingRoll(payload);
    });

    const unsubPlayer = OBR.player.onChange((p) => {
      callbacks.onIdentityChange?.({
        playerName: p.name,
        playerColor: p.color,
        role: p.role === "GM" ? "GM" : "PLAYER",
      });
    });

    return {
      identity,
      initialLogs,
      dispatchRoll: async (payload) => {
        if (payload.isSecret) {
          // GM Secret Roll: ONLY broadcast locally to our own /background listener!
          await OBR.broadcast.sendMessage(SECRET_ROLL_CHANNEL, payload, {
            destination: "LOCAL",
          });
          return;
        }

        // Public Roll: broadcast to everyone in the room (triggers /background -> 3D /arena modal)
        await OBR.broadcast.sendMessage(ROLL_BROADCAST_CHANNEL, payload, {
          destination: "ALL",
        });

        // Persist compact roll history in room metadata (latest 20 rolls to stay well inside 16KB)
        try {
          const currentMeta = (await OBR.room.getMetadata()) as Record<string, unknown>;
          const existing = Array.isArray(currentMeta[ROOM_LOG_META_KEY])
            ? (currentMeta[ROOM_LOG_META_KEY] as RollPayload[])
            : [];
          const nextLogs = [payload, ...existing.filter((r) => r.id !== payload.id)].slice(0, 20);
          await OBR.room.setMetadata({ [ROOM_LOG_META_KEY]: nextLogs });
        } catch {
          // Non-fatal if metadata write conflicts
        }
      },
      clearPublicLogs: async () => {
        await OBR.room.setMetadata({ [ROOM_LOG_META_KEY]: [] });
      },
      destroy: () => {
        unsubMeta();
        unsubPublic();
        unsubPlayer();
      },
    };
  }

  // Standalone browser mode (local multi-tab BroadcastChannel + inline 3D arena)
  const suffix =
    typeof window !== "undefined"
      ? window.sessionStorage.getItem("tinyhut_local_id") ||
        (() => {
          const s = Math.random().toString(36).slice(2, 6).toUpperCase();
          window.sessionStorage.setItem("tinyhut_local_id", s);
          return s;
        })()
      : "DEMO";

  const identity: ObrIdentity = {
    transport: "local",
    playerId: `local-${suffix}`,
    playerName: `DM ${suffix.slice(0, 2)}`,
    playerColor: "#E8A838",
    role: "GM",
    roomId: "LOCAL",
  };

  const initialLogs = readLocalLogs();
  const bc =
    typeof window !== "undefined" && "BroadcastChannel" in window
      ? new BroadcastChannel(LOCAL_BC_NAME)
      : null;

  const onMsg = (ev: MessageEvent) => {
    const data = ev.data as { type: "roll"; payload: RollPayload } | { type: "clear" } | undefined;
    if (!data) return;
    if (data.type === "roll") {
      callbacks.onIncomingRoll(data.payload);
      callbacks.onPublicLogsChange(readLocalLogs());
    } else if (data.type === "clear") {
      callbacks.onPublicLogsChange([]);
    }
  };
  bc?.addEventListener("message", onMsg);

  return {
    identity,
    initialLogs,
    dispatchRoll: async (payload) => {
      if (!payload.isSecret) {
        const next = [payload, ...readLocalLogs().filter((r) => r.id !== payload.id)].slice(0, 25);
        writeLocalLogs(next);
        callbacks.onPublicLogsChange(next);
        bc?.postMessage({ type: "roll", payload });
      }
      callbacks.onIncomingRoll(payload);
    },
    clearPublicLogs: async () => {
      writeLocalLogs([]);
      callbacks.onPublicLogsChange([]);
      bc?.postMessage({ type: "clear" });
    },
    destroy: () => {
      bc?.removeEventListener("message", onMsg);
      bc?.close();
    },
  };
}

/**
 * Helper used by /background to open or refresh the transparent click-through 3D arena modal.
 */
export async function openArenaModalInObr(payload: RollPayload): Promise<void> {
  // Also ping an already-open arena iframe in case a rapid back-to-back roll happens
  try {
    await OBR.broadcast.sendMessage(ARENA_ROLL_CHANNEL, payload, {
      destination: "LOCAL",
    });
  } catch {
    // ignore
  }

  const encoded = encodePayloadForUrl(payload);
  await OBR.modal.open({
    id: ARENA_MODAL_ID,
    url: `/arena?p=${encodeURIComponent(encoded)}`,
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    disablePointerEvents: true,
  });
}

export async function closeArenaModalInObr(): Promise<void> {
  try {
    await OBR.modal.close(ARENA_MODAL_ID);
  } catch {
    // ignore
  }
}
