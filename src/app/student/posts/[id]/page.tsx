import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AreaShell } from "@/components/layout/area-shell";
import { ScreenHeader } from "@/components/student/screen-header";
import { getPost, listComments } from "@/features/feed/queries";
import { PostCard } from "@/features/feed/components/post-card";
import { CommentForm } from "@/features/feed/components/comment-form";
import { Avatar } from "@/features/feed/components/avatar";
import { ago } from "@/features/students/app/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Post", robots: { index: false } };

/** A post and its comments, as in the Post design. */
export default async function PostPage({ params }: PageProps<"/student/posts/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [post, comments] = await Promise.all([getPost(id), listComments(id)]);
  if (!post) notFound();

  return (
    <AreaShell area="student">
      <ScreenHeader
        back="/student"
        title={<span className="font-serif text-2xl font-black">Post</span>}
        className="sticky top-[var(--frame-top)] z-20 -mt-6 mb-4 rounded-[1.75rem] pt-2 pb-2 md:pt-2"
      />
      <div className="mx-auto flex max-w-2xl flex-col gap-3.5">
        <PostCard post={post} linked={false} />
        <h2 className="font-serif text-xl font-black text-ink-900">{post.comments === 1 ? "1 comment" : `${post.comments} comments`}</h2>
        {comments.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {comments.map((c) => (
              <li key={c.id} className={cn("flex gap-2.5", c.parent_id && "pl-11")}>
                <Avatar name={c.author.name} seed={c.author.id} size={c.parent_id ? 28 : 34} />
                <div className="min-w-0 flex-1">
                  <div className="rounded-[1.125rem] rounded-bl-md bg-white px-3 py-2.5 text-sm leading-snug text-ink-900 shadow-[0_2px_8px_rgb(42_15_85/0.08)]">
                    <strong className="block font-bold">{c.author.name ?? `@${c.author.username}`}</strong>
                    {c.body}
                  </div>
                  <span className="pl-1.5 text-xs text-ink-600">{ago(c.created_at)}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[0.9375rem] text-ink-600">{post.comments_enabled ? "No comments yet. Say something." : "Comments are off."}</p>
        )}
        {post.comments_enabled && <CommentForm postId={post.id} />}
      </div>
    </AreaShell>
  );
}
