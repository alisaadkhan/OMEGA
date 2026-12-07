import { assertTruncatableTestDatabaseUrl, ownerQuery } from "../src/testing";
import { migrate } from "../src/migrate";
import { testCaPem } from "../src/testing";

export default async function setup(): Promise<void> {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url) throw new Error("TEST_DATABASE_URL is not set. Add the test project's session pooler URL to .env.");
  await migrate(assertTruncatableTestDatabaseUrl(url), { caPem: testCaPem() });
  // Test fixture: the credit tests compute balances from a 200-credit trial (the allowance before 0050). The shipped
  // allowance, 1,000 (owner plan table 7 Dec), is asserted against migration 0123 in trial-allowance.test.ts and
  // used by trials.int.test.ts, which sets it for its own run.
  await ownerQuery(`update platform.billing_settings set trial_credits = 200`);
  // Test fixture: a search costs exactly 50 (the price before 0127), so the credit tests keep exact balances. The
  // shipped range, 50 to 200 drawn per search (owner, 7 Dec), is tested in creators/search-charge.int.test.ts.
  await ownerQuery(`update platform.credit_action_costs set credits = 50 where action = 'search_existing'; update platform.billing_settings set search_min_credits = 50`);
}
