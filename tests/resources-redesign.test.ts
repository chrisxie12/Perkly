import { describe, expect, it } from "vitest";
import { TONES, readToneIndex, slugToneIndex, toneIndex } from "@/features/resources/tones";
import { actionLabel, deckOrder, resourceSchema, resourcesHref, type Resource } from "@/features/resources/model";

function res(slug: string, over: Partial<Resource> = {}): Resource {
  return resourceSchema.parse({
    id: `00000000-0000-4000-8000-${slug.padStart(12, "0").slice(-12)}`,
    slug,
    name: `Resource ${slug}`,
    provider: "Provider",
    category: "developer_tools",
    offer_type: "free_for_students",
    offer_label: null,
    summary: "A summary.",
    description: null,
    benefits: [],
    requirements_note: null,
    eligibility: "confirmed",
    availability: "ghana",
    needs_school_email: false,
    needs_student_proof: false,
    needs_institution_listed: false,
    needs_payment_card: false,
    min_age: null,
    official_url: "https://example.com",
    source_url: null,
    checked_on: "2026-11-24",
    featured: false,
    status: "published",
    published_at: "2026-11-24T10:00:00Z",
    updated_at: "2026-11-24T10:00:00Z",
    logo_path: null,
    cover_path: null,
    ...over,
  });
}

describe("colour blocks", () => {
  it("cycles purple, yellow, charcoal, lime so neighbours always differ", () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => TONES[toneIndex(i)].name)).toEqual(["purple", "yellow", "charcoal", "lime", "purple", "yellow"]);
    for (let i = 0; i < 40; i++) expect(toneIndex(i)).not.toBe(toneIndex(i + 1));
  });
  it("keeps the colour you tapped on the detail page, and checks it", () => {
    expect(readToneIndex("2", "github-pack")).toBe(2);
    expect(readToneIndex(["3"], "github-pack")).toBe(3);
    expect(readToneIndex("9", "github-pack")).toBe(slugToneIndex("github-pack"));
    expect(readToneIndex("<b>", "github-pack")).toBe(slugToneIndex("github-pack"));
    expect(readToneIndex(undefined, "github-pack")).toBe(slugToneIndex("github-pack"));
  });
  it("gives a resource opened directly the same colour every time", () => {
    expect(slugToneIndex("notion-education")).toBe(slugToneIndex("notion-education"));
    for (const s of ["a", "github-pack", "x".repeat(60)]) expect(slugToneIndex(s)).toBeGreaterThanOrEqual(0);
    for (const s of ["a", "github-pack", "x".repeat(60)]) expect(slugToneIndex(s)).toBeLessThan(TONES.length);
  });
});

describe("the list", () => {
  it("puts featured resources first only when browsing", () => {
    const list = [res("a"), res("b", { featured: true }), res("c"), res("d", { featured: true })];
    expect(deckOrder(list, true).map((r) => r.slug)).toEqual(["b", "d", "a", "c"]);
    expect(deckOrder(list, false).map((r) => r.slug)).toEqual(["a", "b", "c", "d"]);
  });
  it("builds addresses that keep the other choices", () => {
    expect(resourcesHref({})).toBe("/student/resources");
    expect(resourcesHref({ q: "github", category: "developer_tools" })).toBe("/student/resources?q=github&category=developer_tools");
    expect(resourcesHref({ filter: "ghana" })).toBe("/student/resources?filter=ghana");
  });
});

describe("the detail button", () => {
  it("says what it does: every resource opens its official site", () => {
    expect(actionLabel({ category: "career_internships" })).toBe("View the opportunity");
    expect(actionLabel({ category: "developer_tools" })).toBe("Visit the official site");
  });
});
