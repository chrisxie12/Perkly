import {
  Briefcase,
  CalendarDays,
  Cpu,
  Flag,
  GraduationCap,
  Handshake,
  HeartPulse,
  Lightbulb,
  Music,
  PartyPopper,
  Rocket,
  Trophy,
  UserRoundSearch,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";
import { createElement } from "react";
import { cn } from "@/lib/utils";
import { dateStamp } from "../discovery";

const CATEGORY_ICON: Record<string, LucideIcon> = {
  technology: Cpu,
  business: Briefcase,
  education: GraduationCap,
  career: UserRoundSearch,
  entrepreneurship: Rocket,
  networking: Handshake,
  entertainment: Music,
  social: PartyPopper,
  sports: Trophy,
  leadership: Flag,
  innovation: Lightbulb,
  "health-wellness": HeartPulse,
};

/** The category's icon (a calendar for "other" and anything new). */
export function CategoryIcon({ slug, ...props }: { slug: string | null | undefined } & LucideProps) {
  return createElement(CATEGORY_ICON[slug ?? ""] ?? CalendarDays, props);
}

// Fixed brand colours (Perqly Purple to deep violet, a Perk Orange glow): the poster looks the
// same in light and dark mode, and white text on it passes contrast everywhere.
const FALLBACK_BG =
  "radial-gradient(120% 80% at 100% 0%, rgb(255 107 53 / 0.38), transparent 55%), linear-gradient(155deg, #7c3aed 0%, #5b21b6 45%, #2e1065 100%)";

/** "list" is a small portrait thumbnail on phones and a full-width card poster from 640px up. */
type Size = "thumb" | "list" | "card" | "featured" | "hero";

const FRAME: Record<Size, string> = {
  thumb: "aspect-[4/5] rounded-2xl",
  list: "aspect-[4/5] rounded-2xl sm:aspect-[4/3] sm:rounded-none",
  card: "aspect-[4/3] rounded-t-3xl",
  featured: "aspect-[4/3] md:aspect-[4/5] rounded-3xl",
  hero: "aspect-[4/5] rounded-3xl",
};

export type EventPosterProps = {
  /** A signed URL for the poster, or null for the branded fallback. Never a storage path. */
  url?: string | null;
  title: string;
  /** Words for the branded fallback: the category or kind of event (the card already shows the title). */
  label?: string | null;
  categorySlug?: string | null;
  startsAt?: string;
  timezone?: string;
  size: Size;
  /** Load straight away (the first featured poster); everything else loads lazily. */
  eager?: boolean;
  className?: string;
};

/** The date block in the poster's corner: a ticket stub with the day and month. */
function DateStamp({ startsAt, timezone, size }: { startsAt: string; timezone: string; size: Size }) {
  const d = dateStamp(startsAt, timezone);
  const small = size === "thumb";
  const responsive = size === "list";
  return (
    <span
      aria-hidden
      className={cn(
        "absolute top-2.5 left-2.5 z-10 flex flex-col items-center rounded-xl bg-white text-[#1f2937] shadow-[0_4px_14px_-4px_rgb(15_10_40/0.45)]",
        small || responsive ? "top-2 left-2 min-w-9 px-1.5 py-1" : "min-w-12 px-2 py-1.5",
        responsive && "sm:top-2.5 sm:left-2.5 sm:min-w-12 sm:px-2 sm:py-1.5",
      )}
    >
      <span
        className={cn(
          "leading-none font-semibold text-[#6d28d9]",
          small || responsive ? "text-[10px]" : "text-xs",
          responsive && "sm:text-xs",
        )}
      >
        {d.month}
      </span>
      <span
        className={cn(
          "font-display leading-none font-extrabold tabular-nums",
          small || responsive ? "mt-0.5 text-base" : "mt-1 text-2xl",
          responsive && "sm:mt-1 sm:text-2xl",
        )}
      >
        {d.day}
      </span>
    </span>
  );
}

/**
 * An event's poster, shown whole. Student flyers are usually portrait with their text printed on
 * the image, so it's never cropped: it sits on a blurred, darkened copy of itself (the same file,
 * no extra download). Without a poster: a branded typographic one (the category in big type and
 * its icon), never a stock photo.
 */
export function EventPoster({
  url,
  title,
  label,
  categorySlug,
  startsAt,
  timezone = "Africa/Accra",
  size,
  eager,
  className,
}: EventPosterProps) {
  const small = size === "thumb";
  return (
    <div className={cn("theme-fixed relative isolate overflow-hidden bg-[#2e1065]", FRAME[size], className)}>
      {url ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
          <img
            src={url}
            alt=""
            aria-hidden
            className="absolute inset-0 -z-10 size-full scale-110 object-cover blur-2xl brightness-[0.55]"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
          <img
            src={url}
            alt={`Poster for ${title}`}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className="size-full object-contain"
          />
        </>
      ) : (
        <div aria-hidden className="absolute inset-0 flex flex-col justify-end p-4 text-white" style={{ background: FALLBACK_BG }}>
          <CategoryIcon
            slug={categorySlug}
            className={cn(
              "absolute text-white/15",
              small || size === "list" ? "-right-3 -bottom-3 size-20" : "-right-6 -bottom-6 size-40",
              size === "list" && "sm:-right-6 sm:-bottom-6 sm:size-40",
            )}
            strokeWidth={1.5}
          />
          {!small && label && (
            <p
              className={cn(
                "relative line-clamp-3 font-display leading-[1.05] font-extrabold tracking-tight text-balance",
                size === "list" && "hidden max-w-[85%] text-2xl sm:block",
                size === "card" && "max-w-[85%] text-2xl",
                (size === "featured" || size === "hero") && "max-w-[90%] text-3xl [overflow-wrap:anywhere] md:text-[1.75rem]",
              )}
            >
              {label}
            </p>
          )}
        </div>
      )}
      {startsAt && <DateStamp startsAt={startsAt} timezone={timezone} size={size} />}
    </div>
  );
}
