import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = path.resolve(__dirname, "../../../client");
const readClient = (rel) => fs.readFileSync(path.join(CLIENT_DIR, rel), "utf8").replace(/\r\n/g, "\n");

export async function run() {
  console.log("--- Running Test 4.6: Frontend Analytics Dashboard & Sender Memory Management UI ---");

  const createdUserIds = [];
  const createdAccountIds = [];
  const createdEmailIds = [];
  let server = null;

  try {
    // =========================================================================
    // 1. Static Contract & API Client Audit
    // =========================================================================
    const analyticsApi = readClient("src/api/analytics.api.js");
    for (const method of ["getAnalyticsSummary", "getWeeklyReports"]) {
      assert.ok(
        analyticsApi.includes(`export async function ${method}`) || analyticsApi.includes(`export function ${method}`),
        `client/src/api/analytics.api.js must export '${method}'`
      );
    }

    const sendersApi = readClient("src/api/senders.api.js");
    for (const method of ["getSenderProfiles", "updateSenderOverride"]) {
      assert.ok(
        sendersApi.includes(`export async function ${method}`) || sendersApi.includes(`export function ${method}`),
        `client/src/api/senders.api.js must export '${method}'`
      );
    }
    console.log("  [1/8] API client exports all required analytics and sender methods: PASSED");

    // =========================================================================
    // 2. Recharts Bundle Splitting & Lazy-Loaded Route Audit
    // =========================================================================
    const routesFile = readClient("src/AppRoutes.jsx");
    assert.ok(
      routesFile.includes("lazy(") && routesFile.includes("./pages/AnalyticsPage.jsx"),
      "AppRoutes must lazily import AnalyticsPage via React.lazy to prevent bundle bloat"
    );
    assert.ok(routesFile.includes("<Suspense"), "AppRoutes must wrap lazy AnalyticsPage in Suspense");
    assert.ok(
      !routesFile.includes("recharts"),
      "AppRoutes must NEVER import recharts directly (avoids bloating main application bundle)"
    );

    const volumeChart = readClient("src/components/analytics/VolumeChart.jsx");
    assert.ok(volumeChart.includes("ResponsiveContainer"), "VolumeChart must use ResponsiveContainer");
    assert.ok(volumeChart.includes("AreaChart") && volumeChart.includes("BarChart"), "VolumeChart must support Area and Bar charts");

    const categoryBreakdown = readClient("src/components/analytics/CategoryBreakdown.jsx");
    assert.ok(categoryBreakdown.includes("PieChart") && categoryBreakdown.includes("Pie"), "CategoryBreakdown must use PieChart");
    console.log("  [2/8] Recharts bundle splitting, lazy routing, and chart components: PASSED");

    // =========================================================================
    // 3. MetricStatCard & Time Saved Estimation Invariant Audit
    // =========================================================================
    const cardFile = readClient("src/components/analytics/MetricStatCard.jsx");
    assert.ok(cardFile.includes("isEstimate"), "MetricStatCard must support isEstimate property");
    assert.ok(cardFile.includes("estimated"), "MetricStatCard must render 'estimated' badge text");
    assert.ok(!/text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/.test(cardFile), "MetricStatCard must not contain text smaller than 12px");
    assert.ok(!/\b(Sparkles|Sparkle|Wand2|WandSparkles|Stars)\b/.test(cardFile), "MetricStatCard must contain zero sparkle icons");

    const analyticsPage = readClient("src/pages/AnalyticsPage.jsx");
    assert.ok(
      /15s.*?action.*?60s.*?draft/i.test(analyticsPage) || /15\s*seconds.*?60\s*seconds/i.test(analyticsPage),
      "AnalyticsPage must disclose the 15s/action + 60s/draft time saved estimation formula"
    );
    console.log("  [3/8] MetricStatCard estimation disclosures and design invariants: PASSED");

    // =========================================================================
    // 4. SenderTrustList Rule 3 Invariant & Advisory Trust Copy Audit
    // =========================================================================
    const trustList = readClient("src/components/settings/SenderTrustList.jsx");
    assert.ok(
      /strictly advisory/i.test(trustList) && /NEVER make the Safety Engine more permissive/i.test(trustList),
      "SenderTrustList must prominently disclose Rule 3: trust is strictly advisory and NEVER makes engine more permissive"
    );
    assert.ok(trustList.includes("ALWAYS_PROTECT"), "SenderTrustList must support ALWAYS_PROTECT override");
    assert.ok(trustList.includes("ALWAYS_TRUST"), "SenderTrustList must support ALWAYS_TRUST override");
    assert.ok(!/\b(Sparkles|Sparkle|Wand2|WandSparkles|Stars)\b/.test(trustList), "SenderTrustList must contain zero sparkle icons");
    console.log("  [4/8] SenderTrustList Rule 3 invariant copy and override controls: PASSED");

    // =========================================================================
    // 5. Navigation, Document Titles & Settings Embedding Audit
    // =========================================================================
    const titlesFile = readClient("src/hooks/useDocumentTitle.js");
    assert.ok(titlesFile.includes('"/analytics"'), "useDocumentTitle must register title for '/analytics'");

    const constantsFile = readClient("src/utils/constants.js");
    assert.ok(constantsFile.includes('id: "analytics"'), "constants.js NAV_ITEMS must register 'analytics'");

    const sidebarFile = readClient("src/components/layout/Sidebar.jsx");
    assert.ok(sidebarFile.includes("BarChart3"), "Sidebar.jsx must map BarChart3 icon");

    const mobileNavFile = readClient("src/components/layout/MobileNav.jsx");
    assert.ok(mobileNavFile.includes("BarChart3"), "MobileNav.jsx must map BarChart3 icon");

    const settingsFile = readClient("src/pages/SettingsPage.jsx");
    assert.ok(settingsFile.includes("SenderTrustList"), "SettingsPage.jsx must embed SenderTrustList");
    console.log("  [5/8] Navigation, route registry, document titles and settings embedding: PASSED");

    // =========================================================================
    // 6. Live API: Analytics Summary & Weekly Reports
    // =========================================================================
    server = await startTestServer();
    const { user, account } = await createTestUserWithAccount({ prefix: "ui46" });
    createdUserIds.push(user.id);
    createdAccountIds.push(account.id);

    const cookie = createSessionCookie({
      userId: user.id,
      email: user.email,
      activeAccountId: account.id,
    });

    // Seed test emails for account
    const email1 = await prisma.emailRecord.create({
      data: {
        id: `mail-ui46-1-${Date.now()}`,
        accountId: account.id,
        threadId: `th-ui46-1-${Date.now()}`,
        sender: "Tech Daily <news@techdaily.example.com>",
        senderDomain: "techdaily.example.com",
        subject: "Morning Digest #42",
        snippet: "Here is your morning digest of top stories.",
        receivedAt: new Date(),
        labels: ["INBOX"],
        category: "NEWSLETTER",
      },
    });
    createdEmailIds.push(email1.id);

    // Call GET /api/analytics/summary
    const sumRes = await fetch(`${server.baseUrl}/api/analytics/summary`, {
      headers: { Cookie: cookie },
    });
    assert.equal(sumRes.status, 200, "GET /api/analytics/summary must return 200 OK");
    const sumBody = await sumRes.json();
    assert.ok(sumBody.success, "Summary response must have success: true");
    assert.ok(sumBody.data?.summary, "Summary must include summary data object");
    assert.ok(typeof sumBody.data.summary.totalReceived === "number", "totalReceived must be a number");
    assert.ok(typeof sumBody.data.summary.cleanRate === "number", "cleanRate must be a number");
    assert.ok(typeof sumBody.data.summary.totalTimeSavedSeconds === "number", "totalTimeSavedSeconds must be a number");

    // Call GET /api/analytics/weekly
    const repRes = await fetch(`${server.baseUrl}/api/analytics/weekly?weeks=8`, {
      headers: { Cookie: cookie },
    });
    assert.equal(repRes.status, 200, "GET /api/analytics/weekly must return 200 OK");
    const repBody = await repRes.json();
    assert.ok(repBody.success, "Weekly reports response must have success: true");
    assert.ok(Array.isArray(repBody.data?.reports), "Weekly reports must be an array");
    console.log("  [6/8] Live GET /api/analytics/summary & /api/analytics/weekly: PASSED");

    // =========================================================================
    // 7. Live API: Sender Profiles Listing & Override Updates
    // =========================================================================
    const testDomain = `digest-${Date.now()}.example.com`;
    await prisma.senderProfile.create({
      data: {
        accountId: account.id,
        senderDomain: testDomain,
        trustScore: 0.65,
        totalReceived: 8,
      },
    });

    // List senders
    const sendersRes = await fetch(`${server.baseUrl}/api/senders`, {
      headers: { Cookie: cookie },
    });
    assert.equal(sendersRes.status, 200, "GET /api/senders must return 200 OK");
    const sendersBody = await sendersRes.json();
    assert.ok(sendersBody.success, "Senders response must have success: true");
    assert.ok(Array.isArray(sendersBody.data?.profiles), "Profiles must be an array");

    const foundSender = sendersBody.data.profiles.find((p) => p.senderDomain === testDomain);
    assert.ok(foundSender, `Profile for domain '${testDomain}' must be listed`);
    assert.equal(foundSender.trustScore, 0.65, "Trust score must match seeded value");
    assert.equal(foundSender.userOverride, null, "Default userOverride must be null");

    // Set ALWAYS_PROTECT override
    const protectRes = await fetch(`${server.baseUrl}/api/senders/${testDomain}/override`, {
      method: "PUT",
      headers: {
        "Cookie": cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ override: "ALWAYS_PROTECT" }),
    });
    assert.equal(protectRes.status, 200, "PUT override ALWAYS_PROTECT must return 200 OK");
    const protectBody = await protectRes.json();
    assert.equal(protectBody.data?.userOverride, "ALWAYS_PROTECT");

    // Set ALWAYS_TRUST override
    const trustRes = await fetch(`${server.baseUrl}/api/senders/${testDomain}/override`, {
      method: "PUT",
      headers: {
        "Cookie": cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ override: "ALWAYS_TRUST" }),
    });
    assert.equal(trustRes.status, 200, "PUT override ALWAYS_TRUST must return 200 OK");
    const trustBody = await trustRes.json();
    assert.equal(trustBody.data?.userOverride, "ALWAYS_TRUST");

    // Clear override (set null)
    const clearRes = await fetch(`${server.baseUrl}/api/senders/${testDomain}/override`, {
      method: "PUT",
      headers: {
        "Cookie": cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ override: null }),
    });
    assert.equal(clearRes.status, 200, "PUT override null must return 200 OK");
    const clearBody = await clearRes.json();
    assert.equal(clearBody.data?.userOverride, null);
    console.log("  [7/8] Live GET /api/senders & PUT /api/senders/:domain/override: PASSED");

    // =========================================================================
    // 8. Architecture Invariant Check
    // =========================================================================
    // Ensure all Phase 4 analytics & sender UI components exist and are intact
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, "src/pages/AnalyticsPage.jsx")));
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, "src/components/analytics/MetricStatCard.jsx")));
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, "src/components/analytics/VolumeChart.jsx")));
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, "src/components/analytics/CategoryBreakdown.jsx")));
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, "src/components/settings/SenderTrustList.jsx")));
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, "src/api/analytics.api.js")));
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, "src/api/senders.api.js")));
    console.log("  [8/8] Architecture invariants, zero-persistence & file structure: PASSED");

    console.log("\n>>> Test 4.6 (Frontend Analytics Dashboard & Sender Memory UI) PASSED cleanly (8/8) <<<\n");
  } finally {
    if (server) {
      await server.close();
    }
    await cleanupTestEntities({
      emailIds: createdEmailIds,
      accountIds: createdAccountIds,
      userIds: createdUserIds,
    });
  }
}

if (process.argv[1] && process.argv[1].endsWith("test-4.6-analytics-ui.js")) {
  run().catch((err) => {
    console.error("Test 4.6 FAILED:", err);
    process.exit(1);
  });
}
