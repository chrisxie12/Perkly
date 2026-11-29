import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ hasSupabaseEnv: () => true }));

/** A fake Supabase client: records each query's filters and answers from a script. */
type Answer = { data: unknown; error: { code: string; message?: string } | null };
function fakeClient(answer: (table: string, q: Record<string, unknown[]>) => Answer, sign?: (paths: string[]) => Answer) {
  const log: { table: string; q: Record<string, unknown[]> }[] = [];
  const client = {
    from(table: string) {
      const q: Record<string, unknown[]> = {};
      const builder: Record<string, unknown> = {};
      for (const name of ["select", "eq", "or", "order", "limit", "in", "not", "maybeSingle"]) {
        builder[name] = (...args: unknown[]) => {
          (q[name] ??= []).push(args.length === 1 ? args[0] : args);
          return builder;
        };
      }
      builder.then = (resolve: (a: Answer) => unknown) => {
        log.push({ table, q });
        return Promise.resolve(answer(table, q)).then(resolve);
      };
      return builder;
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => (sign ? sign(paths) : { data: [], error: null }),
      }),
    },
  };
  return { client, log };
}

let current: ReturnType<typeof fakeClient>["client"];
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current }));

const me = { kind: "friend", userId: "u1" } as const;
const row = (id: string, sec: number, extra: Record<string, unknown> = {}) => ({
  id,
  sender_id: "u2",
  body: id,
  created_at: new Date(Date.UTC(2026, 10, 29, 10, 0, sec)).toISOString(),
  reply_to: null,
  photo_path: null,
  pinned_at: null,
  expires_at: null,
  once: false,
  ...extra,
});

describe("opening a chat", () => {
  it("reports a failed message query instead of showing an empty chat", async () => {
    const { client } = fakeClient(() => ({ data: null, error: { code: "57014" } }));
    current = client;
    const { loadRoom } = await import("@/features/chat/room/server");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loadRoom("friend", "c1", me)).toEqual({ ok: false });
    // Only the error code is logged: no message text, ids or content.
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/c1|u1/);
    errors.mockRestore();
  });

  it("still opens if reactions fail twice, with messages oldest first", async () => {
    let reactionTries = 0;
    const { client } = fakeClient((table) => {
      if (table === "friend_message_reactions") {
        reactionTries += 1;
        return { data: null, error: { code: "08006" } };
      }
      return { data: [row("b", 2), row("a", 1)], error: null };
    });
    current = client;
    const { loadRoom } = await import("@/features/chat/room/server");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await loadRoom("friend", "c1", me);
    errors.mockRestore();
    expect(reactionTries).toBe(2);
    expect(out).toMatchObject({ ok: true, reactions: [] });
    expect(out.ok && out.messages.map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("orders by time and then id, so equal timestamps load the same way every time", async () => {
    const { client, log } = fakeClient(() => ({ data: [], error: null }));
    current = client;
    const { loadRoom } = await import("@/features/chat/room/server");
    await loadRoom("shop", "c1", { kind: "shop", side: "student", userId: "u1" });
    expect(log[0].table).toBe("messages");
    expect(log[0].q.order).toEqual([
      ["created_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
  });

  it("marks photos Storage won't sign as unavailable", async () => {
    const { client } = fakeClient(
      (table) =>
        table === "friend_messages" ? { data: [row("a", 1, { photo_path: "friend/x/y/z.webp" })], error: null } : { data: [], error: null },
      () => ({ data: [{ path: "friend/x/y/z.webp", signedUrl: null, error: "not allowed" }], error: null }),
    );
    current = client;
    const { loadRoom } = await import("@/features/chat/room/server");
    const out = await loadRoom("friend", "c1", me);
    expect(out.ok && out.messages[0]).toMatchObject({ photo_url: null, photo_refused: true });
  });
});

describe("catch-up queries", () => {
  it("asks for messages strictly after the cursor, oldest first, one more than a page", async () => {
    const { client, log } = fakeClient(() => ({ data: [], error: null }));
    const { messagesAfter } = await import("@/features/chat/room/server");
    const after = { at: "2026-11-29T10:00:05.123456+00:00", id: "11111111-2222-4333-8444-555555555555" };
    await messagesAfter(client as never, "friend", "c1", me, after);
    const q = log[0].q;
    expect(q.or).toEqual([`created_at.gt."${after.at}",and(created_at.eq."${after.at}",id.gt.${after.id})`]);
    expect(q.order).toEqual([
      ["created_at", { ascending: true }],
      ["id", { ascending: true }],
    ]);
    expect(q.limit).toEqual([101]);
  });

  it("says when more than a page was missed", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => row(`m${i}`, i));
    const { client } = fakeClient(() => ({ data: rows, error: null }));
    const { messagesAfter } = await import("@/features/chat/room/server");
    const out = await messagesAfter(client as never, "friend", "c1", me, {
      at: "2026-11-29T10:00:00Z",
      id: "11111111-2222-4333-8444-555555555555",
    });
    expect(out).toMatchObject({ ok: true, more: true });
    expect(out.ok && out.messages).toHaveLength(100);
  });

  it("reports which window messages still exist, with pins and expiry", async () => {
    const { client, log } = fakeClient(() => ({ data: [{ id: "a", pinned_at: "p", expires_at: "e", once: true }], error: null }));
    const { presentIn } = await import("@/features/chat/room/server");
    const out = await presentIn(client as never, "friend", "c1", ["a", "b"]);
    expect(out).toEqual({ ok: true, rows: [{ id: "a", pinned_at: "p", expires_at: "e", once: true }] });
    expect(log[0].q.eq).toEqual([["chat_id", "c1"]]);
    expect(log[0].q.in).toEqual([["id", ["a", "b"]]]);
  });
});

describe("the catch-up action", () => {
  it("rejects malformed input before touching the database", async () => {
    vi.doMock("@/features/chat/queries", () => ({ getConversation: async () => null }));
    vi.doMock("@/features/friends/queries", () => ({ getFriendChat: async () => null }));
    vi.doMock("@/lib/notifications/dispatch", () => ({ deliverNotificationsSoon: () => {} }));
    const { client, log } = fakeClient(() => ({ data: [], error: null }));
    current = client;
    const { syncRoom } = await import("@/features/chat/room/actions");
    const chat = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(await syncRoom("shop", "not-a-uuid", null, [])).toEqual({ ok: false });
    expect(await syncRoom("group" as never, chat, null, [])).toEqual({ ok: false });
    expect(await syncRoom("shop", chat, { at: "yesterday", id: chat }, [])).toEqual({ ok: false });
    expect(await syncRoom("shop", chat, { at: "2026-11-29T10:00:00Z", id: "x),or(id.gt.0" }, [])).toEqual({ ok: false });
    expect(await syncRoom("shop", chat, null, ["x"])).toEqual({ ok: false });
    expect(
      await syncRoom(
        "shop",
        chat,
        null,
        Array.from({ length: 201 }, () => chat),
      ),
    ).toEqual({ ok: false });
    expect(log).toHaveLength(0);
  });
});
