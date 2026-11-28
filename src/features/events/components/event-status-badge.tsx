import { Badge, type BadgeProps } from "@/components/ui/badge";
import { STATUS_LABEL } from "../model";

type Variant = NonNullable<BadgeProps["variant"]>;

/** One colour per event status, on the shared Badge. */
export const STATUS_VARIANT: Record<string, Variant> = {
  draft: "outline",
  published: "blue",
  registration_open: "success",
  registration_closed: "orange",
  full: "orange",
  cancelled: "danger",
  completed: "outline",
  archived: "outline",
};

/** The status as the database worked it out ("Registration open", "Full", "Cancelled"…). */
export function EventStatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status] ?? "outline"} className={className}>
      {STATUS_LABEL[status] ?? status}
    </Badge>
  );
}
