import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  SYNC_PAGE,
  compareMessages,
  confirmSent,
  createSyncRunner,
  isLocal,
  laterOf,
  mergeMessages,
  newestConfirmed,
  reach,
  reactionKey,
  reconcile,
  restoreUnsent,
  serializeUnsent,
  sortRoom,
  unsentKey,
  windowIds,
  type SyncCursor,
  type SyncResult,
} from "@/features/chat/room/sync";
import type { RoomMessage, RoomReaction } from "@/features/chat/room/model";

const T0 = Date.UTC(2026, 10, 29, 10, 0);
const at = (sec: number) => new Date(T0 + sec * 1000).toISOString();
// Real ids are uuids; these sort the same way as text.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const msg = (n: number, sec: number, extra: Partial<RoomMessage> = {}): RoomMessage => ({
  id: id(n),
  mine: false,
  body: `m${n}`,
  created_at: at(sec),
  reply_to: null,
  photo_path: null,
  pinned_at: null,
  expires_at: null,
  once: false,
  ...extra,
});
const local = (key: string, sec: number, extra: Partial<RoomMessage> = {}): RoomMessage => ({
  id: `temp-${key}`,
  mine: true,
  body: key,
  created_at: at(sec),
  reply_to: null,
  photo_path: null,
  ...extra,
});
const ids = (list: RoomMessage[]) => list.map((m) => m.id);
const emptyResult = (extra: Partial<SyncResult> = {}): SyncResult => ({
  messages: [],
  reset: false,
  window: [],
  present: [],
  reactions: [],
  otherReadAt: null,
  ...extra,
});

describe("order", () => {
  it("sorts by time, then id, so equal timestamps still have one order", () => {
    const list = [msg(3, 5), msg(1, 5), msg(2, 1)];
    expect(ids(list.sort(compareMessages))).toEqual([id(2), id(1), id(3)]);
  });
  it("keeps messages still sending or failed after the confirmed ones, in the order written", () => {
    const sorted = sortRoom([local("b", 30, { failed: true }), msg(1, 50), local("a", 10, { pending: true }), msg(2, 40)]);
    expect(ids(sorted)).toEqual([id(2), id(1), "temp-a", "temp-b"]);
  });
});

describe("no duplicates", () => {
  it("adds a message once however many times it arrives", () => {
    let list = [msg(1, 0)];
    const m2 = msg(2, 10);
    list = mergeMessages(list, [m2]);
    list = mergeMessages(list, [m2]);
    list = mergeMessages(list, [{ ...m2 }]);
    expect(ids(list)).toEqual([id(1), id(2)]);
  });
  it("puts a late, earlier message in its place instead of at the end", () => {
    const list = mergeMessages([msg(1, 0), msg(3, 20)], [msg(2, 10)]);
    expect(ids(list)).toEqual([id(1), id(2), id(3)]);
  });
  it("keeps the photo link already shown until a fresh one arrives", () => {
    const shown = msg(1, 0, { photo_path: "p", photo_url: "https://signed/1", photo_expires_at: 5 });
    const again = mergeMessages([shown], [msg(1, 0, { photo_path: "p", photo_url: null })]);
    expect(again[0].photo_url).toBe("https://signed/1");
    const fresher = mergeMessages([shown], [msg(1, 0, { photo_path: "p", photo_url: "https://signed/2", photo_expires_at: 9 })]);
    expect(fresher[0]).toMatchObject({ photo_url: "https://signed/2", photo_expires_at: 9 });
  });
  it("turns the sending copy into the confirmed message", () => {
    const list = [msg(1, 0), local("x", 5, { pending: true, photo_url: "blob:preview", file: {} as File })];
    const done = confirmSent(list, "temp-x", msg(9, 6, { mine: true }));
    expect(ids(done)).toEqual([id(1), id(9)]);
    expect(done[1]).toMatchObject({ pending: false, failed: false, photo_url: "blob:preview", file: undefined });
  });
  it("merges into the copy realtime already delivered, keeping the server's expiry", () => {
    const realtime = msg(9, 6, { mine: true, expires_at: at(3600), once: true });
    const list = [msg(1, 0), realtime, local("x", 5, { pending: true })];
    const done = confirmSent(list, "temp-x", msg(9, 6, { mine: true, expires_at: at(9999) }));
    expect(ids(done)).toEqual([id(1), id(9)]);
    expect(done[1]).toMatchObject({ expires_at: at(3600), once: true, pending: false });
  });
});

describe("catch-up cursor and window", () => {
  it("asks for messages after the newest confirmed one, ignoring local ones", () => {
    expect(newestConfirmed([msg(1, 0), msg(2, 10), local("x", 99)])).toEqual({ at: at(10), id: id(2) });
    expect(newestConfirmed([local("x", 1)])).toBeNull();
  });
  it("checks the newest confirmed messages, newest first, capped", () => {
    const list = [msg(1, 0), msg(2, 1), msg(3, 2), local("x", 3)];
    expect(windowIds(list, 2)).toEqual([id(3), id(2)]);
  });
});

describe("reconciling after a gap", () => {
  const base = { messages: [msg(1, 0), msg(2, 10, { pinned_at: null }), msg(3, 20)], reactions: [] as RoomReaction[], otherReadAt: at(5) };

  it("adds missed messages, removes disappeared ones, applies pins and expiry", () => {
    const result = emptyResult({
      messages: [msg(4, 30), msg(5, 40)],
      window: [id(3), id(2), id(1)],
      present: [
        { id: id(1), pinned_at: null, expires_at: null, once: false },
        { id: id(3), pinned_at: at(25), expires_at: at(100), once: true },
      ],
    });
    const out = reconcile(base, result);
    expect(ids(out.messages)).toEqual([id(1), id(3), id(4), id(5)]);
    expect(out.messages[1]).toMatchObject({ pinned_at: at(25), expires_at: at(100), once: true });
  });

  it("keeps messages still sending or failed through a catch-up and through a full reset", () => {
    const state = { ...base, messages: [...base.messages, local("a", 50, { failed: true }), local("b", 60, { pending: true })] };
    const normal = reconcile(
      state,
      emptyResult({
        window: [id(3), id(2), id(1)],
        present: base.messages.map((m) => ({ id: m.id, pinned_at: null, expires_at: null, once: false })),
      }),
    );
    expect(normal.messages.filter(isLocal).map((m) => m.id)).toEqual(["temp-a", "temp-b"]);
    const reset = reconcile(state, emptyResult({ reset: true, messages: [msg(200, 500)] }));
    expect(ids(reset.messages)).toEqual([id(200), "temp-a", "temp-b"]);
  });

  it("doesn't undo a pin this device is still waiting on", () => {
    const pinnedHere = { ...base, messages: [msg(1, 0, { pinned_at: at(60) })] };
    const result = emptyResult({ window: [id(1)], present: [{ id: id(1), pinned_at: null, expires_at: null, once: false }] });
    expect(reconcile(pinnedHere, result, { pins: new Set([id(1)]), reactions: new Set() }).messages[0].pinned_at).toBe(at(60));
    expect(reconcile(pinnedHere, result).messages[0].pinned_at).toBeNull();
  });

  it("replaces reactions on checked messages, so ones removed while away disappear", () => {
    const state = {
      ...base,
      reactions: [
        { message_id: id(1), user_id: "u-other", emoji: "👍" },
        { message_id: id(1), user_id: "u-me", emoji: "❤️" },
        { message_id: "old", user_id: "u-other", emoji: "😂" },
      ],
    };
    const result = emptyResult({
      window: [id(1)],
      present: [{ id: id(1), pinned_at: null, expires_at: null, once: false }],
      reactions: [],
    });
    const out = reconcile(state, result, { pins: new Set(), reactions: new Set([reactionKey(id(1), "u-me")]) });
    // The other person's removal shows; my own change in flight and reactions outside the window stay.
    expect(out.reactions).toEqual([
      { message_id: id(1), user_id: "u-me", emoji: "❤️" },
      { message_id: "old", user_id: "u-other", emoji: "😂" },
    ]);
  });

  it("never moves the other person's read time backwards", () => {
    expect(reconcile(base, emptyResult({ otherReadAt: at(1) })).otherReadAt).toBe(at(5));
    expect(reconcile(base, emptyResult({ otherReadAt: at(9) })).otherReadAt).toBe(at(9));
    expect(laterOf(null, null)).toBeNull();
  });
});

describe("one catch-up at a time", () => {
  it("folds requests made while running into one follow-up", async () => {
    let calls = 0;
    let release: () => void = () => {};
    const runner = createSyncRunner(
      () => {
        calls += 1;
        return new Promise<void>((r) => (release = r));
      },
      { minGapMs: 0 },
    );
    runner.request();
    runner.request();
    runner.request();
    expect(calls).toBe(1);
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(2);
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(2);
  });
  it("waits out the minimum gap and survives a failed run", async () => {
    let now = 0;
    const timers: { fn: () => void; at: number }[] = [];
    let calls = 0;
    const runner = createSyncRunner(
      async () => {
        calls += 1;
        throw new Error("offline");
      },
      { minGapMs: 2000, now: () => now, later: (fn, ms) => timers.push({ fn, at: now + ms }) },
    );
    runner.request();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(1);
    now = 500;
    runner.request();
    runner.request();
    expect(timers).toHaveLength(1);
    expect(timers[0].at).toBe(2000);
    now = 2000;
    timers[0].fn();
    await Promise.resolve();
    expect(calls).toBe(2);
    runner.stop();
    runner.request();
    expect(calls).toBe(2);
  });
});

/**
 * A simulated chat: a server holding the messages, a device that goes offline, and the same
 * catch-up rules as the `syncRoom` action (messages after the cursor, at most SYNC_PAGE, a reset
 * beyond that, and the state of the checked window).
 */
describe("reconnecting after missed messages", () => {
  function server(initial: RoomMessage[]) {
    const rows = [...initial];
    const reactions: RoomReaction[] = [];
    return {
      rows,
      reactions,
      sync(after: SyncCursor, window: string[]): SyncResult {
        const sorted = [...rows].sort(compareMessages);
        const newer = after ? sorted.filter((m) => compareMessages(m, { created_at: after.at, id: after.id }) > 0) : sorted;
        const reset = newer.length > SYNC_PAGE;
        const page = reset ? sorted.slice(-SYNC_PAGE) : newer.slice(0, SYNC_PAGE);
        const present = rows
          .filter((m) => window.includes(m.id))
          .map((m) => ({ id: m.id, pinned_at: m.pinned_at ?? null, expires_at: m.expires_at ?? null, once: Boolean(m.once) }));
        const covered = new Set([...window, ...page.map((m) => m.id)]);
        return { messages: page, reset, window, present, reactions: reactions.filter((r) => covered.has(r.message_id)), otherReadAt: null };
      },
    };
  }

  it("gets every missed message once, in order, keeping what was typed offline", async () => {
    const srv = server([msg(1, 0), msg(2, 10)]);
    let state = { messages: [...srv.rows], reactions: [] as RoomReaction[], otherReadAt: null as string | null };
    // Offline: the other person sends three (two with the same second), pins one, reacts; I type one.
    srv.rows.push(msg(5, 30), msg(4, 30), msg(3, 20));
    srv.rows[0] = { ...srv.rows[0], pinned_at: at(31) };
    srv.reactions.push({ message_id: id(2), user_id: "u-other", emoji: "👍" });
    state.messages = [...state.messages, local("offline", 25, { failed: true })];

    const runner = createSyncRunner(
      async () => {
        state = reconcile(state, srv.sync(newestConfirmed(state.messages), windowIds(state.messages)));
      },
      { minGapMs: 0 },
    );
    // The channel comes back (SUBSCRIBED) and the app returns to the foreground at once.
    runner.request();
    runner.request();
    await new Promise((r) => setTimeout(r, 0));

    expect(ids(state.messages)).toEqual([id(1), id(2), id(3), id(4), id(5), "temp-offline"]);
    expect(state.messages[0].pinned_at).toBe(at(31));
    expect(state.reactions).toEqual([{ message_id: id(2), user_id: "u-other", emoji: "👍" }]);

    // A second catch-up with nothing new changes nothing and adds no duplicates.
    const before = ids(state.messages);
    state = reconcile(state, srv.sync(newestConfirmed(state.messages), windowIds(state.messages)));
    expect(ids(state.messages)).toEqual(before);
  });

  it("drops a friend message that disappeared while away", () => {
    const srv = server([msg(1, 0), msg(2, 10, { once: true })]);
    let state = { messages: [...srv.rows], reactions: [] as RoomReaction[], otherReadAt: null as string | null };
    srv.rows.splice(1, 1);
    state = reconcile(state, srv.sync(newestConfirmed(state.messages), windowIds(state.messages)));
    expect(ids(state.messages)).toEqual([id(1)]);
  });

  it("swaps in the newest page when more than a page was missed, with no gap", () => {
    const srv = server([msg(1, 0)]);
    let state = {
      messages: [...srv.rows, local("offline", 1, { failed: true })],
      reactions: [] as RoomReaction[],
      otherReadAt: null as string | null,
    };
    for (let n = 2; n <= SYNC_PAGE + 20; n++) srv.rows.push(msg(n, n));
    state = reconcile(state, srv.sync(newestConfirmed(state.messages), windowIds(state.messages)));
    const confirmed = state.messages.filter((m) => !isLocal(m));
    expect(confirmed).toHaveLength(SYNC_PAGE);
    expect(confirmed.at(-1)!.id).toBe(id(SYNC_PAGE + 20));
    // Contiguous: no message is missing between the first and last shown.
    const nums = confirmed.map((m) => Number(m.id.slice(-12)));
    expect(nums.every((n, i) => i === 0 || n === nums[i - 1] + 1)).toBe(true);
    expect(state.messages.at(-1)!.id).toBe("temp-offline");
  });
});

describe("offline actions don't break the chat", () => {
  it("turns a network failure into an ordinary failure instead of throwing", async () => {
    const offline = await reach(
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => false,
    );
    expect(offline).toEqual({ ok: false, error: "You're offline. Try again when you're back online." });
    const unreachable = await reach(
      () => Promise.reject(new Error("502")),
      () => true,
    );
    expect(unreachable).toMatchObject({ ok: false, error: expect.stringMatching(/Couldn't reach Perqly/) });
    const fine = await reach(async () => ({ ok: true as const, id: "x" }));
    expect(fine).toEqual({ ok: true, id: "x" });
  });

  it("guards every server action the chat room and its menu wait on", () => {
    const actions = ["sendRoomMessage", "setDisappear", "reactInRoom", "pinMessage", "setChatPref", "reportChat"];
    for (const file of ["chat-room.tsx", "chat-menu.tsx"]) {
      const src = readFileSync(`src/features/chat/room/${file}`, "utf8");
      for (const name of actions) {
        // Never awaited bare: always inside reach(() => ...).
        expect(src).not.toMatch(new RegExp(`await ${name}\\(`));
      }
    }
  });
});

describe("unsent messages survive a reload", () => {
  it("keeps only messages that definitely failed, by person and chat", () => {
    const list = [
      msg(1, 0),
      local("failed", 10, { failed: true, body: "offline test", reply_to: id(1) }),
      local("sending", 11, { pending: true, body: "in flight" }),
    ];
    const raw = serializeUnsent(list);
    const back = restoreUnsent(raw);
    expect(back).toEqual([
      {
        id: "temp-failed",
        mine: true,
        body: "offline test",
        created_at: at(10),
        reply_to: id(1),
        photo_path: null,
        failed: true,
        pending: false,
      },
    ]);
    // Still sending may already have reached the server: never kept, so a retry can't duplicate it.
    expect(raw).not.toContain("in flight");
    expect(unsentKey("shop", "c1", "u1")).not.toBe(unsentKey("shop", "c1", "u2"));
  });

  it("keeps a failed photo message's words but not the photo, and drops a photo-only one", () => {
    const raw = serializeUnsent([
      local("words", 1, { failed: true, body: "look", photo_path: "pending", file: {} as File }),
      local("only", 2, { failed: true, body: "", photo_path: "pending", file: {} as File }),
    ]);
    expect(restoreUnsent(raw).map((m) => [m.id, m.body, m.photo_path])).toEqual([["temp-words", "look", null]]);
  });

  it("clears the store when nothing is unsent, and ignores anything malformed", () => {
    expect(serializeUnsent([msg(1, 0), local("x", 1, { pending: true })])).toBeNull();
    for (const bad of [
      null,
      "",
      "nope",
      "{}",
      '[{"id":"real-id","body":"x","created_at":"2026-11-29T10:00:00Z"}]',
      '[{"id":"temp-a","body":5}]',
    ]) {
      expect(restoreUnsent(bad)).toEqual([]);
    }
  });

  it("a restored message merges after the confirmed ones and survives a catch-up", () => {
    const restored = restoreUnsent(serializeUnsent([local("a", 5, { failed: true, body: "offline test" })]));
    let state = {
      messages: mergeMessages([msg(1, 0), msg(2, 10)], restored),
      reactions: [] as RoomReaction[],
      otherReadAt: null as string | null,
    };
    state = reconcile(
      state,
      emptyResult({
        messages: [msg(3, 20)],
        window: [id(2), id(1)],
        present: [1, 2].map((n) => ({ id: id(n), pinned_at: null, expires_at: null, once: false })),
      }),
    );
    expect(ids(state.messages)).toEqual([id(1), id(2), id(3), "temp-a"]);
  });
});
