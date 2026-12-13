import { cn } from "@/lib/utils";

const PAIRS = [
  ["bg-[#C9DDF6]", "text-[#123A66]"],
  ["bg-[#D6EBDD]", "text-[#0F4A2C]"],
  ["bg-[#E8D3F2]", "text-[#4A1F63]"],
  ["bg-[#F6D88A]", "text-[#5B3F00]"],
  ["bg-[#FFE3D6]", "text-[#7A2E0E]"],
] as const;

function initials(name: string | null) {
  const parts = (name ?? "?").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "")).toUpperCase();
}

/** A round pastel avatar with initials and a lilac ring, as in the designs. */
export function Avatar({ name, seed, size = 44 }: { name: string | null; seed: string; size?: number }) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  const [bg, fg] = PAIRS[Math.abs(h) % PAIRS.length];
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      className={cn("grid shrink-0 place-items-center rounded-full font-serif font-black ring-3 ring-blue-100", bg, fg)}
    >
      {initials(name)}
    </span>
  );
}

/** The small tag after a name: the school (lilac) or Fresher (yellow). */
export function SchoolTag({ school, fresher }: { school: string | null; fresher: boolean }) {
  if (school)
    return <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold whitespace-nowrap text-blue-800">{school}</span>;
  if (fresher)
    return <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-xs font-bold whitespace-nowrap text-[#7A5200]">Fresher</span>;
  return null;
}
