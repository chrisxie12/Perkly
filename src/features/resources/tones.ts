/**
 * The Resources colour blocks: Perqly Purple, warm yellow, charcoal and soft lime, used in that
 * order down the list so neighbouring cards always differ. The card passes its colour to the
 * detail page (?c=), so the page you open is the colour you tapped. Fixed colours, the same in
 * light and dark mode; text colours chosen for contrast on each (all ≥ 4.5:1).
 */
export const TONES = [
  {
    name: "purple",
    card: "bg-[#6d28d9] text-white",
    muted: "text-white/75",
    // White text all the way down, so this hero stays saturated and ends in a rounded edge.
    hero: "from-[#6d28d9] to-[#7c3aed] rounded-b-[2.25rem]",
    heroText: "text-white",
    heroMuted: "text-white/80",
    ring: "",
  },
  {
    name: "yellow",
    card: "bg-[#ffc83d] text-[#1a1523]",
    muted: "text-[#1a1523]/70",
    hero: "from-[#ffc83d] via-[#ffd975] to-[#fff6dc]",
    heroText: "text-[#1a1523]",
    heroMuted: "text-[#1a1523]/70",
    ring: "",
  },
  {
    name: "charcoal",
    card: "bg-[#1c1924] text-white",
    muted: "text-white/70",
    hero: "from-[#1c1924] to-[#2c2738] rounded-b-[2.25rem]",
    heroText: "text-white",
    heroMuted: "text-white/75",
    // Charcoal on a dark page needs an edge.
    ring: "dark:ring-1 dark:ring-white/12",
  },
  {
    name: "lime",
    card: "bg-[#c8dc8a] text-[#1a1523]",
    muted: "text-[#1a1523]/70",
    hero: "from-[#c8dc8a] via-[#d8e6a8] to-[#f3f7e4]",
    heroText: "text-[#1a1523]",
    heroMuted: "text-[#1a1523]/70",
    ring: "",
  },
] as const;
export type Tone = (typeof TONES)[number];

/** The colour for the nth card in a list. */
export const toneIndex = (i: number) => ((i % TONES.length) + TONES.length) % TONES.length;

/** A stable colour for a resource opened directly (no ?c=): from its slug. */
export function slugToneIndex(slug: string): number {
  let h = 0;
  for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return toneIndex(Math.abs(h));
}

/** The ?c= value on a detail link, checked; falls back to the slug's colour. */
export function readToneIndex(param: string | string[] | undefined, slug: string): number {
  const v = Array.isArray(param) ? param[0] : param;
  return v !== undefined && /^[0-3]$/.test(v) ? Number(v) : slugToneIndex(slug);
}
