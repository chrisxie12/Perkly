import { Skeleton } from "@/components/ui/skeleton";
import { EventCardSkeleton } from "@/features/events/components/event-skeletons";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading your events">
      <Skeleton className="mb-4 h-5 w-20" />
      <Skeleton className="h-10 w-48" />
      <div className="mt-6 mb-6 flex gap-2 overflow-hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-32 shrink-0 rounded-full" />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <EventCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}
