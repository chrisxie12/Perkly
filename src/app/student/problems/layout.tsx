import { redirect } from "next/navigation";

/** Deals are gone from the student app (Perqly is now the student social app): this old Deals page sends people Home. */
export default function DealsGone() {
  redirect("/student");
}
