/**
 * Prepares the local Supabase stack for the signed-link tests (CI's storage job).
 *
 * Reads the local API URL and keys that CI exports from `supabase status -o env`, creates
 * test users through the Auth admin API, gives them their roles as postgres (psql on the
 * local database), enrols a TOTP factor for the people who need aal2, and has a student
 * upload an ID card and selfie into a submitted application.
 *
 * Runs only against a local stack: it refuses any database or API that isn't on localhost.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as OTPAuth from "otpauth";

function env(...names: string[]): string {
  for (const n of names) {
    const v = process.env[n];
    if (v && v.trim() !== "") return v.trim();
  }
  throw new Error(`Missing ${names.join(" or ")}: run \`supabase status -o env\` and export it first.`);
}

export const API_URL = env("SUPABASE_URL", "API_URL");
export const ANON_KEY = env("SUPABASE_ANON_KEY", "ANON_KEY", "PUBLISHABLE_KEY");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY", "SERVICE_ROLE_KEY", "SECRET_KEY");
const DB_URL = env("SUPABASE_DB_URL", "DB_URL");

for (const url of [API_URL, DB_URL]) {
  if (!/(127\.0\.0\.1|localhost)/.test(url)) throw new Error(`Refusing to run against a non-local stack: ${url}`);
}

export const BUCKET = "verification-documents";
const PASSWORD = `Test-${randomUUID()}`;
const admin = createClient(API_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

/** Runs SQL on the local database as postgres and returns the first column of the first row. */
export function sql(statement: string): string {
  return execFileSync("psql", [DB_URL, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", statement], { encoding: "utf8" }).trim();
}

export function setPartnerReview(on: boolean) {
  sql(`update private.app_settings set value = '${on ? 1 : 0}'::jsonb where key = 'pilot.partner_review_enabled'`);
}

/** A signed-in client for a fresh user, with a session at aal1. */
export async function newUser(label: string): Promise<{ id: string; client: SupabaseClient }> {
  const email = `${label}-${randomUUID().slice(0, 8)}@integration.example`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: `${label} Test` },
  });
  if (error || !data.user) throw new Error(`createUser ${label}: ${error?.message}`);
  const client = createClient(API_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const signIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signIn.error) throw new Error(`signIn ${label}: ${signIn.error.message}`);
  return { id: data.user.id, client };
}

/** Enrols and verifies a TOTP factor, which also raises the session to aal2. */
export async function enrolTotp(client: SupabaseClient) {
  const enrol = await client.auth.mfa.enroll({ factorType: "totp" });
  if (enrol.error || !enrol.data) throw new Error(`mfa.enroll: ${enrol.error?.message}`);
  const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(enrol.data.totp.secret) });
  const challenge = await client.auth.mfa.challenge({ factorId: enrol.data.id });
  if (challenge.error || !challenge.data) throw new Error(`mfa.challenge: ${challenge.error?.message}`);
  const verify = await client.auth.mfa.verify({ factorId: enrol.data.id, challengeId: challenge.data.id, code: totp.generate() });
  if (verify.error) throw new Error(`mfa.verify: ${verify.error.message}`);
}

export type Fixture = {
  student: { id: string; client: SupabaseClient };
  partner: { id: string; client: SupabaseClient };
  perqlyReviewer: { id: string; client: SupabaseClient };
  support: { id: string; client: SupabaseClient };
  applicationId: string;
  gctu: string;
};

/** Everyone the tests need, and one submitted application with both documents. */
export async function prepare(): Promise<Fixture> {
  const gctu = sql(`select id from public.institutions where slug = 'gctu'`);
  if (!gctu) throw new Error("GCTU is missing from the local seed");
  sql(`update public.institutions set status = 'pilot' where id = '${gctu}' and status = 'inactive'`);
  setPartnerReview(true);

  const student = await newUser("student");
  const partner = await newUser("partner");
  const perqlyReviewer = await newUser("perqly-reviewer");
  const support = await newUser("support");
  sql(
    `insert into public.institution_reviewers (institution_id, user_id, role, status) values ('${gctu}', '${partner.id}', 'reviewer', 'active')`,
  );
  sql(`insert into public.platform_staff (user_id, role) values ('${perqlyReviewer.id}', 'reviewer'), ('${support.id}', 'support')`);
  for (const p of [partner, perqlyReviewer, support]) await enrolTotp(p.client);

  // The student's application, with both files uploaded through Storage.
  let r = await student.client.rpc("upsert_student_profile", { p_institution_id: gctu });
  if (r.error) throw new Error(`upsert_student_profile: ${r.error.message}`);
  r = await student.client.rpc("start_verification_application");
  if (r.error || !r.data) throw new Error(`start_verification_application: ${r.error?.message}`);
  const applicationId = r.data as string;
  const tinyImage = new Blob([new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])], { type: "image/webp" });
  const idCard = `${student.id}/${applicationId}/id-card.webp`;
  const selfie = `${student.id}/${applicationId}/selfie.webp`;
  for (const path of [idCard, selfie]) {
    const up = await student.client.storage.from(BUCKET).upload(path, tinyImage, { contentType: "image/webp", upsert: true });
    if (up.error) throw new Error(`upload ${path}: ${up.error.message}`);
  }
  r = await student.client.rpc("submit_verification_application", {
    p_application_id: applicationId,
    p_student_id_number: `GCTU/2026/${Math.floor(Math.random() * 9000 + 1000)}`,
    p_id_card_path: idCard,
    p_selfie_path: selfie,
  });
  if (r.error) throw new Error(`submit_verification_application: ${r.error.message}`);

  return { student, partner, perqlyReviewer, support, applicationId, gctu };
}
