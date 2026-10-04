/**
 * Re-ingests recent Gmail messages that are missing from the InForge database, then classifies any
 * email that has no classification yet. Read-only against Gmail; small batches to stay inside quota.
 *   node scripts/reingest-missing.mjs [--account <id>] [--max 250]
 */
import prisma from "../src/lib/prisma.js";
import { getAuthenticatedClient, listMessages, fetchMessageBatch } from "../src/services/gmail.service.js";
import { upsertEmailRecords } from "../src/services/sync.service.js";
import { classifyAndTriageEmail, persistEmailClassificationAndProposals } from "../src/services/classifier.service.js";

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const max = Number(arg("--max", 250));
const accountArg = arg("--account", null);

const accounts = await prisma.emailAccount.findMany({
  where: { status: "CONNECTED", ...(accountArg ? { id: accountArg } : {}) },
  select: { id: true, userId: true },
});

for (const account of accounts) {
  const client = await getAuthenticatedClient(account.id);
  const ids = [];
  let pageToken = null;
  while (ids.length < max) {
    const page = await listMessages(client, { maxResults: Math.min(100, max - ids.length), pageToken, accountId: account.id });
    ids.push(...(page.messages || []).map((m) => m.id));
    pageToken = page.nextPageToken;
    if (!pageToken || !page.messages?.length) break;
  }
  const have = new Set((await prisma.emailRecord.findMany({ where: { accountId: account.id, id: { in: ids } }, select: { id: true } })).map((r) => r.id));
  const missing = ids.filter((id) => !have.has(id));
  console.log(`Account ${account.id}: Gmail lists ${ids.length}, ${missing.length} missing locally`);

  let added = 0;
  for (let i = 0; i < missing.length; i += 20) {
    const fetched = await fetchMessageBatch(client, missing.slice(i, i + 20), account.id, 3);
    added += await upsertEmailRecords(account.id, fetched);
    await new Promise((r) => setTimeout(r, 1500));
  }
  console.log(`  re-ingested ${added}`);

  const policies = await prisma.safetyPolicy.findMany({ where: { userId: account.userId } }).catch(() => null);
  const unclassified = await prisma.emailRecord.findMany({ where: { accountId: account.id, classification: null } });
  let classified = 0;
  for (const email of unclassified) {
    try {
      const triage = await classifyAndTriageEmail({ email, policies });
      await persistEmailClassificationAndProposals({ emailRecordId: email.id, classification: triage.classification, evaluations: triage.evaluations });
      await prisma.emailRecord.update({
        where: { id: email.id },
        data: {
          category: triage.classification.category,
          isProtected: Boolean(triage.classification.isProtected),
          protectedCategory: triage.classification.protectedCategory,
        },
      });
      classified += 1;
    } catch (err) {
      console.warn(`  classify skipped for ${email.id}: ${err.message}`);
    }
  }
  console.log(`  classified ${classified} of ${unclassified.length} unclassified`);
  console.log(`  total emails now: ${await prisma.emailRecord.count({ where: { accountId: account.id } })}`);
}
await prisma.$disconnect();
