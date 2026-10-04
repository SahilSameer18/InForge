/**
 * One-off repair for rows written before the audit fixes (label overwrite, drafts ingested, entity-escaped
 * text, over-eager PROTECTED classification).
 *
 *   node scripts/repair-live-data.mjs            # dry run: prints what WOULD change, writes nothing
 *   node scripts/repair-live-data.mjs --apply    # performs the repair
 *   node scripts/repair-live-data.mjs --apply --account <accountId>
 *
 * Gmail is only READ (message metadata). All writes go to the InForge database. Idempotent: a second run
 * finds nothing to change. Rollback is Neon point-in-time restore to the timestamp printed first.
 */
import prisma from "../src/lib/prisma.js";
import { getAuthenticatedClient, fetchMessageBatch, shouldIngestMessage } from "../src/services/gmail.service.js";
import { classifyEmail, classifyAndTriageEmail, persistEmailClassificationAndProposals } from "../src/services/classifier.service.js";
import { decodeHtmlEntities } from "../src/utils/text.js";

const apply = process.argv.includes("--apply");
const accountArg = process.argv.includes("--account") ? process.argv[process.argv.indexOf("--account") + 1] : null;

const sameSet = (a = [], b = []) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");

async function repairAccount(account) {
  const stats = { checked: 0, labelsFixed: 0, textFixed: 0, deleted: 0, notFoundInGmail: 0, reclassified: 0, proposalsRemoved: 0, proposalsCreated: 0 };
  const before = {
    emails: await prisma.emailRecord.count({ where: { accountId: account.id } }),
    protectedEmails: await prisma.emailRecord.count({ where: { accountId: account.id, isProtected: true } }),
    openProposals: await prisma.actionProposal.count({ where: { email: { accountId: account.id }, status: "PROPOSED" } }),
  };

  const rows = await prisma.emailRecord.findMany({ where: { accountId: account.id } });
  const client = await getAuthenticatedClient(account.id);
  const fresh = new Map((await fetchMessageBatch(client, rows.map((r) => r.id), account.id)).map((m) => [m.id, m]));
  const policies = await prisma.safetyPolicy.findMany({ where: { userId: account.userId } }).catch(() => null);

  for (const row of rows) {
    stats.checked += 1;
    const live = fresh.get(row.id);

    // A failed fetch (quota, network) is NOT proof the message is gone: skip it and report it. Never delete on a miss.
    if (!live) {
      stats.notFoundInGmail += 1;
      continue;
    }
    if (!shouldIngestMessage(live.labels)) {
      stats.deleted += 1;
      if (apply) await prisma.emailRecord.delete({ where: { id: row.id } }).catch(() => {});
      continue;
    }

    const update = {};
    if (!sameSet(row.labels, live.labels)) {
      update.labels = live.labels;
      stats.labelsFixed += 1;
    }
    const subject = decodeHtmlEntities(row.subject);
    const snippet = decodeHtmlEntities(row.snippet);
    if (subject !== row.subject || snippet !== row.snippet) {
      update.subject = subject;
      update.snippet = snippet;
      stats.textFixed += 1;
    }
    if (apply && Object.keys(update).length > 0) {
      await prisma.emailRecord.update({ where: { id: row.id }, data: update });
    }

    // Re-check mail the old broad rules marked protected. Real legal/financial/security signals stay protected.
    if (row.isProtected || row.category === "PROTECTED") {
      const candidate = { ...row, subject, snippet, labels: live.labels };
      const tier1 = classifyEmail(candidate);
      if (tier1.isProtected || tier1.category === "UNCATEGORIZED") continue; // still protected, or needs AI: leave alone
      stats.reclassified += 1;

      const open = await prisma.actionProposal.findMany({ where: { emailId: row.id, status: "PROPOSED" }, select: { id: true } });
      stats.proposalsRemoved += open.length;
      if (!apply) continue;

      await prisma.actionProposal.deleteMany({ where: { id: { in: open.map((p) => p.id) } } });
      const triage = await classifyAndTriageEmail({ email: candidate, policies });
      const result = await persistEmailClassificationAndProposals({
        emailRecordId: row.id,
        classification: triage.classification,
        evaluations: triage.evaluations,
      });
      stats.proposalsCreated += result.proposals.length;
      await prisma.emailRecord.update({
        where: { id: row.id },
        data: {
          category: triage.classification.category,
          isProtected: Boolean(triage.classification.isProtected),
          protectedCategory: triage.classification.protectedCategory,
        },
      });
    }
  }

  const after = apply
    ? {
        emails: await prisma.emailRecord.count({ where: { accountId: account.id } }),
        protectedEmails: await prisma.emailRecord.count({ where: { accountId: account.id, isProtected: true } }),
        openProposals: await prisma.actionProposal.count({ where: { email: { accountId: account.id }, status: "PROPOSED" } }),
      }
    : null;
  return { before, stats, after };
}

async function main() {
  console.log(`Restore point (Neon PITR timestamp): ${new Date().toISOString()}`);
  console.log(apply ? "MODE: APPLY (writing to the database)" : "MODE: DRY RUN (nothing is written)");

  const accounts = await prisma.emailAccount.findMany({
    where: { status: "CONNECTED", ...(accountArg ? { id: accountArg } : {}) },
    select: { id: true, userId: true },
  });
  console.log(`Accounts: ${accounts.length}`);

  for (const account of accounts) {
    const result = await repairAccount(account);
    console.log(`\nAccount ${account.id}`);
    console.log("  before:", result.before);
    console.log("  changes:", result.stats);
    if (result.after) console.log("  after: ", result.after);
  }
}

main()
  .catch((err) => {
    console.error("Repair failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
