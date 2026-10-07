import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startTestServer } from "../helpers/http-client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

/**
 * Launch checks that keep the project's claims honest: the suite registry is sound, the docs quote the real
 * suite count, every worker is started by the server, the health probe works, and the plan is fully checked off.
 * (The production build and the full regression are run by the person launching: `npm run build` and
 * `node scripts/run-tests.js`; the docs must not claim more than the registry actually contains.)
 */
export async function run() {
  console.log("--- Running Test 4.8: Launch verification (registry integrity, docs match reality, worker wiring, health probe) ---");

  // 1. Registry integrity: unique ids, every file exists, nothing silently skipped or run twice
  const registry = [...read("scripts/run-tests.js").matchAll(/\{ id: "([^"]+)", name: "[^"]*", path: "([^"]+)" \}/g)].map((m) => ({ id: m[1], file: m[2] }));
  assert.ok(registry.length > 30, "Registry must list the whole suite");
  const ids = registry.map((r) => r.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], "Every suite id must be registered exactly once");
  const missing = registry.filter((r) => !fs.existsSync(path.join(ROOT, "scripts", r.file)));
  assert.deepEqual(missing.map((m) => m.id), [], "Every registered suite must have a test file");
  const total = registry.length;
  console.log(`  [1/5] Registry has ${total} unique suites and every file exists: PASSED`);

  // 2. Docs quote the real suite count (this is what drifted before: 39/40/41 in different places)
  assert.ok(read("README.md").includes(`Tests-${total}%2F${total}_Suites_Passing`), `README badge must say ${total}/${total}`);
  assert.ok(read("README.md").includes(`Run full regression test suite (${total} suites`), `README test command must say ${total} suites`);
  assert.ok(read("phases/PHASE4.md").includes(`**${total}/${total} suites**`) || read("phases/PHASE4.md").includes(`${total}/${total} suites`), `PHASE4.md must say ${total}/${total}`);
  console.log(`  [2/5] README and PHASE4.md quote ${total}/${total}: PASSED`);

  // 3. The server starts every background worker
  const serverSource = read("server/server.js");
  for (const worker of ["Sync", "Classify", "Actions", "Maintenance", "Unsubscribe", "Reply"]) {
    assert.ok(serverSource.includes(`await start${worker}Worker();`), `server.js must start the ${worker} worker`);
  }
  console.log("  [3/5] server.js starts all 6 workers: PASSED");

  // 4. Health probe works against the real database and reports a measured latency
  const server = await startTestServer();
  try {
    const timings = [];
    for (let i = 0; i < 5; i += 1) {
      const t0 = Date.now();
      const res = await fetch(`${server.baseUrl}/api/health`);
      timings.push(Date.now() - t0);
      assert.equal(res.status, 200, "Health probe must return 200");
      const body = await res.json();
      assert.equal(body.data.database, "connected", "Health probe must confirm the database");
      assert.ok(["healthy", "degraded"].includes(body.data.status));
    }
    timings.sort((a, b) => a - b);
    assert.ok(timings[2] < 3000, `Median health latency must be sane (got ${timings[2]}ms)`);
    console.log(`  [4/5] Health probe OK against the live database (measured median ${timings[2]}ms over 5 calls, local): PASSED`);
  } finally {
    await server.close().catch(() => {});
  }

  // 5. The plan is fully checked off and the structure doc knows the new middleware
  for (const n of ["4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "4.7", "4.8"]) {
    assert.match(read("phases/PHASE4.md"), new RegExp(`- \\[x\\] \\*\\*${n.replace(".", "\\.")}\\*\\*`), `PHASE4.md must check off ${n}`);
    assert.match(read("Plan.md"), new RegExp(`- \\[x\\] \\*\\*Subphase ${n.replace(".", "\\.")}:`), `Plan.md must check off Subphase ${n}`);
  }
  assert.ok(read("FOLDER_STRUCTURE.md").includes("originCheck.middleware.js"), "FOLDER_STRUCTURE.md must list the Origin check middleware");
  console.log("  [5/5] Plan.md and PHASE4.md fully checked off; FOLDER_STRUCTURE up to date: PASSED");
  console.log("--- Test 4.8 Completed: 5/5 sections passed ---");
}
