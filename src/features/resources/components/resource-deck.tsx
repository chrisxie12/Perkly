import Link from "next/link";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { categoryShort, offerLabel, type Resource } from "../model";
import { TONES, toneIndex } from "../tones";
import { LogoCircle } from "./bits";

/** Overlap between stacked cards: each card slides this far under the next one. */
const OVERLAP = "1.75rem";

/**
 * One colour block in the stack. The next card covers its bottom edge, so each card leaves room
 * for that overlap below its content. Featured resources open up a little and show their summary.
 */
function DeckCard({ resource, tone, last }: { resource: Resource; tone: number; last: boolean }) {
  const t = TONES[tone];
  return (
    <Link
      href={`/student/resources/${resource.slug}?c=${tone}`}
      className={cn(
        "theme-fixed group relative block rounded-[2rem] px-5 pt-5 transition-transform duration-150 outline-none",
        "shadow-[0_-10px_28px_-16px_rgb(20_14_35/0.45)] focus-visible:ring-4 focus-visible:ring-[#ff6b35] active:scale-[0.985]",
        "motion-reduce:transition-none motion-reduce:active:scale-100",
        t.card,
        t.ring,
      )}
      style={{ paddingBottom: last ? "1.25rem" : `calc(1.25rem + ${OVERLAP})` }}
    >
      <span className="flex items-center gap-3.5">
        <LogoCircle resource={resource} size="sm" />
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-[0.8125rem] font-medium", t.muted)}>{resource.provider}</span>
          <span className="block text-lg leading-snug font-bold tracking-tight">{resource.name}</span>
        </span>
        <span
          aria-hidden
          className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-[#1a1523] shadow-sm transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
        >
          <ArrowUpRight className="size-5" strokeWidth={2.25} />
        </span>
      </span>
      {resource.featured && <span className="mt-3 line-clamp-2 block text-[0.9375rem] leading-snug">{resource.summary}</span>}
      <span className={cn("mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] font-semibold", t.muted)}>
        {resource.featured && (
          <span className="inline-flex items-center gap-1">
            <Sparkles className="size-3.5" aria-hidden /> Featured
            <span aria-hidden>·</span>
          </span>
        )}
        <span>{offerLabel(resource)}</span>
        <span aria-hidden>·</span>
        <span>{categoryShort(resource.category)}</span>
      </span>
    </Link>
  );
}

/** The stack of colour blocks, in the order given, cycling purple, yellow, charcoal, lime. */
export function ResourceDeck({ resources }: { resources: Resource[] }) {
  return (
    <ul className="isolate">
      {resources.map((r, i) => (
        <li key={r.id} className="relative" style={{ zIndex: i + 1, marginTop: i === 0 ? 0 : `-${OVERLAP}` }}>
          <DeckCard resource={r} tone={toneIndex(i)} last={i === resources.length - 1} />
        </li>
      ))}
    </ul>
  );
}

/** The stack's shape while it loads. */
export function ResourceDeckSkeleton({ count = 6 }: { count?: number }) {
  const shades = ["bg-[#6d28d9]/25", "bg-[#ffc83d]/40", "bg-[#1c1924]/20", "bg-[#c8dc8a]/50"];
  return (
    <ul aria-hidden className="isolate">
      {Array.from({ length: count }, (_, i) => (
        <li
          key={i}
          className={cn("relative h-[6.75rem] animate-pulse rounded-[2rem] motion-reduce:animate-none", shades[i % shades.length])}
          style={{ zIndex: i + 1, marginTop: i === 0 ? 0 : `-${OVERLAP}` }}
        />
      ))}
    </ul>
  );
}
