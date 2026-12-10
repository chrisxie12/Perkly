/** What people see when the database refuses an action because its feature is paused (feature_paused). */
export const DEALS_PAUSED_MESSAGE = "Deals are paused on Perqly for now, so this can't be done. Nothing has been deleted.";
export const BOOKINGS_PAUSED_MESSAGE = "Bookings are paused on Perqly for now, so this can't be done. Nothing has been deleted.";

/** True when a database error is the pause refusal. */
export function isFeaturePaused(message: string | undefined | null): boolean {
  return Boolean(message?.includes("feature_paused"));
}
