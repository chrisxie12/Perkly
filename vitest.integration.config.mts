import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Integration tests against a running local Supabase stack (CI's storage job). Not part of
// `npm run test`: they need `supabase start` and the keys from `supabase status -o env`.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["tests/integration/**/*.test.ts"], environment: "node", testTimeout: 60_000, hookTimeout: 120_000 },
});
