"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { Heart, MessageCircle, MoreHorizontal, Share2 } from "lucide-react";
import { ago } from "@/features/students/app/format";
import { cn } from "@/lib/utils";
import { deletePost, reportPost, toggleLike, votePoll } from "../actions";
import { audienceLabel, type Poll, type Post } from "../types";
import { Avatar, SchoolTag } from "./avatar";

function hoursLeft(iso: string) {
  const h = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 3_600_000));
  return h < 1 ? "closes soon" : `${h}h left`;
}

function PollView({ postId, poll }: { postId: string; poll: Poll }) {
  const [state, setState] = useState(poll);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const showResults = state.voted !== null || !state.open;
  const top = Math.max(...state.options.map((o) => o.votes), 0);
  return (
    <div className="flex flex-col gap-1.5 text-sm text-ink-900">
      {state.options.map((o) => {
        const pct = state.total > 0 ? Math.round((o.votes / state.total) * 100) : 0;
        const mine = state.voted === o.id;
        if (!showResults)
          return (
            <button
              key={o.id}
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const r = await votePoll(postId, o.id);
                  if (!r.ok) return setError(r.message ?? "Try again.");
                  setState((s) => ({
                    ...s,
                    voted: o.id,
                    total: s.total + 1,
                    options: s.options.map((x) => (x.id === o.id ? { ...x, votes: x.votes + 1 } : x)),
                  }));
                })
              }
              className="press rounded-[0.875rem] border-2 border-blue-100 bg-white px-3.5 py-2.5 text-left font-semibold hover:border-blue-200"
            >
              {o.label}
            </button>
          );
        return (
          <div key={o.id} className="relative overflow-hidden rounded-[0.875rem] bg-blue-50 px-3.5 py-2.5">
            <div
              aria-hidden
              className={cn("absolute inset-y-0 left-0", o.votes === top && top > 0 ? "bg-blue-200" : "bg-blue-100")}
              style={{ width: `${pct}%` }}
            />
            <div className={cn("relative flex justify-between gap-3", o.votes === top && top > 0 && "font-bold")}>
              <span>
                {o.label}
                {mine && " ✓"}
              </span>
              <span className="font-bold">{pct}%</span>
            </div>
          </div>
        );
      })}
      <span className="text-xs text-ink-600">
        {state.total} {state.total === 1 ? "vote" : "votes"} · {state.open ? hoursLeft(state.closes_at) : "closed"}
      </span>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** One post, as in the Home feed design: author, school tag, text or poll, likes, comments, share. */
export function PostCard({ post, linked = true }: { post: Post; linked?: boolean }) {
  const [liked, setLiked] = useOptimistic(post.liked);
  const [likes, setLikes] = useOptimistic(post.likes);
  const [, start] = useTransition();
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  if (gone) return null;
  const href = `/student/posts/${post.id}`;
  const kind = post.poll ? "Poll" : audienceLabel(post.audience);

  return (
    <article className="flex flex-col gap-2.5 rounded-[1.625rem] bg-white p-3.5 shadow-[0_8px_24px_rgb(42_15_85/0.1)]">
      <div className="flex items-center gap-2.5">
        <Avatar name={post.author.name} seed={post.author.id} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-[0.9375rem] font-bold text-ink-900">{post.author.name ?? `@${post.author.username}`}</span>
            <SchoolTag school={post.author.school} fresher={post.author.fresher} />
          </div>
          <span className="text-xs text-ink-600">
            {kind} · {ago(post.created_at)}
            {post.edited && " · edited"}
          </span>
        </div>
        <div className="relative">
          <button
            type="button"
            aria-label="More"
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
            className="grid size-9 place-items-center rounded-full text-ink-600 hover:bg-blue-50"
          >
            <MoreHorizontal className="size-5" aria-hidden />
          </button>
          {menu && (
            <div className="absolute right-0 z-10 mt-1 flex w-48 flex-col rounded-2xl bg-white p-1.5 shadow-lift ring-1 ring-blue-100">
              {post.mine ? (
                <button
                  type="button"
                  className="rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-red-700 hover:bg-red-50"
                  onClick={() =>
                    start(async () => {
                      if (!confirm("Delete this post?")) return;
                      const r = await deletePost(post.id);
                      if (r.ok) setGone(true);
                      else setNote(r.message ?? "Try again.");
                    })
                  }
                >
                  Delete post
                </button>
              ) : (
                (["spam", "harassment", "hate", "sexual", "danger", "under_18", "other"] as const).map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    className="rounded-xl px-3 py-2 text-left text-sm font-semibold text-ink-900 hover:bg-blue-50"
                    onClick={() =>
                      start(async () => {
                        const r = await reportPost(post.id, reason);
                        setMenu(false);
                        setNote(r.ok ? "Thanks. Perqly will look at this post." : (r.message ?? "Try again."));
                      })
                    }
                  >
                    Report: {REASONS[reason]}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {linked ? (
        <Link href={href} className="text-[0.9375rem] leading-relaxed whitespace-pre-line text-ink-900">
          {post.body}
        </Link>
      ) : (
        <p className="text-[0.9375rem] leading-relaxed whitespace-pre-line text-ink-900">{post.body}</p>
      )}
      {post.poll && <PollView postId={post.id} poll={post.poll} />}

      <div className="flex gap-1.5">
        <button
          type="button"
          aria-pressed={liked}
          onClick={() =>
            start(async () => {
              setLiked(!liked);
              setLikes(likes + (liked ? -1 : 1));
              await toggleLike(post.id);
            })
          }
          className={cn(
            "press flex h-[2.375rem] items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-bold",
            liked ? "bg-[#FFE3D6] text-[#B83F14]" : "bg-blue-50 text-ink-900",
          )}
        >
          <Heart className={cn("size-[1.125rem]", liked && "fill-orange-500 text-orange-500")} aria-hidden />
          {likes}
          <span className="sr-only">{liked ? "Unlike" : "Like"}</span>
        </button>
        {post.comments_enabled && (
          <Link
            href={href}
            className="press flex h-[2.375rem] items-center gap-1.5 rounded-full bg-blue-50 px-3 text-[0.8125rem] font-bold text-ink-900"
          >
            <MessageCircle className="size-[1.125rem]" aria-hidden />
            {post.comments}
            <span className="sr-only">comments</span>
          </Link>
        )}
        <button
          type="button"
          aria-label="Share"
          onClick={async () => {
            const url = `${location.origin}${href}`;
            try {
              if (navigator.share) await navigator.share({ url });
              else {
                await navigator.clipboard.writeText(url);
                setNote("Link copied.");
              }
            } catch {
              /* closed the share sheet */
            }
          }}
          className="press ml-auto grid size-[2.375rem] place-items-center rounded-full bg-blue-50 text-ink-900"
        >
          <Share2 className="size-[1.125rem]" aria-hidden />
        </button>
      </div>
      {note && (
        <p role="status" className="text-sm text-ink-700">
          {note}
        </p>
      )}
    </article>
  );
}

const REASONS = {
  spam: "spam",
  harassment: "bullying",
  hate: "hate",
  sexual: "sexual content",
  danger: "dangerous",
  under_18: "under 18",
  other: "something else",
} as const;
