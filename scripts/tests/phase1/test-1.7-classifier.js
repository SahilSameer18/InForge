import assert from "node:assert/strict";
import prisma from "../../../server/src/lib/prisma.js";
import { classifyEmail } from "../../../server/src/services/classifier.service.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";

export async function run() {
  console.log("--- Running Test 1.7: Tier-1 Deterministic Classifier Engine & Sync Persistence ---");

  let testUser;
  let testAccount;

  try {
    // ------------------------------------------------------------------------
    // UNIT TEST SUITE: 11 Fixtures & Precedence Tests
    // ------------------------------------------------------------------------

    // 1. SECURITY_ALERT
    const secRes = classifyEmail({
      subject: "Your Google Account verification code is 849201",
      sender: "Google <no-reply@accounts.google.com>",
      senderDomain: "accounts.google.com",
      snippet: "Use 849201 to verify your identity.",
    });
    assert.equal(secRes.category, "PROTECTED");
    assert.equal(secRes.isProtected, true);
    assert.equal(secRes.protectedCategory, "SECURITY_ALERT");
    assert.equal(secRes.confidence, 1.0);
    console.log("  [1/12] Security alert (2FA / verification code): PASSED");

    // 2. FINANCIAL
    const finRes = classifyEmail({
      subject: "Your Chase monthly account statement is available",
      sender: "Chase Banking <no-reply@chase.com>",
      senderDomain: "chase.com",
      snippet: "View your electronic checking account statement.",
    });
    assert.equal(finRes.category, "PROTECTED");
    assert.equal(finRes.isProtected, true);
    assert.equal(finRes.protectedCategory, "FINANCIAL");
    assert.equal(finRes.confidence, 1.0);
    console.log("  [2/12] Financial statement & banking notice: PASSED");

    // 3. LEGAL
    const legalRes = classifyEmail({
      subject: "Notice of Court Summons and Legal Proceeding",
      sender: "Legal Department <clerk@districtcourt.org>",
      senderDomain: "districtcourt.org",
      snippet: "Please find attached the official summons and deposition notice.",
    });
    assert.equal(legalRes.category, "PROTECTED");
    assert.equal(legalRes.isProtected, true);
    assert.equal(legalRes.protectedCategory, "LEGAL");
    console.log("  [3/12] Legal summons & court notice: PASSED");

    // 4. EMPLOYMENT
    const empRes = classifyEmail({
      subject: "Employment Offer Letter & Compensation Package",
      sender: "HR Talent <hr@innovatetech.io>",
      senderDomain: "innovatetech.io",
      snippet: "We are thrilled to extend an offer letter for the Senior Systems Engineer role.",
    });
    assert.equal(empRes.category, "PROTECTED");
    assert.equal(empRes.isProtected, true);
    assert.equal(empRes.protectedCategory, "EMPLOYMENT");
    console.log("  [4/12] Employment offer letter & payroll records: PASSED");

    // 5. GOVERNMENT
    const govRes = classifyEmail({
      subject: "Official DMV Notice: Vehicle Registration Renewal",
      sender: "State DMV <notifications@dmv.ca.gov>",
      senderDomain: "dmv.ca.gov",
      snippet: "Your annual vehicle registration renewal is due on October 15.",
    });
    assert.equal(govRes.category, "PROTECTED");
    assert.equal(govRes.isProtected, true);
    assert.equal(govRes.protectedCategory, "GOVERNMENT");
    console.log("  [5/12] Government agency (.gov / DMV) correspondence: PASSED");

    // 6. RECEIPT (Stripe / Invoice)
    const receiptRes = classifyEmail({
      subject: "Your invoice #INV-2026-09 is ready",
      sender: "Stripe Billing <invoices@stripe.com>",
      senderDomain: "stripe.com",
      snippet: "Payment received for your monthly subscription. Download your invoice.",
    });
    assert.equal(receiptRes.category, "RECEIPT");
    assert.equal(receiptRes.isProtected, false);
    assert.equal(receiptRes.protectedCategory, null);
    console.log("  [6/12] Transactional receipt & billing invoice: PASSED");

    // 7. RECEIPT (Order / Shipping Confirmation)
    const orderRes = classifyEmail({
      subject: "Order Confirmation: Your Amazon.com order #112-984",
      sender: "Amazon.com <auto-confirm@amazon.com>",
      senderDomain: "amazon.com",
      snippet: "Thanks for your order. We will notify you when items ship.",
    });
    assert.equal(orderRes.category, "RECEIPT");
    assert.equal(orderRes.isProtected, false);
    assert.equal(orderRes.protectedCategory, null);
    console.log("  [7/12] E-commerce order confirmation & shipping tracking: PASSED");

    // 8. NEWSLETTER (List-Unsubscribe header present)
    const newsRes = classifyEmail({
      subject: "The Pragmatic Engineer: Issue #142",
      sender: "Gergely Orosz <gergely@substack.com>",
      senderDomain: "substack.com",
      snippet: "Deep dive into distributed systems engineering.",
      hasUnsubscribe: true,
      listUnsubscribe: "<mailto:unsubscribe@substack.com>",
    });
    assert.equal(newsRes.category, "NEWSLETTER");
    assert.equal(newsRes.isProtected, false);
    assert.equal(newsRes.protectedCategory, null);
    console.log("  [8/12] Newsletter via List-Unsubscribe header & ESP domain: PASSED");

    // 9. NEWSLETTER (Precedence: bulk / list)
    const bulkRes = classifyEmail({
      subject: "Weekly Tech Digest",
      sender: "Developer Weekly <news@developerweekly.org>",
      senderDomain: "developerweekly.org",
      snippet: "Here is your weekly roundup of developer news.",
      precedence: "bulk",
    });
    assert.equal(bulkRes.category, "NEWSLETTER");
    assert.equal(bulkRes.isProtected, false);
    assert.equal(bulkRes.protectedCategory, null);
    console.log("  [9/12] Bulk newsletter via Precedence: bulk header: PASSED");

    // 10. PERSONAL (Direct interpersonal human email)
    const personalRes = classifyEmail({
      subject: "Re: Lunch next Tuesday?",
      sender: "Sarah Miller <sarah.miller@gmail.com>",
      senderDomain: "gmail.com",
      snippet: "Sounds great, let's meet at the downtown cafe around 12:30pm!",
    });
    assert.equal(personalRes.category, "PERSONAL");
    assert.equal(personalRes.isProtected, false);
    assert.equal(personalRes.protectedCategory, null);
    console.log("  [10/12] Personal human conversation (Re: / webmail without automated headers): PASSED");

    // 11. RULE 1 PRECEDENCE CONFLICT TEST
    // When an email has both security/financial keywords AND marketing/unsubscribe signals,
    // Rule 1 MUST strictly win.
    const conflictRes = classifyEmail({
      subject: "Security Alert: New sign-in attempt on your Chase banking account",
      sender: "Chase Security <security@chase.com>",
      senderDomain: "chase.com",
      snippet: "An unfamiliar device logged in. If this was not you, reset your password immediately.",
      hasUnsubscribe: true, // Has unsubscribe header (e.g. from service mailer)
      listUnsubscribe: "<https://chase.com/optout>",
      precedence: "bulk",
    });
    assert.equal(
      conflictRes.category,
      "PROTECTED",
      "Rule 1 PROTECTED must strictly override List-Unsubscribe / bulk precedence"
    );
    assert.equal(conflictRes.isProtected, true);
    assert.equal(conflictRes.protectedCategory, "SECURITY_ALERT");
    console.log("  [11/12] Rule 1 Priority Conflict Test (Security beats Newsletter & Bulk): PASSED");

    // ------------------------------------------------------------------------
    // LIVE NEON POSTGRESQL SYNC PERSISTENCE TEST
    // ------------------------------------------------------------------------
    console.log("  Verifying live Neon PostgreSQL database persistence...");

    const fixture = await createTestUserWithAccount({
      prefix: "classifier_test",
      status: "CONNECTED",
      historyId: "2000",
    });
    testUser = fixture.user;
    testAccount = fixture.account;

    // Simulate batch ingestion through sync service logic
    const testMessages = [
      {
        id: `msg_sec_${Date.now()}`,
        threadId: `th_${Date.now()}_1`,
        sender: "Security Alert <security@chase.com>",
        senderDomain: "chase.com",
        subject: "Chase Alert: Immediate password reset required",
        snippet: "Suspicious login attempt detected on your bank account.",
        receivedAt: new Date(),
        labels: ["INBOX", "UNREAD"],
        hasUnsubscribe: true, // Should still be PROTECTED!
        listUnsubscribe: "<mailto:unsub@chase.com>",
      },
      {
        id: `msg_rcpt_${Date.now()}`,
        threadId: `th_${Date.now()}_2`,
        sender: "Stripe Invoicing <invoices@stripe.com>",
        senderDomain: "stripe.com",
        subject: "Your invoice for September 2026",
        snippet: "Thank you for your payment.",
        receivedAt: new Date(),
        labels: ["INBOX"],
        hasUnsubscribe: false,
        listUnsubscribe: null,
      },
      {
        id: `msg_news_${Date.now()}`,
        threadId: `th_${Date.now()}_3`,
        sender: "Tech Weekly <news@substack.com>",
        senderDomain: "substack.com",
        subject: "The Future of Distributed Databases",
        snippet: "In this week's issue we explore Postgres scaling.",
        receivedAt: new Date(),
        labels: ["INBOX"],
        hasUnsubscribe: true,
        listUnsubscribe: "<https://substack.com/unsub>",
      },
    ];

    // Persist via transaction with classification
    await prisma.$transaction(
      testMessages.map((msg) => {
        const cl = classifyEmail(msg);
        return prisma.emailRecord.create({
          data: {
            id: msg.id,
            accountId: testAccount.id,
            threadId: msg.threadId,
            sender: msg.sender,
            senderDomain: msg.senderDomain,
            subject: msg.subject,
            snippet: msg.snippet,
            receivedAt: msg.receivedAt,
            labels: msg.labels,
            hasUnsubscribe: msg.hasUnsubscribe,
            category: cl.category,
            isProtected: cl.isProtected,
            protectedCategory: cl.protectedCategory,
          },
        });
      })
    );

    // Query back from Neon DB to assert fields were persisted
    const savedRecords = await prisma.emailRecord.findMany({
      where: { accountId: testAccount.id },
      orderBy: { id: "asc" },
    });

    assert.equal(savedRecords.length, 3, "Expected exactly 3 persisted email records in Neon DB");

    const savedSec = savedRecords.find((r) => r.id === testMessages[0].id);
    const savedRcpt = savedRecords.find((r) => r.id === testMessages[1].id);
    const savedNews = savedRecords.find((r) => r.id === testMessages[2].id);

    assert.ok(savedSec, "Security email must exist in Neon DB");
    assert.equal(savedSec.category, "PROTECTED");
    assert.equal(savedSec.isProtected, true);
    assert.equal(savedSec.protectedCategory, "SECURITY_ALERT");

    assert.ok(savedRcpt, "Receipt email must exist in Neon DB");
    assert.equal(savedRcpt.category, "RECEIPT");
    assert.equal(savedRcpt.isProtected, false);
    assert.equal(savedRcpt.protectedCategory, null);

    assert.ok(savedNews, "Newsletter email must exist in Neon DB");
    assert.equal(savedNews.category, "NEWSLETTER");
    assert.equal(savedNews.isProtected, false);
    assert.equal(savedNews.protectedCategory, null);

    console.log("  [12/12] Live Neon DB persistence for category, isProtected, and protectedCategory: PASSED");
    console.log("Test 1.7: All 12 assertions passed cleanly! \u2705\n");
  } finally {
    // Cleanup Neon test entities
    if (testUser) {
      await cleanupTestEntities({ userIds: [testUser.id] });
    }
  }
}
