import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prisma from "../../../server/src/lib/prisma.js";
import { startTestServer, createSessionCookie } from "../helpers/http-client.js";
import { createTestUserWithAccount, cleanupTestEntities } from "../helpers/db-fixtures.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../../../");

export async function run() {
  console.log("--- Running Test 2.7: Safety Center Policy Management & Confidence Controls ---");

  const apiPath = path.join(projectRoot, "client/src/api/safety.api.js");
  const hookPath = path.join(projectRoot, "client/src/hooks/useSafety.js");
  const cardPath = path.join(projectRoot, "client/src/components/safety/PolicyToggleCard.jsx");
  const sliderPath = path.join(projectRoot, "client/src/components/safety/ConfidenceSlider.jsx");
  const pagePath = path.join(projectRoot, "client/src/pages/SafetyCenterPage.jsx");

  // =========================================================================
  // 1. LAYER 4 SAFETY API SERVICE CONTRACT
  // =========================================================================
  assert.ok(fs.existsSync(apiPath), "safety.api.js must exist");
  const apiModule = await import(`file://${apiPath.replace(/\\/g, "/")}`);
  assert.strictEqual(typeof apiModule.getSafetyPolicies, "function", "getSafetyPolicies must be exported");
  assert.strictEqual(typeof apiModule.updateSafetyPolicy, "function", "updateSafetyPolicy must be exported");

  await assert.rejects(
    async () => {
      await apiModule.updateSafetyPolicy(null, {});
    },
    /category is required/i,
    "updateSafetyPolicy must reject if category is missing"
  );
  console.log("  [1/7] Layer 4 Safety API service contract: PASSED");

  // =========================================================================
  // 2. LAYER 2 useSafety HOOK ORCHESTRATION & INVARIANT REJECTION
  // =========================================================================
  assert.ok(fs.existsSync(hookPath), "useSafety.js must exist");
  const hookContent = fs.readFileSync(hookPath, "utf-8");
  assert.ok(hookContent.includes("export function useSafety"), "useSafety must be exported function");
  assert.ok(hookContent.includes("getSafetyPolicies"), "useSafety must call getSafetyPolicies");
  assert.ok(hookContent.includes("updateSafetyPolicy"), "useSafety must call updateSafetyPolicy");
  assert.ok(hookContent.includes("AbortController"), "useSafety must use AbortController for race cancellation");
  assert.ok(hookContent.includes("TRASH"), "useSafety must explicitly inspect and reject TRASH");
  assert.ok(hookContent.includes("Rule 2 Invariant"), "useSafety must reference Rule 2 Invariant on TRASH guard");
  console.log("  [2/7] Layer 2 useSafety hook orchestration & Rule 2 client guard: PASSED");

  // =========================================================================
  // 3. PolicyToggleCard ACCESSIBILITY & INVARIANT CALLOUTS
  // =========================================================================
  assert.ok(fs.existsSync(cardPath), "PolicyToggleCard.jsx must exist");
  const cardContent = fs.readFileSync(cardPath, "utf-8");
  assert.ok(cardContent.includes('role="switch"'), 'PolicyToggleCard must declare role="switch"');
  assert.ok(cardContent.includes("aria-checked"), "PolicyToggleCard must bind aria-checked");
  assert.ok(cardContent.includes("min-h-[44px]"), "PolicyToggleCard must provide >=44px touch targets");
  assert.ok(cardContent.includes("Rule 1 Invariant Active"), "PolicyToggleCard must display Rule 1 Invariant banner");
  assert.ok(cardContent.includes("Rule 2"), "PolicyToggleCard must call out Rule 2 TRASH prohibition");
  assert.ok(cardContent.includes("ConfidenceSlider"), "PolicyToggleCard must embed ConfidenceSlider");
  console.log("  [3/7] PolicyToggleCard accessibility, switch role & invariant banners: PASSED");

  // =========================================================================
  // 4. ConfidenceSlider TOUCH TARGETS & ARIA SLIDER CONTRACTS
  // =========================================================================
  assert.ok(fs.existsSync(sliderPath), "ConfidenceSlider.jsx must exist");
  const sliderContent = fs.readFileSync(sliderPath, "utf-8");
  assert.ok(sliderContent.includes('role="slider"'), 'ConfidenceSlider must declare role="slider"');
  assert.ok(sliderContent.includes("aria-valuemin"), "ConfidenceSlider must declare aria-valuemin");
  assert.ok(sliderContent.includes("aria-valuemax"), "ConfidenceSlider must declare aria-valuemax");
  assert.ok(sliderContent.includes("aria-valuenow"), "ConfidenceSlider must declare aria-valuenow");
  assert.ok(sliderContent.includes("min-h-[44px]"), "ConfidenceSlider must provide >=44px touch target container");
  assert.ok(sliderContent.includes("REQUIRE_APPROVAL"), "ConfidenceSlider must explain gating to REQUIRE_APPROVAL");
  console.log("  [4/7] ConfidenceSlider ARIA attributes, bounds & touch target: PASSED");

  // =========================================================================
  // 5. SafetyCenterPage INVARIANT CORE HERO & POLICY GRID
  // =========================================================================
  assert.ok(fs.existsSync(pagePath), "SafetyCenterPage.jsx must exist");
  const pageContent = fs.readFileSync(pagePath, "utf-8");
  assert.ok(pageContent.includes("useSafety"), "SafetyCenterPage must call useSafety hook");
  assert.ok(pageContent.includes("PolicyToggleCard"), "SafetyCenterPage must render PolicyToggleCard");
  assert.ok(pageContent.includes("Rule 1"), "SafetyCenterPage must explain Rule 1");
  assert.ok(pageContent.includes("Rule 2"), "SafetyCenterPage must explain Rule 2");
  assert.ok(pageContent.includes("Rule 3"), "SafetyCenterPage must explain Rule 3");
  assert.ok(pageContent.includes("Category Policies"), "SafetyCenterPage must show Category Policies list");
  console.log("  [5/7] SafetyCenterPage layout, hero invariant cards & policy grid: PASSED");

  // =========================================================================
  // 6. LIVE BACKEND INTEGRATION (AUTO-SEED, UPDATE, & RULE 2 REJECTION)
  // =========================================================================
  let testServer;
  let userAlice;
  let accountAlice;
  let userBob;
  let accountBob;

  try {
    testServer = await startTestServer();
    const { baseUrl } = testServer;

    const aliceFixture = await createTestUserWithAccount({ prefix: "safety_alice" });
    userAlice = aliceFixture.user;
    accountAlice = aliceFixture.account;

    const bobFixture = await createTestUserWithAccount({ prefix: "safety_bob" });
    userBob = bobFixture.user;
    accountBob = bobFixture.account;

    const aliceCookie = createSessionCookie({
      userId: userAlice.id,
      email: userAlice.email,
      activeAccountId: accountAlice.id,
    });

    const bobCookie = createSessionCookie({
      userId: userBob.id,
      email: userBob.email,
      activeAccountId: accountBob.id,
    });

    // 1. GET /api/safety/policies for Alice -> Auto-seeds default 5 policies
    const getRes = await fetch(`${baseUrl}/api/safety/policies`, {
      headers: { Cookie: aliceCookie },
    });
    assert.strictEqual(getRes.status, 200, "GET /api/safety/policies must return 200");
    const getBody = await getRes.json();
    assert.strictEqual(getBody.success, true);
    assert.ok(Array.isArray(getBody.data.policies));
    assert.strictEqual(getBody.data.policies.length, 5, "Must auto-seed exactly 5 default protected categories");

    const categories = getBody.data.policies.map((p) => p.category);
    assert.ok(categories.includes("FINANCIAL"));
    assert.ok(categories.includes("SECURITY_ALERT"));
    assert.ok(categories.includes("LEGAL"));
    assert.ok(categories.includes("EMPLOYMENT"));
    assert.ok(categories.includes("GOVERNMENT"));

    // 2. PUT /api/safety/policies/FINANCIAL with valid update
    const updateRes = await fetch(`${baseUrl}/api/safety/policies/FINANCIAL`, {
      method: "PUT",
      headers: {
        Cookie: aliceCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        minConfidence: 0.95,
        isProtected: true,
        allowedActions: ["LABEL", "MARK_READ"],
      }),
    });
    assert.strictEqual(updateRes.status, 200, "Valid update must return 200");
    const updateBody = await updateRes.json();
    assert.strictEqual(updateBody.success, true);
    assert.strictEqual(updateBody.data.policy.category, "FINANCIAL");
    assert.strictEqual(updateBody.data.policy.minConfidence, 0.95);
    assert.deepStrictEqual(updateBody.data.policy.allowedActions, ["LABEL", "MARK_READ"]);

    // 3. Rule 2 Invariant: Attempt to add TRASH -> Must be rejected with HTTP 400
    const trashRes = await fetch(`${baseUrl}/api/safety/policies/FINANCIAL`, {
      method: "PUT",
      headers: {
        Cookie: aliceCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        allowedActions: ["LABEL", "TRASH"],
      }),
    });
    assert.strictEqual(trashRes.status, 400, "Attempting to allowlist TRASH must return HTTP 400");
    const trashBody = await trashRes.json();
    assert.strictEqual(trashBody.success, false);
    assert.ok(trashBody.message.includes("TRASH"), "Error message must call out TRASH invariant");

    // 4. Boundary check: minConfidence > 1.0 -> Must be rejected with HTTP 400
    const outOfBoundsRes = await fetch(`${baseUrl}/api/safety/policies/FINANCIAL`, {
      method: "PUT",
      headers: {
        Cookie: aliceCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        minConfidence: 1.5,
      }),
    });
    assert.strictEqual(outOfBoundsRes.status, 400, "minConfidence > 1.0 must return HTTP 400");

    // 5. Tenant boundary: Bob fetching policies gets his own independent policies
    const bobGetRes = await fetch(`${baseUrl}/api/safety/policies`, {
      headers: { Cookie: bobCookie },
    });
    const bobBody = await bobGetRes.json();
    const bobFinancial = bobBody.data.policies.find((p) => p.category === "FINANCIAL");
    assert.strictEqual(bobFinancial.minConfidence, 0.9, "Bob's policy must retain default 0.9, not Alice's 0.95");

    console.log("  [6/7] Live backend integration (auto-seed, boundary validation & tenant isolation): PASSED");
  } finally {
    if (testServer) {
      await testServer.close();
    }
    await cleanupTestEntities({
      accountIds: [accountAlice?.id, accountBob?.id].filter(Boolean),
      userIds: [userAlice?.id, userBob?.id].filter(Boolean),
    });
  }

  console.log("  [7/7] Subphase 2.7 architecture verified cleanly.");
  console.log("\n✅ Test 2.7: Safety Center Policy Management completed successfully!\n");
}
