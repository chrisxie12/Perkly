import Link from "next/link";
import { ChevronRight, GraduationCap, MessageCircle, Sparkles, Users, type LucideIcon } from "lucide-react";

function Card({ href, icon: Icon, title, body }: { href: string; icon: LucideIcon; title: string; body: string }) {
  return (
    <Link
      href={href}
      className="press flex items-center gap-3 rounded-[1.375rem] bg-white p-4 shadow-[0_2px_10px_rgb(42_15_85/0.08)] hover:bg-white/80"
    >
      <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl bg-blue-100 text-blue-800">
        <Icon className="size-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-extrabold text-ink-900">{title}</span>
        <span className="mt-0.5 block text-sm text-ink-600">{body}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-600" aria-hidden />
    </Link>
  );
}

/**
 * Home while Deals are paused, until the feed arrives: where to go next.
 * Only links to places this person can open right now.
 */
export function SocialHome({ name, campus, friends }: { name: string | null; campus: boolean; friends: boolean }) {
  return (
    <div className="max-w-2xl">
      <p className="font-serif text-xl font-bold text-blue-500">Hey{name ? "," : ""}</p>
      <h1 className="font-serif text-[2.25rem] leading-tight font-black tracking-[-0.03em] text-ink-900">{name ?? "there"}</h1>
      <div className="mt-5 flex flex-col gap-2">
        {friends && <Card href="/student/friends" icon={Users} title="Find your people" body="People from your school and SHS." />}
        <Card href="/student/messages" icon={MessageCircle} title="Chats" body="Your conversations." />
        {campus && <Card href="/student/campus" icon={GraduationCap} title="Campus" body="Events and groups at your school." />}
      </div>
      <div className="mt-5 flex items-start gap-3 rounded-[1.375rem] border-2 border-dashed border-blue-200 bg-white/60 p-4">
        <Sparkles className="mt-0.5 size-5 shrink-0 text-blue-500" aria-hidden />
        <p className="text-sm leading-relaxed text-ink-700">
          Posts are coming to Home soon. You&apos;ll share updates, photos and polls with your school here.
        </p>
      </div>
    </div>
  );
}
