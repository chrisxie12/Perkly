"use server";

import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { deliverNotificationsSoon } from "@/lib/notifications/dispatch";
import type { RoomKind, RoomMe } from "./model";
import { isEmoji } from "./emoji";
import { createdAtOf, messagesAfter, newestPage, presentIn, reactionsFor, withPhotoLinks } from "./server";
import { SYNC_PAGE, SYNC_WINDOW, type SyncResult } from "./sync";
import { getConversation } from "../queries";
import { getFriendChat } from "@/features/friends/queries";

const uuid = z.string().uuid();
const kind = z.enum(["shop", "friend"]);
const photoPath = z
  .string()
  .regex(/^(shop|friend)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|jpg|png)$/)
  .nullable();

// Longer codes first: the lookup matches the first key the error contains.
const ERRORS: Record<string, string> = {
  chat_blocked_by_student: "This student has blocked your business, so you can't send messages.",
  chat_blocked_by_you: "You've blocked this business. Unblock it to send a message.",
  chat_blocked: "This business isn't taking messages from you.",
  not_friends: "You can only message friends. This chat is closed.",
  message_invalid: "Write a message of up to 1,000 characters.",
  reply_invalid: "That message can't be replied to any more.",
  photo_invalid: "That photo didn't upload. Try again.",
  reaction_invalid: "Reactions can only be emoji.",
  rate_limited: "You're going too fast. Wait a minute and try again.",
  forbidden: "You can't write in this chat.",
  not_a_student: "Set up your student profile first, then you can message businesses.",
};

function errorCode(error: { message?: string } | null) {
  return Object.keys(ERRORS).find((k) => error?.message?.includes(k));
}

function messageFor(error: { message?: string } | null) {
  const key = errorCode(error);
  return key ? ERRORS[key] : "Couldn't send. Check your connection and try again.";
}

export type RoomSendResult = { ok: true; id: string; createdAt: string } | { ok: false; error: string; code?: string };

export async function sendRoomMessage(
  k: RoomKind,
  chatId: string,
  body: string,
  replyTo: string | null,
  photo: string | null,
): Promise<RoomSendResult> {
  if (!kind.safeParse(k).success || !uuid.safeParse(chatId).success) return { ok: false, error: ERRORS.forbidden };
  if (replyTo !== null && !uuid.safeParse(replyTo).success) return { ok: false, error: ERRORS.reply_invalid };
  if (!photoPath.safeParse(photo).success) return { ok: false, error: ERRORS.photo_invalid };
  const text = body.trim();
  if (text.length > 1000 || (text.length === 0 && !photo)) return { ok: false, error: ERRORS.message_invalid };
  if (!hasSupabaseEnv()) return { ok: false, error: "This isn't available in this environment yet." };
  const supabase = await createClient();
  const { data, error } =
    k === "shop"
      ? await supabase.rpc("send_message", { p_conversation_id: chatId, p_body: text, p_reply_to: replyTo, p_photo_path: photo })
      : await supabase.rpc("send_friend_message", { p_chat_id: chatId, p_body: text, p_reply_to: replyTo, p_photo_path: photo });
  if (error || !data) return { ok: false, error: messageFor(error), code: errorCode(error) };
  deliverNotificationsSoon();
  // The database's own time, so the message sorts the same on every device.
  const createdAt = (await createdAtOf(supabase, k, data as string)) ?? new Date().toISOString();
  return { ok: true, id: data as string, createdAt };
}

const cursor = z.object({ at: z.string().datetime({ offset: true }), id: z.string().uuid() }).nullable();
const windowList = z.array(z.string().uuid()).max(SYNC_WINDOW);

export type RoomSyncResult = ({ ok: true } & SyncResult & { canSend: boolean; anyBlock: boolean }) | { ok: false; closed?: boolean };

/**
 * Catch-up after a reconnect or coming back to the app: messages after the newest one this
 * device has, and the current state of the newest messages it shows. Everything is read as
 * the signed-in person, through row security; who "me" is comes from the session, not the client.
 */
export async function syncRoom(k: RoomKind, chatId: string, after: unknown, window: unknown): Promise<RoomSyncResult> {
  const parsedCursor = cursor.safeParse(after);
  const parsedWindow = windowList.safeParse(window);
  if (!kind.safeParse(k).success || !uuid.safeParse(chatId).success || !parsedCursor.success || !parsedWindow.success) {
    return { ok: false };
  }
  if (!hasSupabaseEnv()) return { ok: false };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return { ok: false };

  // Who I am in this chat, the other person's read time, and whether I can still write.
  let me: RoomMe;
  let otherReadAt: string | null;
  let canSend: boolean;
  let anyBlock: boolean;
  if (k === "shop") {
    const chat = await getConversation(chatId);
    if (!chat) return { ok: false, closed: true };
    me = { kind: "shop", side: chat.side, userId };
    otherReadAt = chat.other_read_at ?? null;
    canSend = !(chat.side === "student" ? chat.blocked || chat.blocked_by_student : chat.blocked_by_student);
    anyBlock = Boolean(chat.blocked || chat.blocked_by_student);
  } else {
    const chat = await getFriendChat(chatId);
    if (!chat) return { ok: false, closed: true };
    me = { kind: "friend", userId };
    otherReadAt = chat.other_read_at ?? null;
    canSend = chat.can_send;
    anyBlock = !chat.can_send;
  }

  const ids = parsedWindow.data;
  const from = parsedCursor.data;
  const [fresh, present] = await Promise.all([
    from ? messagesAfter(supabase, k, chatId, me, from) : newestPage(supabase, k, chatId, me, SYNC_PAGE),
    presentIn(supabase, k, chatId, ids),
  ]);
  if (!fresh.ok || !present.ok) return { ok: false };
  const reset = Boolean((fresh as { more?: boolean }).more);
  const incoming = reset ? await newestPage(supabase, k, chatId, me, SYNC_PAGE) : fresh;
  if (!incoming.ok) return { ok: false };

  const [reactions, messages] = await Promise.all([
    reactionsFor(supabase, k, [...ids, ...incoming.messages.map((m) => m.id)]),
    withPhotoLinks(supabase, incoming.messages),
  ]);
  if (reactions === null) return { ok: false };

  return {
    ok: true,
    messages,
    reset,
    window: ids,
    present: present.rows,
    reactions,
    otherReadAt,
    canSend,
    anyBlock,
  };
}

export async function reactInRoom(k: RoomKind, messageId: string, emoji: string | null): Promise<{ ok: boolean; error?: string }> {
  if (!kind.safeParse(k).success || !uuid.safeParse(messageId).success) return { ok: false, error: ERRORS.forbidden };
  if (emoji !== null && !isEmoji(emoji)) return { ok: false, error: ERRORS.reaction_invalid };
  if (!hasSupabaseEnv()) return { ok: false, error: "This isn't available in this environment yet." };
  const supabase = await createClient();
  const { error } = await supabase.rpc(k === "shop" ? "react_to_message" : "react_to_friend_message", {
    p_message_id: messageId,
    p_emoji: emoji,
  });
  return error ? { ok: false, error: messageFor(error) } : { ok: true };
}

const disappearMode = z.enum(["24h", "12h", "seen"]);

/** Friend chats: when messages disappear. Applies to messages sent from now on. */
export async function setDisappear(chatId: string, mode: string): Promise<{ ok: boolean; error?: string }> {
  if (!uuid.safeParse(chatId).success || !disappearMode.safeParse(mode).success) return { ok: false, error: ERRORS.forbidden };
  if (!hasSupabaseEnv()) return { ok: false, error: "This isn't available in this environment yet." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_friend_chat_disappear", { p_chat_id: chatId, p_mode: mode });
  return error ? { ok: false, error: messageFor(error) } : { ok: true };
}

/** Friend chats: leaving the chat ends "after viewing" messages you've opened. */
export async function leaveRoom(chatId: string) {
  if (!uuid.safeParse(chatId).success || !hasSupabaseEnv()) return;
  const supabase = await createClient();
  await supabase.rpc("leave_friend_chat", { p_chat_id: chatId });
}

export async function markRoomRead(k: RoomKind, chatId: string) {
  if (!kind.safeParse(k).success || !uuid.safeParse(chatId).success || !hasSupabaseEnv()) return;
  const supabase = await createClient();
  if (k === "shop") await supabase.rpc("mark_conversation_read", { p_conversation_id: chatId });
  else await supabase.rpc("mark_friend_chat_read", { p_chat_id: chatId });
}

/** Mute or archive a chat for yourself. Pass null to leave a setting as it is. */
export async function setChatPref(k: RoomKind, chatId: string, muted: boolean | null, archived: boolean | null) {
  if (!kind.safeParse(k).success || !uuid.safeParse(chatId).success || !hasSupabaseEnv()) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_chat_pref", { p_kind: k, p_chat_id: chatId, p_muted: muted, p_archived: archived });
  return { ok: !error };
}

const REPORT_REASONS = ["spam", "rude", "scam", "other"] as const;

/** Report a chat to Perqly support. */
export async function reportChat(k: RoomKind, chatId: string, reason: string, details: string): Promise<{ ok: boolean; error?: string }> {
  if (!kind.safeParse(k).success || !uuid.safeParse(chatId).success) return { ok: false, error: ERRORS.forbidden };
  if (!(REPORT_REASONS as readonly string[]).includes(reason)) return { ok: false, error: "Choose what's wrong." };
  if (details.trim().length > 1000) return { ok: false, error: "Keep the details under 1,000 characters." };
  if (!hasSupabaseEnv()) return { ok: false, error: "This isn't available in this environment yet." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("report_chat", {
    p_kind: k,
    p_chat_id: chatId,
    p_reason: reason,
    p_details: details.trim() || null,
  });
  if (!error) return { ok: true };
  if (error.message.includes("rate_limited")) return { ok: false, error: "You've sent several reports today. Try again tomorrow." };
  return { ok: false, error: "That didn't send. Try again." };
}

/** Pin or unpin a message for everyone in the chat. */
export async function pinMessage(k: RoomKind, messageId: string, pin: boolean): Promise<{ ok: boolean; error?: string }> {
  if (!kind.safeParse(k).success || !uuid.safeParse(messageId).success) return { ok: false, error: ERRORS.forbidden };
  if (!hasSupabaseEnv()) return { ok: false, error: "This isn't available in this environment yet." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("pin_message", { p_kind: k, p_message_id: messageId, p_pin: pin });
  return error ? { ok: false, error: messageFor(error) } : { ok: true };
}
