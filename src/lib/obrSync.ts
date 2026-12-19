"use client";

import OBR from "@owlbear-rodeo/sdk";
import {
  ARENA_MODAL_ID,
  ARENA_ROLL_CHANNEL,
  PLAYER_LAST_ROLL_META_KEY,
  ROLL_BROADCAST_CHANNEL,
  ROLL_LANDED_CHANNEL,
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
 * Prevents /background and / (popover) from double-opening the /arena modal
 * for the exact same rollId on the same client.
 */
export function claimRollDisplayLock(rollId: string): boolean {
  if (typeof window === "undefined") return true;
  const key = `tinyhut_lock_${rollId}`;
  try {
    if (window.sessionStorage.getItem(key)) return false;
    window.sessionStorage.setItem(key, String(Date.now()));
    return true;
  } catch {
    return true;
  }
}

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

export function formatNotificationText(p: RollPayload): string {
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

/**
 * Appends a roll to OBR room metadata. Called by GM (who always has room.setMetadata permission)
 * so non-GM player rolls are guaranteed to be persisted in the room Roll Log.
 */
export async function persistRollToObrRoomLog(payload: RollPayload): Promise<void> {
  if (payload.isSecret) return;
  try {
    const currentMeta = (await OBR.room.getMetadata()) as Record<string, unknown>;
    const existing = Array.isArray(currentMeta[ROOM_LOG_META_KEY])
      ? (currentMeta[ROOM_LOG_META_KEY] as RollPayload[])
      : [];
    if (existing.some((r) => r.id === payload.id)) return;
    const nextLogs = [payload, ...existing].slice(0, 20);
    await OBR.room.setMetadata({ [ROOM_LOG_META_KEY]: nextLogs });
  } catch {
    // Non-GM clients may not have room metadata write permission; GM persists on arrival.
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
  onRollLanded: (payload: RollPayload) => void;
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

    const seenRollIds = new Set<string>(initialLogs.map((r) => r.id));

    const handleObservedRoll = (payload: RollPayload | undefined) => {
      if (!payload?.id || seenRollIds.has(payload.id)) return;
      // Ignore stale player metadata older than 12s on initial join
      if (Date.now() - payload.timestamp > 12_000) {
        seenRollIds.add(payload.id);
        return;
      }
      seenRollIds.add(payload.id);
      callbacks.onIncomingRoll(payload);
      if (identity.role === "GM" && !payload.isSecret) {
        void persistRollToObrRoomLog(payload);
      }
    };

    const unsubMeta = OBR.room.onMetadataChange((meta) => {
      const m = meta as Record<string, unknown>;
      if (Array.isArray(m[ROOM_LOG_META_KEY])) {
        callbacks.onPublicLogsChange(m[ROOM_LOG_META_KEY] as RollPayload[]);
      }
    });

    // Primary channel: instant OBR broadcast
    const unsubPublic = OBR.broadcast.onMessage(ROLL_BROADCAST_CHANNEL, (ev) => {
      handleObservedRoll(ev.data as RollPayload | undefined);
    });

    // Redundant backup channel: OBR.party.onChange watches EVERY player's own metadata
    // (guaranteed to work for non-GM players even if broadcast or room metadata fails!)
    const unsubParty = OBR.party.onChange((partyPlayers) => {
      for (const p of partyPlayers) {
        const lastRoll = (p.metadata as Record<string, unknown> | undefined)?.[
          PLAYER_LAST_ROLL_META_KEY
        ] as RollPayload | undefined;
        if (lastRoll && !lastRoll.isSecret) {
          handleObservedRoll(lastRoll);
        }
      }
    });

    // Landed event fired by /arena when 3D dice stop bouncing
    const unsubLanded = OBR.broadcast.onMessage(ROLL_LANDED_CHANNEL, (ev) => {
      const payload = ev.data as RollPayload | undefined;
      if (payload?.id) callbacks.onRollLanded(payload);
    });

    const unsubPlayer = OBR.player.onChange((p) => {
      identity.playerName = p.name || identity.playerName;
      identity.playerColor = p.color || identity.playerColor;
      identity.role = p.role === "GM" ? "GM" : "PLAYER";
      callbacks.onIdentityChange?.({
        playerName: identity.playerName,
        playerColor: identity.playerColor,
        role: identity.role,
      });
    });

    return {
      identity,
      initialLogs,
      dispatchRoll: async (payload) => {
        seenRollIds.add(payload.id);

        if (payload.isSecret) {
          // GM Secret Roll: ONLY local to this client's /background
          await OBR.broadcast.sendMessage(SECRET_ROLL_CHANNEL, payload, {
            destination: "LOCAL",
          });
          return;
        }

        // 1. Broadcast to everyone in the room (triggers /background -> 3D /arena modal)
        await OBR.broadcast.sendMessage(ROLL_BROADCAST_CHANNEL, payload, {
          destination: "ALL",
        });

        // 2. Write to own player metadata (100% allowed for non-GM players -> triggers DM's party.onChange!)
        try {
          await OBR.player.setMetadata({
            [PLAYER_LAST_ROLL_META_KEY]: payload,
          });
        } catch {
          // ignore
        }

        // 3. If GM, also persist directly into shared room Roll Log
        if (identity.role === "GM") {
          void persistRollToObrRoomLog(payload);
        }
      },
      clearPublicLogs: async () => {
        await OBR.room.setMetadata({ [ROOM_LOG_META_KEY]: [] });
      },
      destroy: () => {
        unsubMeta();
        unsubPublic();
        unsubParty();
        unsubLanded();
        unsubPlayer();
      },
    };
  }

  // Standalone browser mode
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

export async function openArenaModalInObr(payload: RollPayload): Promise<void> {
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
