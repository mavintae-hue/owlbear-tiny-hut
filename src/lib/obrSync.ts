"use client";

import OBR from "@owlbear-rodeo/sdk";
import {
  ARENA_MODAL_ID,
  ARENA_ROLL_CHANNEL,
  DOWNED_BROADCAST_CHANNEL,
  DOWNED_MODAL_ID,
  PLAYER_LAST_ROLL_META_KEY,
  ROLL_BROADCAST_CHANNEL,
  ROLL_LANDED_CHANNEL,
  ROLL_LOG_BROADCAST_CHANNEL,
  ROLL_LOG_POPOVER_ID,
  ROOM_LOG_META_KEY,
  SECRET_ROLL_CHANNEL,
} from "./constants";
import { DownedEvent, RollPayload } from "./types";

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

export function encodeJsonForUrl<T>(payload: T): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeJsonFromUrl<T>(encoded: string): T | null {
  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as T;
  } catch {
    return null;
  }
}

export function encodePayloadForUrl(payload: RollPayload): string {
  return encodeJsonForUrl(payload);
}

export function decodePayloadFromUrl(encoded: string): RollPayload | null {
  return decodeJsonFromUrl<RollPayload>(encoded);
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

let roomLogQueue: Promise<void> = Promise.resolve();

export function persistRollToObrRoomLog(payload: RollPayload): Promise<void> {
  if (payload.isSecret) return Promise.resolve();
  const run = async () => {
    try {
      const currentMeta = (await OBR.room.getMetadata()) as Record<string, unknown>;
      const existing = Array.isArray(currentMeta[ROOM_LOG_META_KEY])
        ? (currentMeta[ROOM_LOG_META_KEY] as RollPayload[])
        : [];
      if (existing.some((r) => r.id === payload.id)) return;
      const nextLogs = [payload, ...existing].slice(0, 20);
      await OBR.room.setMetadata({ [ROOM_LOG_META_KEY]: nextLogs });
    } catch {
      // Non-GM players may lack room metadata write permission; GM persists on receipt.
    }
  };
  const next = roomLogQueue.then(run, run);
  roomLogQueue = next;
  return next;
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
    const [playerId, playerName, playerColor, role, rawMeta, initialParty] =
      await Promise.all([
        OBR.player.getId(),
        OBR.player.getName(),
        OBR.player.getColor(),
        OBR.player.getRole(),
        OBR.room.getMetadata(),
        OBR.party.getPlayers().catch(() => []),
      ]);

    const identity: ObrIdentity = {
      transport: "owlbear",
      playerId,
      playerName: playerName || "Adventurer",
      playerColor: playerColor || "#D9A441",
      role: role === "GM" ? "GM" : "PLAYER",
      roomId: OBR.room.id || "obr-room",
    };

    const metaObj = rawMeta as Record<string, unknown>;
    const initialLogs = Array.isArray(metaObj[ROOM_LOG_META_KEY])
      ? (metaObj[ROOM_LOG_META_KEY] as RollPayload[])
      : [];

    // Seed seenRollIds ONLY with pre-existing logs & pre-existing party metadata IDs on mount.
    // ZERO clock-skew checks — any new roll ID after mount ALWAYS triggers immediately!
    const seenRollIds = new Set<string>(initialLogs.map((r) => r.id));
    for (const p of initialParty) {
      const existingLast = (p.metadata as Record<string, unknown> | undefined)?.[
        PLAYER_LAST_ROLL_META_KEY
      ] as RollPayload | undefined;
      if (existingLast?.id) seenRollIds.add(existingLast.id);
    }

    const handleObservedRoll = (payload: RollPayload | undefined) => {
      if (!payload?.id || seenRollIds.has(payload.id)) return;
      seenRollIds.add(payload.id);
      if (seenRollIds.size > 250) {
        const oldest = seenRollIds.values().next().value;
        if (oldest) seenRollIds.delete(oldest);
      }
      callbacks.onIncomingRoll(payload);
    };

    const unsubMeta = OBR.room.onMetadataChange((meta) => {
      const m = meta as Record<string, unknown>;
      if (Array.isArray(m[ROOM_LOG_META_KEY])) {
        callbacks.onPublicLogsChange(m[ROOM_LOG_META_KEY] as RollPayload[]);
      }
    });

    // Primary channel: instant OBR broadcast (works across all connected clients)
    const unsubPublic = OBR.broadcast.onMessage(ROLL_BROADCAST_CHANNEL, (ev) => {
      handleObservedRoll(ev.data as RollPayload | undefined);
    });

    // Redundant clock-independent backup channel: watches every party player's own metadata!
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
          await OBR.broadcast.sendMessage(SECRET_ROLL_CHANNEL, payload, {
            destination: "LOCAL",
          });
          return;
        }

        // 1. Send to all peers & local /background via OBR Broadcast
        await OBR.broadcast.sendMessage(ROLL_BROADCAST_CHANNEL, payload, {
          destination: "ALL",
        });

        // 2. Write to own player metadata (100% permitted for non-GM players -> triggers DM's party.onChange!)
        try {
          await OBR.player.setMetadata({
            [PLAYER_LAST_ROLL_META_KEY]: payload,
          });
        } catch {
          // ignore
        }
        // NOTE: Room Roll Log persistence happens strictly AFTER 3D dice stop (in BackgroundClient on ROLL_LANDED_CHANNEL).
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
    playerColor: "#D9A441",
    role: "GM",
    roomId: "LOCAL",
  };

  const initialLogs = readLocalLogs();
  const bc =
    typeof window !== "undefined" && "BroadcastChannel" in window
      ? new BroadcastChannel(LOCAL_BC_NAME)
      : null;

  const onMsg = (ev: MessageEvent) => {
    const data = ev.data as
      | { type: "roll"; payload: RollPayload }
      | { type: "roll_settled"; payload: RollPayload }
      | { type: "clear" }
      | undefined;
    if (!data) return;
    if (data.type === "roll_settled") {
      callbacks.onRollLanded(data.payload);
      callbacks.onPublicLogsChange(readLocalLogs());
    } else if (data.type === "roll") {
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
      // Standalone mode: trigger 3D dice overlay first; log & popup history are recorded strictly after landing!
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

export async function broadcastDownedEvent(event: DownedEvent): Promise<void> {
  const ready = await waitForObrReady(2000);
  if (ready) {
    try {
      await OBR.broadcast.sendMessage(DOWNED_BROADCAST_CHANNEL, event, {
        destination: "ALL",
      });
    } catch {
      // ignore
    }
    return;
  }
  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    try {
      const bc = new BroadcastChannel(LOCAL_BC_NAME);
      bc.postMessage({ type: "downed", event });
      bc.close();
    } catch {
      // ignore
    }
  }
}

export async function openDownedModalInObr(event: DownedEvent): Promise<void> {
  try {
    const safeEvent: DownedEvent =
      event.imageUrl && event.imageUrl.startsWith("data:")
        ? { ...event, imageUrl: undefined }
        : event;
    const encoded = encodeJsonForUrl(safeEvent);
    await OBR.modal.open({
      id: DOWNED_MODAL_ID,
      url: `/downed?d=${encodeURIComponent(encoded)}`,
      fullScreen: true,
      hideBackdrop: true,
      hidePaper: true,
      disablePointerEvents: true,
    });
  } catch {
    // ignore modal open errors
  }
}

export async function closeDownedModalInObr(): Promise<void> {
  try {
    await OBR.modal.close(DOWNED_MODAL_ID);
  } catch {
    // ignore
  }
}

const POPUP_ROLL_LOG_STORAGE_KEY = "tinyhut_popup_roll_log_v1";

export function readPopupRollLogHistory(): RollPayload[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(POPUP_ROLL_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RollPayload[]).slice(0, 4) : [];
  } catch {
    return [];
  }
}

export function pushPopupRollLogHistory(payload: RollPayload): RollPayload[] {
  if (typeof window === "undefined") return [payload];
  const prev = readPopupRollLogHistory();
  const next = prev.some((r) => r.id === payload.id)
    ? prev
    : [payload, ...prev].slice(0, 4);
  try {
    window.sessionStorage.setItem(POPUP_ROLL_LOG_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export async function openRollLogPopoverInObr(payload: RollPayload): Promise<void> {
  pushPopupRollLogHistory(payload);
  if (!OBR.isAvailable || !OBR.isReady) return;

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
    // Use a constant URL ("/roll-log") so repeated rolls never force OBR to reload the iframe
    // and wipe the 4-entry rolling stack; fresh opens hydrate from sessionStorage.
    await OBR.popover.open({
      id: ROLL_LOG_POPOVER_ID,
      url: "/roll-log",
      width: 340,
      height: 260,
      anchorPosition: { left: Math.max(360, vw - 16), top: Math.max(280, vh - 16) },
      anchorOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
      transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
      anchorReference: "POSITION",
      hidePaper: true,
      disableClickAway: true,
      marginThreshold: 0,
    });
  } catch {
    // ignore
  }

  // Broadcast AFTER opening so newly mounted popovers receive the latest roll immediately
  try {
    await OBR.broadcast.sendMessage(ROLL_LOG_BROADCAST_CHANNEL, payload, {
      destination: "LOCAL",
    });
  } catch {
    // ignore
  }
}

export async function closeRollLogPopoverInObr(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.popover.close(ROLL_LOG_POPOVER_ID);
  } catch {
    // ignore
  }
}

/**
 * Record a settled roll into standalone local logs + popup roll log history.
 * MUST be called strictly AFTER the 3D dice have stopped rolling.
 */
export function recordSettledLocalRoll(payload: RollPayload): void {
  pushPopupRollLogHistory(payload);
  if (!payload.isSecret) {
    const next = [
      payload,
      ...readLocalLogs().filter((r) => r.id !== payload.id),
    ].slice(0, 25);
    writeLocalLogs(next);
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        const bc = new BroadcastChannel(LOCAL_BC_NAME);
        bc.postMessage({ type: "roll_settled", payload });
        bc.close();
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Wait until the 3D dice for `rollId` have stopped rolling (ROLL_LANDED_CHANNEL in OBR),
 * with a safety timeout so WebGL errors or disabled 3D never stall combat.
 */
export function waitForRollLanded(
  rollId: string,
  transport: "owlbear" | "local",
  enable3D: boolean,
  fallbackMs = 3600
): Promise<void> {
  if (!enable3D) {
    // In Owlbear room play, keep a safe settle floor so a GM with local 3D disabled
    // never spoils totals while players are still watching 3D dice roll.
    const delayMs = transport === "owlbear" ? 2200 : 420;
    return new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  if (transport === "owlbear" && OBR.isAvailable && OBR.isReady) {
    return new Promise((resolve) => {
      let done = false;
      let unsub: (() => void) | null = null;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        unsub?.();
        resolve();
      };
      const timer = setTimeout(finish, fallbackMs);
      try {
        unsub = OBR.broadcast.onMessage(ROLL_LANDED_CHANNEL, (ev) => {
          const landed = ev.data as RollPayload | undefined;
          if (landed?.id === rollId) finish();
        });
      } catch {
        // fallback to timer
      }
    });
  }

  // Standalone preview (secondary route without /arena): brief tumble delay before revealing
  return new Promise((resolve) => setTimeout(resolve, 750));
}

/**
 * Dispatch a roll from secondary routes (/combat-cutin, /combat-bar) to trigger 3D dice (/arena).
 * Room Roll Log & Popup Roll Log are recorded strictly AFTER dice stop (via BackgroundClient in OBR,
 * or via `recordSettledLocalRoll` after `waitForRollLanded` in standalone mode).
 */
export async function dispatchExternalRoll(
  payload: RollPayload,
  transport: "owlbear" | "local"
): Promise<void> {
  if (transport === "owlbear" && OBR.isAvailable && OBR.isReady) {
    try {
      await OBR.broadcast.sendMessage(ROLL_BROADCAST_CHANNEL, payload, {
        destination: "ALL",
      });
    } catch {
      // ignore
    }
    try {
      await OBR.player.setMetadata({
        [PLAYER_LAST_ROLL_META_KEY]: payload,
      });
    } catch {
      // ignore
    }
  }
}
