import "server-only";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { Post, PostComment } from "./types";

async function rpc<T>(fn: string, args: Record<string, unknown>, fallback: T): Promise<T> {
  if (!hasSupabaseEnv()) return fallback;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error || data == null) return fallback;
  return data as T;
}

export const getFeed = (view: "for_you" | "campus", before?: string) =>
  rpc<Post[]>("social_feed", { p_view: view, p_before: before ?? null, p_limit: 20 }, []);
export const getPost = (id: string) => rpc<Post | null>("get_social_post", { p_post_id: id }, null);
export const listComments = (id: string) => rpc<PostComment[]>("list_social_comments", { p_post_id: id }, []);
export const getUserPosts = (userId: string) => rpc<Post[]>("social_user_posts", { p_user_id: userId, p_limit: 20 }, []);
