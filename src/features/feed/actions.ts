"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/features/auth/types";
import { feedErrorMessage } from "./types";

const uuid = z.uuid();
const unavailable: FormState = { status: "error", message: "This isn't available in this environment yet." };

const postSchema = z.object({
  body: z.string().trim().min(1, "Write something first.").max(1000, "Keep it under 1,000 characters."),
  audience: z.enum(["everyone", "campus", "friends"]),
  kind: z.enum(["text", "poll"]),
  options: z.array(z.string().trim().max(60, "Each option is up to 60 characters.")).max(4),
});

/** New post: text, or a poll with 2 to 4 options. Goes to Home when it's posted. */
export async function createPost(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = postSchema.safeParse({
    body: formData.get("body") ?? "",
    audience: formData.get("audience") ?? "everyone",
    kind: formData.get("kind") ?? "text",
    options: formData.getAll("option").map(String),
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Check your post." };
  const options = parsed.data.options.filter(Boolean);
  if (parsed.data.kind === "poll" && options.length < 2) return { status: "error", message: "A poll needs at least 2 options." };
  if (!hasSupabaseEnv()) return unavailable;
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_social_post", {
    p_body: parsed.data.body,
    p_audience: parsed.data.audience,
    p_comments_enabled: true,
    p_poll_options: parsed.data.kind === "poll" ? options : null,
  });
  if (error) return { status: "error", message: feedErrorMessage(error.message) };
  revalidatePath("/student");
  redirect("/student");
}

async function call(fn: string, args: Record<string, unknown>, postId: string): Promise<{ ok: boolean; message?: string }> {
  if (!hasSupabaseEnv()) return { ok: false, message: unavailable.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, message: feedErrorMessage(error.message) };
  revalidatePath(`/student/posts/${postId}`);
  return { ok: true };
}

export async function toggleLike(postId: string) {
  if (!uuid.safeParse(postId).success) return { ok: false };
  return call("toggle_social_post_like", { p_post_id: postId }, postId);
}

export async function votePoll(postId: string, optionId: string) {
  if (!uuid.safeParse(postId).success || !uuid.safeParse(optionId).success) return { ok: false };
  return call("vote_social_poll", { p_post_id: postId, p_option_id: optionId }, postId);
}

export async function deletePost(postId: string) {
  if (!uuid.safeParse(postId).success) return { ok: false };
  const result = await call("delete_social_post", { p_post_id: postId }, postId);
  if (result.ok) revalidatePath("/student");
  return result;
}

const commentSchema = z.object({
  postId: uuid,
  body: z.string().trim().min(1, "Write a comment first.").max(500, "Keep it under 500 characters."),
  parentId: uuid.optional(),
});

export async function addComment(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = commentSchema.safeParse({
    postId: formData.get("postId"),
    body: formData.get("body") ?? "",
    parentId: formData.get("parentId") || undefined,
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Check your comment." };
  const result = await call(
    "add_social_comment",
    { p_post_id: parsed.data.postId, p_body: parsed.data.body, p_parent_id: parsed.data.parentId ?? null },
    parsed.data.postId,
  );
  return result.ok ? { status: "success" } : { status: "error", message: result.message ?? "Try again." };
}

const reportSchema = z.object({
  postId: uuid,
  reason: z.enum(["harassment", "hate", "sexual", "spam", "under_18", "danger", "other"]),
});

export async function reportPost(postId: string, reason: string) {
  const parsed = reportSchema.safeParse({ postId, reason });
  if (!parsed.success) return { ok: false, message: "Pick a reason." };
  return call("report_social_post", { p_post_id: parsed.data.postId, p_reason: parsed.data.reason }, parsed.data.postId);
}
