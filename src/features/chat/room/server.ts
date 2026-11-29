import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseEnv } from "@/lib/env";
import { toRoomMessage, type RoomKind, type RoomMe, type RoomMessage, type RoomReaction } from "./model";
import { applySigning, signPhotoPaths } from "./photo-links";
import { SYNC_PAGE, type PresentRow, type SyncCursor } from "./sync";

export { PHOTO_URL_SECONDS } from "./photo-links";

const TABLES = {
  shop: { messages: "messages", chatColumn: "conversation_id", sender: "sender_side", reactions: "message_reactions", extra: "" },
  friend: {
    messages: "friend_messages",
    chatColumn: "chat_id",
    sender: "sender_id",
    reactions: "friend_message_reactions",
    extra: ", expires_at, once",
  },
} as const;

/** How many of the newest messages a chat opens with. */
export const ROOM_FIRST_PAGE = 200;

type Raw = Parameters<typeof toRoomMessage>[0];
const columns = (kind: RoomKind) => {
  const t = TABLES[kind];
  return `id, ${t.sender}, body, created_at, reply_to, photo_path, pinned_at${t.extra}`;
};

export type RoomLoad = { ok: true; messages: RoomMessage[]; reactions: RoomReaction[] } | { ok: false };

/**
 * The newest messages (oldest first), their reactions and photo links. Row security limits it to
 * the chat's people. A failed message query is reported, never shown as an empty chat.
 */
export async function loadRoom(kind: RoomKind, chatId: string, me: RoomMe): Promise<RoomLoad> {
  if (!hasSupabaseEnv()) return { ok: true, messages: [], reactions: [] };
  const supabase = await createClient();
  const page = await newestPage(supabase, kind, chatId, me, ROOM_FIRST_PAGE);
  if (!page.ok) return { ok: false };
  if (page.messages.length === 0) return { ok: true, messages: [], reactions: [] };
  const [reactions, messages] = await Promise.all([
    reactionsFor(
      supabase,
      kind,
      page.messages.map((m) => m.id),
    ),
    withPhotoLinks(supabase, page.messages),
  ]);
  // Reactions are a detail: if they fail twice the chat still opens, and the next catch-up fills them in.
  return { ok: true, messages, reactions: reactions ?? [] };
}

/** The newest `limit` messages, oldest first. */
export async function newestPage(supabase: SupabaseClient, kind: RoomKind, chatId: string, me: RoomMe, limit: number) {
  const t = TABLES[kind];
  const { data, error } = await supabase
    .from(t.messages)
    .select(columns(kind))
    .eq(t.chatColumn, chatId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("[chat] message query failed", error.code);
    return { ok: false as const };
  }
  const rows = ((data ?? []) as unknown as Raw[]).reverse();
  return { ok: true as const, messages: rows.map((r) => toRoomMessage(r, me)) };
}

/** Messages after a cursor, oldest first: up to SYNC_PAGE, plus whether there were more. */
export async function messagesAfter(supabase: SupabaseClient, kind: RoomKind, chatId: string, me: RoomMe, after: NonNullable<SyncCursor>) {
  const t = TABLES[kind];
  // Strictly after (created_at, id): later times, or the same time with a larger id.
  const { data, error } = await supabase
    .from(t.messages)
    .select(columns(kind))
    .eq(t.chatColumn, chatId)
    // The cursor is validated by the caller (an ISO time and a uuid); quoted for PostgREST's filter syntax.
    .or(`created_at.gt."${after.at}",and(created_at.eq."${after.at}",id.gt.${after.id})`)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(SYNC_PAGE + 1);
  if (error) {
    console.error("[chat] catch-up query failed", error.code);
    return { ok: false as const };
  }
  const rows = (data ?? []) as unknown as Raw[];
  return { ok: true as const, more: rows.length > SYNC_PAGE, messages: rows.slice(0, SYNC_PAGE).map((r) => toRoomMessage(r, me)) };
}

/** Which of these messages still exist, with their pin and expiry. */
export async function presentIn(supabase: SupabaseClient, kind: RoomKind, chatId: string, ids: string[]) {
  if (ids.length === 0) return { ok: true as const, rows: [] as PresentRow[] };
  const t = TABLES[kind];
  const { data, error } = await supabase
    .from(t.messages)
    .select(kind === "friend" ? "id, pinned_at, expires_at, once" : "id, pinned_at")
    .eq(t.chatColumn, chatId)
    .in("id", ids);
  if (error) {
    console.error("[chat] window query failed", error.code);
    return { ok: false as const };
  }
  const rows = ((data ?? []) as unknown as Partial<PresentRow>[]).map((r) => ({
    id: r.id!,
    pinned_at: r.pinned_at ?? null,
    expires_at: r.expires_at ?? null,
    once: Boolean(r.once),
  }));
  return { ok: true as const, rows };
}

/** Current reactions on these messages; tried twice, null if both fail. */
export async function reactionsFor(supabase: SupabaseClient, kind: RoomKind, ids: string[]): Promise<RoomReaction[] | null> {
  if (ids.length === 0) return [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase
      .from(TABLES[kind].reactions)
      .select("message_id, user_id, emoji")
      .in("message_id", ids)
      .not("emoji", "is", null);
    if (!error) return (data ?? []) as RoomReaction[];
    console.error("[chat] reactions query failed", error.code);
  }
  return null;
}

/** Signs the messages' photos as the signed-in person; anything refused shows as unavailable. */
export async function withPhotoLinks(supabase: SupabaseClient, messages: RoomMessage[]) {
  const paths = [...new Set(messages.flatMap((m) => (m.photo_path ? [m.photo_path] : [])))];
  if (paths.length === 0) return messages;
  const signing = await signPhotoPaths((p, s) => supabase.storage.from("chat-photos").createSignedUrls(p, s), paths, Date.now());
  return applySigning(messages, signing);
}

/** When a just-sent message was saved, from the database's own clock. */
export async function createdAtOf(supabase: SupabaseClient, kind: RoomKind, id: string) {
  const { data } = await supabase.from(TABLES[kind].messages).select("created_at").eq("id", id).maybeSingle();
  return (data as { created_at?: string } | null)?.created_at ?? null;
}

export type ChatPref = { kind: RoomKind; chat_id: string; muted: boolean; archived_at: string | null };

/** My mute and archive settings for every chat that has any. */
export async function getMyChatPrefs(): Promise<ChatPref[]> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("chat_prefs").select("kind, chat_id, muted, archived_at");
  return (data ?? []) as ChatPref[];
}

/** My settings for one chat. */
export async function getChatPref(kind: RoomKind, chatId: string) {
  if (!hasSupabaseEnv()) return { muted: false, archived: false };
  const supabase = await createClient();
  const { data } = await supabase.from("chat_prefs").select("muted, archived_at").eq("kind", kind).eq("chat_id", chatId).maybeSingle();
  return { muted: Boolean(data?.muted), archived: Boolean(data?.archived_at) };
}
