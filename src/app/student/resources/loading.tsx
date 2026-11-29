import { ResourceDeckSkeleton } from "@/features/resources/components/resource-deck";
import { ResourcePage } from "@/features/resources/components/resource-page";

export default function Loading() {
  return (
    <ResourcePage>
      <div role="status" aria-label="Loading resources" className="grid gap-7 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-12">
        <div className="space-y-3">
          <div className="h-11 w-48 animate-pulse rounded-2xl bg-[#1a1523]/10 motion-reduce:animate-none dark:bg-white/10" />
          <div className="h-11 w-56 animate-pulse rounded-2xl bg-[#1a1523]/10 motion-reduce:animate-none dark:bg-white/10" />
          <div className="h-4 w-64 max-w-full animate-pulse rounded bg-[#1a1523]/8 motion-reduce:animate-none dark:bg-white/8" />
        </div>
        <ResourceDeckSkeleton />
      </div>
    </ResourcePage>
  );
}
