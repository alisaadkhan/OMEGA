/**
 * Escrow E2E staff (Stage 3), in the disposable mushin_e2e database only: a CEO (Super Admin), an Admin and a Support
 * account, and signed-in two-factor access tokens for them (15 minutes; run again for new ones, the accounts are reused).
 * Writes <E2E_OUT>/escrow-staff.json for escrow.mjs. Live money is switched on by escrow.mjs as the database owner.
 *   node --env-file-if-exists=.env --import tsx scripts/e2e-customer/escrow-seed.ts   (with scripts/e2e-customer/env.sh sourced)
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { loadApiConfig } from "@mushin/core";
import { createDatabase } from "@mushin/db";
import { createStaffModule, createStaffTokens } from "../../apps/api/src/modules/staff/index";

async function main(): Promise<void> {
  if (!/\/mushin_e2e$/.test(process.env["DATABASE_URL"] ?? "")) throw new Error("escrow-seed runs only against mushin_e2e");
  const config = loadApiConfig(process.env);
  const db = createDatabase(config.databaseUrl, { max: 1, applicationName: "mushin-e2e-escrow-seed", caPem: null });
  try {
    const tokens = createStaffTokens(config.staffJwtSecret);
    const staff = createStaffModule({ db, tokens, encryptionKey: config.dataEncryptionKey });
    const out: Record<string, { id: string; role: string; token: string }> = {};
    for (const [key, role] of [["ceo", "super_admin"], ["admin", "admin"], ["support", "support"]] as const) {
      const email = `escrow-${key}@mushin.test`;
      const [found] = await db.withSystem((tx) => tx.execute<{ id: string }>(sql`select id from staff.staff_users where lower(email) = ${email}`));
      const id = found?.id ?? (await staff.createStaffAccount({ email, name: `Escrow ${key}`, role })).id;
      out[key] = { id, role, token: await tokens.signAccess({ staffId: id, role, factors: ["otp"] }) };
    }
    writeFileSync(join(process.env["E2E_OUT"] ?? join(tmpdir(), "mushin-e2e"), "escrow-staff.json"), JSON.stringify(out));
    console.log(`escrow staff ready: ${Object.keys(out).join(", ")}`);
  } finally {
    await db.close();
  }
}
// This folder's package.json makes .ts files CommonJS, so no top-level await.
main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
