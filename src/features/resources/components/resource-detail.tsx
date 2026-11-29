import Link from "next/link";
import { ArrowUpRight, BadgeCheck, Check, ChevronLeft, Globe2, HelpCircle, Mail, Tag } from "lucide-react";
import { cn } from "@/lib/utils";
import { ShareButton } from "@/features/students/app/share-button";
import { AVAILABILITY, actionLabel, categoryLabel, formatCheckedOn, offerLabel, requirementLines, type Resource } from "../model";
import type { Tone } from "../tones";
import { CategoryGlyph, LogoCircle } from "./bits";
import { ResourcePage } from "./resource-page";

const roundButton =
  "grid size-12 place-items-center rounded-full bg-white text-[#1a1523] shadow-[0_6px_18px_-10px_rgb(20_14_35/0.5)] transition-colors hover:bg-[#f7f5f0] focus-visible:ring-4 focus-visible:ring-[#6d28d9]/40 focus-visible:outline-none";

/** A white panel with its title in a pill sitting on the top edge. */
function Panel({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="relative mt-9 rounded-[1.75rem] bg-white px-5 pt-8 pb-5 text-[#1a1523] dark:text-white">
      <h2
        id={id}
        className="absolute -top-4 left-1/2 -translate-x-1/2 rounded-full bg-[#f4ecd2] px-4 py-1.5 text-sm font-bold whitespace-nowrap text-[#1a1523] ring-4 ring-[#f4f1ea] dark:ring-[#15121c]"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function Bullets({ items, tick }: { items: string[]; tick?: boolean }) {
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item} className="flex gap-3 text-[0.9375rem] leading-relaxed">
          {tick ? (
            <Check className="mt-0.5 size-5 shrink-0 text-[#4d7c0f] dark:text-[#c8dc8a]" aria-hidden />
          ) : (
            <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-[#1a1523] dark:bg-white" />
          )}
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** One fact under the title: a dark circle with an icon, then the words, on a white pill. */
function Fact({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="theme-fixed flex h-12 shrink-0 items-center gap-2.5 rounded-full bg-white pr-4 pl-1.5 text-sm font-semibold whitespace-nowrap text-[#1a1523] shadow-[0_6px_18px_-12px_rgb(20_14_35/0.45)]">
      <span className="grid size-9 place-items-center rounded-full bg-[#1a1523] text-white [&_svg]:size-4">{icon}</span>
      {children}
    </li>
  );
}

/** The detail screen: colour hero, facts, panels and the big button. */
export function ResourceDetail({ resource: r, tone }: { resource: Resource; tone: Tone }) {
  const checked = formatCheckedOn(r.checked_on);
  const host = new URL(r.official_url).hostname;
  const needs = requirementLines(r);

  return (
    <ResourcePage>
      <div className="mx-auto max-w-2xl">
        {/* The hero: the card's colour, fading into the page. */}
        <header
          className={cn(
            "theme-fixed relative -mx-4 -mt-6 bg-gradient-to-b px-4 pt-4 pb-8 sm:-mx-5 sm:px-5 md:mx-0 md:mt-0 md:rounded-[2.25rem] md:pt-5",
            // In dark mode the light end would sit on a dark page: end the hero as a rounded block instead.
            "dark:rounded-b-[2.25rem]",
            tone.hero,
            tone.heroText,
          )}
        >
          <div className="flex items-center justify-between">
            <Link href="/student/resources" className={roundButton} aria-label="Back to resources">
              <ChevronLeft className="size-6" aria-hidden />
            </Link>
            <ShareButton title={r.name} path={`/student/resources/${r.slug}`} className={roundButton} />
          </div>
          <div className="mt-2 flex flex-col items-center text-center">
            <LogoCircle resource={r} size="lg" className="shadow-[0_10px_30px_-14px_rgb(20_14_35/0.6)]" />
            <p className="mt-4 font-display text-[2rem] leading-tight font-extrabold tracking-tight sm:text-[2.5rem]">{r.provider}</p>
            <h1 className="mt-2 max-w-full rounded-full bg-white/75 px-5 py-2 text-[0.9375rem] font-semibold text-balance text-[#1a1523] backdrop-blur-sm">
              {r.name}
            </h1>
            <p className={cn("mt-3 flex items-center gap-1.5 text-sm font-medium", tone.heroMuted)}>
              <Globe2 className="size-4" aria-hidden /> {AVAILABILITY[r.availability]}
            </p>
          </div>
        </header>

        {/* Facts that exist for every resource, sideways on phones. */}
        <ul
          aria-label="At a glance"
          className="relative z-10 -mx-4 -mt-5 flex [scrollbar-width:none] gap-2.5 overflow-x-auto px-4 pt-1 pb-3 sm:-mx-5 sm:px-5 md:mx-0 md:flex-wrap md:justify-center md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden"
        >
          <Fact icon={<Tag aria-hidden />}>{offerLabel(r)}</Fact>
          <Fact icon={<Mail aria-hidden />}>{r.needs_school_email ? "School email needed" : "No school email needed"}</Fact>
          <Fact icon={r.eligibility === "confirmed" ? <BadgeCheck aria-hidden /> : <HelpCircle aria-hidden />}>
            {r.eligibility === "confirmed" ? `Checked ${checked ?? ""}`.trim() : "Not yet checked"}
          </Fact>
          <Fact icon={<CategoryGlyph category={r.category} />}>{categoryLabel(r.category)}</Fact>
        </ul>

        <Panel id="overview-h" title="Overview">
          <p className="text-[1.0625rem] leading-relaxed">{r.summary}</p>
          {r.description && <p className="mt-3 leading-relaxed text-[#4a4555] dark:text-white/75">{r.description}</p>}
        </Panel>

        {r.benefits.length > 0 && (
          <Panel id="benefits-h" title="What you get">
            <Bullets items={r.benefits} tick />
          </Panel>
        )}

        <Panel id="needs-h" title="What you need">
          <Bullets items={needs} />
          {r.requirements_note && (
            <p className="mt-4 text-[0.9375rem] leading-relaxed text-[#4a4555] dark:text-white/75">{r.requirements_note}</p>
          )}
        </Panel>

        <Panel id="check-h" title={r.eligibility === "confirmed" ? "Checked by Perqly" : "Needs verification"}>
          <p className="text-[0.9375rem] leading-relaxed">
            {r.eligibility === "confirmed" ? (
              <>Perqly checked these details against the provider&apos;s own information on {checked}. Offers can still change.</>
            ) : (
              <>
                Perqly hasn&apos;t confirmed that this works for students in Ghana{checked ? ` (last looked at on ${checked})` : ""}. Check
                the provider&apos;s site before you rely on it.
              </>
            )}
          </p>
          <p className="mt-3 text-[0.8125rem] leading-relaxed text-[#4a4555] dark:text-white/65">
            You&apos;ll leave Perqly for {host}. Perqly isn&apos;t affiliated with {r.provider}.
            {r.source_url && (
              <>
                {" "}
                <a
                  href={r.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#6d28d9] underline underline-offset-2 dark:text-[#c4b5fd]"
                >
                  Where this information comes from
                </a>
                .
              </>
            )}
          </p>
        </Panel>

        {/* The action, kept within thumb reach above the tabs. */}
        <div className="sticky bottom-[calc(var(--frame-bottom,7rem)-0.5rem)] z-10 mt-8 pb-2 md:bottom-4">
          <a
            href={r.official_url}
            target="_blank"
            rel="noopener noreferrer"
            className="theme-fixed flex h-15 w-full items-center justify-center gap-2 rounded-full bg-[#1a1523] text-base font-bold text-white shadow-[0_14px_30px_-12px_rgb(20_14_35/0.7)] transition-transform hover:bg-black focus-visible:ring-4 focus-visible:ring-[#6d28d9]/50 focus-visible:outline-none active:scale-[0.985] motion-reduce:transition-none dark:ring-1 dark:ring-white/15"
          >
            {actionLabel(r)} <ArrowUpRight className="size-5" aria-hidden />
            <span className="sr-only">(opens {host} in a new tab)</span>
          </a>
        </div>
      </div>
    </ResourcePage>
  );
}
