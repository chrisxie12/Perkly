export type PostAuthor = {
  id: string;
  name: string | null;
  username: string | null;
  avatar_path: string | null;
  level: string | null;
  shs: string | null;
  fresher: boolean;
  school: string | null;
};

export type PollOption = { id: string; label: string; votes: number };
export type Poll = { closes_at: string; open: boolean; total: number; voted: string | null; options: PollOption[] };

export type Post = {
  id: string;
  body: string;
  audience: "everyone" | "campus" | "friends";
  comments_enabled: boolean;
  created_at: string;
  edited: boolean;
  removed: boolean;
  mine: boolean;
  can_edit: boolean;
  author: PostAuthor;
  likes: number;
  liked: boolean;
  comments: number;
  poll: Poll | null;
};

export type PostComment = {
  id: string;
  body: string;
  created_at: string;
  parent_id: string | null;
  mine: boolean;
  can_delete: boolean;
  author: { id: string; name: string | null; username: string | null; avatar_path: string | null };
};

const ERRORS: Record<string, string> = {
  feature_paused: "Posts aren't switched on yet.",
  setup_required: "Finish setting up your profile first.",
  no_school: "Pick a university in your profile to post to My campus.",
  post_invalid: "Write something first (up to 1,000 characters).",
  poll_invalid: "A poll needs 2 to 4 options, each up to 60 characters.",
  poll_closed: "This poll has closed.",
  already_voted: "You've already voted.",
  option_invalid: "Pick one of the options.",
  post_not_found: "This post isn't available.",
  comments_off: "Comments are turned off for this post.",
  comment_invalid: "Write a comment first (up to 500 characters).",
  rate_limited: "You're posting a lot. Try again later.",
};

export function feedErrorMessage(message: string): string {
  const key = Object.keys(ERRORS).find((k) => message.includes(k));
  return key ? ERRORS[key] : "That didn't work. Try again.";
}

const AUDIENCE_LABEL = { everyone: "Everyone", campus: "My campus", friends: "Friends" } as const;
export const audienceLabel = (a: Post["audience"]) => AUDIENCE_LABEL[a];
