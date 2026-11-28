import { Skeleton } from "@/components/ui/skeleton";

/** A card's shape while the list loads: same sizes as EventCard, so nothing jumps. */
export function EventCardSkeleton() {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 rounded-3xl bg-white p-2.5 ring-1 ring-ink-200 sm:grid-cols-1 sm:gap-0 sm:overflow-hidden sm:p-0">
      <Skeleton className="aspect-[4/5] rounded-2xl sm:aspect-[4/3] sm:rounded-none" />
      <div className="space-y-2 py-1 sm:p-4">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="mt-3 h-4 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    </div>
  );
}

export function EventListSkeleton() {
  return (
    <div role="status" aria-label="Loading events">
      <Skeleton className="mb-4 h-5 w-20" />
      <Skeleton className="h-10 w-40" />
      <Skeleton className="mt-3 mb-8 h-5 w-72 max-w-full" />
      <Skeleton className="mb-8 aspect-[4/3] w-full rounded-[2rem] md:aspect-[21/9]" />
      <Skeleton className="h-12 w-full rounded-full" />
      <div className="mt-3 mb-6 flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-28 shrink-0 rounded-full" />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <EventCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

export function EventPageSkeleton() {
  return (
    <div role="status" aria-label="Loading event" className="grid max-w-5xl gap-6 lg:grid-cols-[1fr_22rem]">
      <div>
        <Skeleton className="mb-4 h-5 w-20" />
        <Skeleton className="aspect-[4/3] w-full rounded-3xl" />
        <Skeleton className="mt-5 h-9 w-3/4" />
        <Skeleton className="mt-3 h-5 w-1/2" />
        <Skeleton className="mt-2 h-5 w-2/3" />
      </div>
      <Skeleton className="h-64 w-full rounded-3xl" />
    </div>
  );
}
