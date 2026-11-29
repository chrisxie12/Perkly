/**
 * Chat photos are private: the page shows them through short-lived signed links, made as the
 * signed-in person so Storage's own read rule (private.can_read_chat_photo) decides every time,
 * including every refresh. A link can't be withdrawn once made, so links are kept short and renewed.
 */
import type { RoomMessage } from "./model";

/** How long a signed photo link works: 10 minutes. */
export const PHOTO_URL_SECONDS = 600;
/** Renew a link this long before it stops working. */
export const PHOTO_REFRESH_MARGIN_MS = 2 * 60_000;
/** At most one renewal call this often per open chat (a failed image can ask sooner, once). */
export const PHOTO_REFRESH_GAP_MS = 60_000;

export type SignedLink = { url: string; expiresAt: number };
export type Signing = { links: Map<string, SignedLink>; refused: Set<string> };

/** When a link made now stops working. */
export const expiryFrom = (now: number) => now + PHOTO_URL_SECONDS * 1000;

/** Photos whose link is missing or about to stop working (refused ones wait for the next catch-up). */
export function dueForRefresh(messages: RoomMessage[], now: number, margin = PHOTO_REFRESH_MARGIN_MS) {
  const paths = new Set<string>();
  for (const m of messages) {
    if (!m.photo_path || m.photo_path === "pending" || m.pending || m.failed || m.photo_refused) continue;
    // A local preview (blob:) needs no signing until the message is confirmed and reloaded.
    if (m.photo_url?.startsWith("blob:")) continue;
    if (!m.photo_url || !m.photo_expires_at || m.photo_expires_at - now <= margin) paths.add(m.photo_path);
  }
  return [...paths];
}

type SignResult = { path: string | null; signedUrl: string | null; error: string | null }[] | null;
type Signer = (paths: string[], seconds: number) => Promise<{ data: SignResult; error: unknown }>;

/**
 * Signs many paths in one call. Paths the server didn't return a link for are "refused": the
 * person may no longer see them. A failed call as a whole refuses nothing (it's retried later).
 */
export async function signPhotoPaths(sign: Signer, paths: string[], now: number): Promise<Signing> {
  const links = new Map<string, SignedLink>();
  const refused = new Set<string>();
  if (paths.length === 0) return { links, refused };
  const { data, error } = await sign(paths, PHOTO_URL_SECONDS);
  if (error || !data) return { links, refused };
  const expiresAt = expiryFrom(now);
  for (const s of data) {
    if (s.path && s.signedUrl && !s.error) links.set(s.path, { url: s.signedUrl, expiresAt });
  }
  for (const p of paths) if (!links.has(p)) refused.add(p);
  return { links, refused };
}

/** Puts new links (and refusals) onto the messages that use those photos. */
export function applySigning(messages: RoomMessage[], signing: Signing) {
  if (signing.links.size === 0 && signing.refused.size === 0) return messages;
  return messages.map((m) => {
    if (!m.photo_path) return m;
    const link = signing.links.get(m.photo_path);
    if (link) return { ...m, photo_url: link.url, photo_expires_at: link.expiresAt, photo_refused: false };
    if (signing.refused.has(m.photo_path)) return { ...m, photo_url: null, photo_expires_at: null, photo_refused: true };
    return m;
  });
}

/** Storage's "already exists" answer to an upload: an earlier try of the same message's upload landed. */
export function isDuplicate(error: { message?: string; statusCode?: string | number; error?: string } | null | undefined) {
  if (!error) return false;
  return String(error.statusCode ?? "") === "409" || /already exists|duplicate/i.test(`${error.message ?? ""} ${error.error ?? ""}`);
}

/** After a catch-up, refused photos get one more try (access may have come back, e.g. after unblocking). */
export function clearRefusals(messages: RoomMessage[]) {
  return messages.some((m) => m.photo_refused) ? messages.map((m) => (m.photo_refused ? { ...m, photo_refused: false } : m)) : messages;
}
