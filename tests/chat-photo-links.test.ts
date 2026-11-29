import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  PHOTO_REFRESH_MARGIN_MS,
  PHOTO_URL_SECONDS,
  applySigning,
  clearRefusals,
  dueForRefresh,
  expiryFrom,
  isDuplicate,
  signPhotoPaths,
} from "@/features/chat/room/photo-links";
import { photoPathFor, type RoomMessage } from "@/features/chat/room/model";

const NOW = Date.UTC(2026, 10, 29, 10, 0);
const photo = (id: string, path: string, extra: Partial<RoomMessage> = {}): RoomMessage => ({
  id,
  mine: false,
  body: "",
  created_at: new Date(NOW).toISOString(),
  reply_to: null,
  photo_path: path,
  ...extra,
});

describe("photo link lifetime", () => {
  it("is 10 minutes, and no file still asks for an hour", () => {
    expect(PHOTO_URL_SECONDS).toBe(600);
    expect(expiryFrom(NOW)).toBe(NOW + 600_000);
    for (const f of ["chat-room.tsx", "server.ts", "actions.ts"]) {
      const src = readFileSync(`src/features/chat/room/${f}`, "utf8");
      expect(src).not.toMatch(/createSignedUrls?\([^)]*3600/);
    }
  });
});

describe("which photos need a fresh link", () => {
  it("renews missing links and links about to stop working, before they do", () => {
    const list = [
      photo("a", "p/a", { photo_url: "u", photo_expires_at: NOW + PHOTO_REFRESH_MARGIN_MS + 1 }),
      photo("b", "p/b", { photo_url: "u", photo_expires_at: NOW + PHOTO_REFRESH_MARGIN_MS }),
      photo("c", "p/c", { photo_url: null }),
      photo("d", "p/d", { photo_url: "u", photo_expires_at: NOW - 1 }),
    ];
    expect(dueForRefresh(list, NOW)).toEqual(["p/b", "p/c", "p/d"]);
  });
  it("skips local previews, unsent messages and refused photos (no retry loop)", () => {
    const list = [
      photo("a", "p/a", { photo_url: "blob:x" }),
      photo("b", "pending", { pending: true }),
      photo("c", "p/c", { failed: true }),
      photo("d", "p/d", { photo_refused: true }),
    ];
    expect(dueForRefresh(list, NOW)).toEqual([]);
  });
  it("asks once for a photo shown in two messages", () => {
    expect(dueForRefresh([photo("a", "p/x"), photo("b", "p/x")], NOW)).toEqual(["p/x"]);
  });
});

describe("signing as the signed-in person", () => {
  it("signs everything in one call, for 10 minutes, and marks what Storage refused", async () => {
    const calls: [string[], number][] = [];
    const signing = await signPhotoPaths(
      async (paths, seconds) => {
        calls.push([paths, seconds]);
        return {
          data: [
            { path: "p/ok", signedUrl: "https://signed/ok", error: null },
            { path: "p/no", signedUrl: null, error: "Either the object does not exist or you do not have access" },
          ],
          error: null,
        };
      },
      ["p/ok", "p/no", "p/missing"],
      NOW,
    );
    expect(calls).toEqual([[["p/ok", "p/no", "p/missing"], 600]]);
    expect(signing.links.get("p/ok")).toEqual({ url: "https://signed/ok", expiresAt: NOW + 600_000 });
    expect([...signing.refused].sort()).toEqual(["p/missing", "p/no"]);
  });
  it("refuses nothing when the whole call fails (offline): it's tried again later", async () => {
    const signing = await signPhotoPaths(async () => ({ data: null, error: new Error("network") }), ["p/a"], NOW);
    expect(signing.links.size).toBe(0);
    expect(signing.refused.size).toBe(0);
  });
  it("shows a refused photo as unavailable, and gives it one more try after a catch-up", () => {
    const list = [photo("a", "p/a", { photo_url: "old" }), photo("b", "p/b", { photo_url: "old" })];
    const signed = applySigning(list, { links: new Map([["p/a", { url: "new", expiresAt: 1 }]]), refused: new Set(["p/b"]) });
    expect(signed[0]).toMatchObject({ photo_url: "new", photo_expires_at: 1, photo_refused: false });
    expect(signed[1]).toMatchObject({ photo_url: null, photo_refused: true });
    expect(clearRefusals(signed)[1].photo_refused).toBe(false);
  });
  it("signs only through the person's own session, never a service key", () => {
    for (const f of ["chat-room.tsx", "server.ts", "actions.ts", "photo-links.ts"]) {
      const src = readFileSync(`src/features/chat/room/${f}`, "utf8");
      expect(src).not.toMatch(/createAdminClient|SUPABASE_SECRET_KEY|service_role/);
    }
  });
});

describe("retrying a photo upload", () => {
  it("makes the path once per message, so a retry reuses it", () => {
    const fixed = "11111111-2222-4333-8444-555555555555";
    const chat = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const user = "99999999-8888-4777-8666-555555555555";
    const path = photoPathFor("friend", chat, user, "webp", fixed);
    expect(path).toBe(`friend/${chat}/${user}/${fixed}.webp`);
    expect(photoPathFor("friend", chat, user, "webp", fixed)).toBe(path);
    expect(photoPathFor("friend", chat, user, "webp")).not.toBe(path);
  });
  it("treats Storage's 'already exists' as an upload that landed on an earlier try", () => {
    expect(isDuplicate({ statusCode: "409", message: "x" })).toBe(true);
    expect(isDuplicate({ statusCode: 409 })).toBe(true);
    expect(isDuplicate({ message: "The resource already exists" })).toBe(true);
    expect(isDuplicate({ error: "Duplicate", message: "" })).toBe(true);
    expect(isDuplicate({ statusCode: "403", message: "new row violates row-level security policy" })).toBe(false);
    expect(isDuplicate(null)).toBe(false);
  });
  it("re-uploads once to a fresh path when the server says the photo is gone", () => {
    const src = readFileSync("src/features/chat/room/chat-room.tsx", "utf8");
    expect(src).toMatch(/result\.code === "photo_invalid"/);
    expect(src.match(/uploadPhoto\(true\)/g)).toHaveLength(1);
  });
});
