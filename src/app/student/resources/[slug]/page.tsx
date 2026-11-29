import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AreaShell } from "@/components/layout/area-shell";
import { getResource } from "@/features/resources/queries";
import { TONES, readToneIndex } from "@/features/resources/tones";
import { ResourceDetail } from "@/features/resources/components/resource-detail";

export const metadata: Metadata = { title: "Student resource", robots: { index: false } };

export default async function ResourceDetailPage({ params, searchParams }: PageProps<"/student/resources/[slug]">) {
  const { slug } = await params;
  const r = await getResource(slug);
  if (!r) notFound();
  // The colour of the card that was tapped (?c=), or the resource's own colour on a direct link.
  const tone = TONES[readToneIndex((await searchParams).c, r.slug)];
  return (
    <AreaShell area="student">
      <ResourceDetail resource={r} tone={tone} />
    </AreaShell>
  );
}
