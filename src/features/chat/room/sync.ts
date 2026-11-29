/**
 * Keeping a chat room in step with the server: merging messages from every source
 * (initial load, realtime, catch-up, send results), reconciling state after a gap,
 * and running catch-ups one at a time. Pure and safe on server and client.
 */
import { upsertReaction, type RoomMessage, type RoomReaction } from "./model";

/** Messages still sending or not sent have local ids and never come from the server. */
export const isLocal = (m: Pick<RoomMessage, "id">) => m.id.startsWith("temp-");

/** Newest-first window of confirmed messages the catch-up re-checks. */
export const SYNC_WINDOW = 200;
/** At most this many missed messages are fetched; more means "swap in the newest page". */
export const SYNC_PAGE = 100;

/** Server order: oldest first, by time and then id, so equal timestamps still have one order. */
export function compareMessages(a: Pick<RoomMessage, "created_at" | "id">, b: Pick<RoomMessage, "created_at" | "id">) {
  const ta = new Date(a.created_at).getTime();
  const tb = new Date(b.created_at).getTime();
  if (ta !== tb) return ta - tb;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Confirmed messages in server order, then local ones (sending or failed) in the order they were written. */
export function sortRoom(list: RoomMessage[]) {
  const confirmed = list.filter((m) => !isLocal(m)).sort(compareMessages);
  const local = list.filter(isLocal).sort(compareMessages);
  return [...confirmed, ...local];
}

/**
 * Adds or updates messages by id. An update keeps what only this device knows: the photo's link
 * (until a fresher one comes), the file and upload of a message being retried.
 */
export function mergeMessages(list: RoomMessage[], incoming: RoomMessage[]) {
  if (incoming.length === 0) return list;
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of incoming) {
    const had = byId.get(m.id);
    byId.set(
      m.id,
      had
        ? {
            ...had,
            ...m,
            photo_url: m.photo_url ?? had.photo_url ?? null,
            photo_expires_at: m.photo_url ? m.photo_expires_at : had.photo_expires_at,
            photo_refused: m.photo_url ? false : had.photo_refused,
          }
        : m,
    );
  }
  return sortRoom([...byId.values()]);
}

/** A send came back: the local copy becomes the confirmed message (or merges into one realtime already delivered). */
export function confirmSent(list: RoomMessage[], tempId: string, confirmed: RoomMessage) {
  const local = list.find((m) => m.id === tempId);
  const rest = list.filter((m) => m.id !== tempId);
  const landed = rest.find((m) => m.id === confirmed.id);
  // What realtime delivered is the server's own row, so it wins over this device's estimates (such as expiry).
  const next: RoomMessage = {
    ...(local ?? {}),
    ...confirmed,
    ...(landed ?? {}),
    // Keep showing the local preview until a signed link arrives.
    photo_url: landed?.photo_url ?? confirmed.photo_url ?? local?.photo_url ?? null,
    pending: false,
    failed: false,
    file: undefined,
    upload: undefined,
  };
  return sortRoom([...rest.filter((m) => m.id !== confirmed.id), next]);
}

export type SyncCursor = { at: string; id: string } | null;

/** The newest confirmed message: the catch-up asks for anything after it. */
export function newestConfirmed(list: RoomMessage[]): SyncCursor {
  let best: RoomMessage | null = null;
  for (const m of list) if (!isLocal(m) && (!best || compareMessages(m, best) > 0)) best = m;
  return best ? { at: best.created_at, id: best.id } : null;
}

/** The newest confirmed ids, newest first, capped at the sync window. */
export function windowIds(list: RoomMessage[], size = SYNC_WINDOW) {
  return list
    .filter((m) => !isLocal(m))
    .sort((a, b) => compareMessages(b, a))
    .slice(0, size)
    .map((m) => m.id);
}

export type PresentRow = { id: string; pinned_at: string | null; expires_at: string | null; once: boolean };

export type SyncResult = {
  /** Messages after the cursor, oldest first (at most SYNC_PAGE). */
  messages: RoomMessage[];
  /** More were missed than SYNC_PAGE: `messages` is then the newest page of the chat, to swap in. */
  reset: boolean;
  /** The ids sent in the window that still exist, with their current state. */
  window: string[];
  present: PresentRow[];
  /** Every current reaction on the window's messages and the new ones. */
  reactions: RoomReaction[];
  otherReadAt: string | null;
};

/** Changes this device has made and is still waiting to hear back about. */
export type InFlight = { pins: Set<string>; reactions: Set<string> };

export const reactionKey = (messageId: string, userId: string) => `${messageId}:${userId}`;

/**
 * Brings the room in line with a catch-up. Server state wins for messages, pins, expiry and
 * reactions, except where this device is still waiting on its own change; local messages
 * (sending or failed) are always kept; the other person's read time never goes backwards.
 */
export function reconcile(
  state: { messages: RoomMessage[]; reactions: RoomReaction[]; otherReadAt: string | null },
  result: SyncResult,
  inFlight: InFlight = { pins: new Set(), reactions: new Set() },
) {
  const local = state.messages.filter(isLocal);
  let confirmed = state.messages.filter((m) => !isLocal(m));

  if (result.reset) {
    // Too much was missed to fill the gap: start again from the newest page, keeping local messages.
    confirmed = [];
  } else {
    // Messages in the checked window that the server no longer has have disappeared.
    const checked = new Set(result.window);
    const present = new Map(result.present.map((p) => [p.id, p]));
    confirmed = confirmed
      .filter((m) => !checked.has(m.id) || present.has(m.id))
      .map((m) => {
        const p = present.get(m.id);
        if (!p) return m;
        return {
          ...m,
          pinned_at: inFlight.pins.has(m.id) ? m.pinned_at : p.pinned_at,
          expires_at: p.expires_at,
          once: p.once,
        };
      });
  }

  const messages = mergeMessages([...confirmed, ...local], result.messages);

  // Reactions: replace the set for every message the server reported on, keeping changes still in flight.
  const covered = new Set([...result.window, ...result.messages.map((m) => m.id)]);
  const kept = state.reactions.filter((r) => !covered.has(r.message_id) || inFlight.reactions.has(reactionKey(r.message_id, r.user_id)));
  let reactions = result.reset ? kept.filter((r) => inFlight.reactions.has(reactionKey(r.message_id, r.user_id))) : kept;
  for (const r of result.reactions) {
    if (inFlight.reactions.has(reactionKey(r.message_id, r.user_id))) continue;
    reactions = upsertReaction(reactions, r);
  }

  return { messages, reactions, otherReadAt: laterOf(state.otherReadAt, result.otherReadAt) };
}

/** The later of two read times, so "Seen" never goes back. */
export function laterOf(a: string | null, b: string | null) {
  if (!a) return b;
  if (!b) return a;
  return new Date(b).getTime() > new Date(a).getTime() ? b : a;
}

/**
 * Runs catch-ups one at a time. A request while one is running becomes a single follow-up;
 * requests closer together than `minGapMs` wait for the gap.
 */
export function createSyncRunner(
  run: () => Promise<void>,
  opts: { minGapMs?: number; now?: () => number; later?: (fn: () => void, ms: number) => unknown } = {},
) {
  const minGap = opts.minGapMs ?? 2000;
  const now = opts.now ?? Date.now;
  const later = opts.later ?? ((fn, ms) => setTimeout(fn, ms));
  let running = false;
  let queued = false;
  let waiting = false;
  let lastStart = -Infinity;
  let stopped = false;

  const start = async () => {
    if (stopped) return;
    running = true;
    lastStart = now();
    try {
      await run();
    } catch {
      // A failed catch-up is retried by the next trigger.
    } finally {
      running = false;
      if (queued && !stopped) {
        queued = false;
        request();
      }
    }
  };

  function request() {
    if (stopped) return;
    if (running) {
      queued = true;
      return;
    }
    if (waiting) return;
    const wait = lastStart + minGap - now();
    if (wait > 0) {
      waiting = true;
      later(() => {
        waiting = false;
        void start();
      }, wait);
      return;
    }
    void start();
  }

  return {
    request,
    stop: () => {
      stopped = true;
    },
    get running() {
      return running;
    },
  };
}

export type Unreachable = { ok: false; error: string; code?: undefined };

/**
 * Calls a server action without letting a network failure escape. Offline, the call itself
 * throws; uncaught inside a transition that would replace the whole chat with an error or
 * offline page, losing what was typed. Instead it becomes an ordinary failure: the message
 * stays, marked "not sent", ready to retry.
 */
export async function reach<T extends { ok: boolean }>(
  call: () => Promise<T>,
  online: () => boolean = () => globalThis.navigator?.onLine !== false,
): Promise<T | Unreachable> {
  try {
    return await call();
  } catch {
    return {
      ok: false,
      error: online()
        ? "Couldn't reach Perqly. Check your connection and try again."
        : "You're offline. Try again when you're back online.",
    };
  }
}
