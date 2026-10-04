import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT = path.resolve(__dirname, "../../../client");
const read = (rel) => fs.readFileSync(path.join(CLIENT, rel), "utf8").replace(/\r\n/g, "\n");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(jsx?|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

export async function run() {
  console.log("--- Running Test 4.4c: Client audit guarantees (static checks on source and deploy config) ---");
  const files = walk(path.join(CLIENT, "src"));
  const sources = files.map((f) => ({ f, text: fs.readFileSync(f, "utf8") }));

  // 1. No sparkle-style icons, and the lint rule that keeps them out
  const sparkle = sources.filter(({ text }) => /\b(Sparkles|Sparkle|Wand2|WandSparkles|Stars)\b/.test(text));
  assert.deepEqual(sparkle.map((s) => path.relative(CLIENT, s.f)), [], "Sparkle-style icons must not be used");
  assert.ok(read("eslint.config.js").includes("no-restricted-imports"), "ESLint must forbid sparkle icons");
  console.log("  [1/6] No sparkle icons and a lint rule guards them: PASSED");

  // 2. No readable text below 12px, no internal subphase badges
  const small = sources.filter(({ text }) => /text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/.test(text));
  assert.deepEqual(small.map((s) => path.relative(CLIENT, s.f)), [], "No text smaller than 12px");
  const subphase = sources.filter(({ f, text }) => /Subphase \d/.test(text) && f.endsWith(".jsx"));
  assert.deepEqual(subphase.map((s) => path.relative(CLIENT, s.f)), [], "Internal subphase labels must not ship");
  console.log("  [2/6] Minimum 12px text and no internal labels: PASSED");

  // 3. Permission copy is honest and comes from one place
  const forbidden = [/Zero permissions to send/i, /gmail\.readonly \(Strict\)/, /Read-only token scope/i, /zero hallucinations/i, /Neural models/i, /Zero Client Lockup/];
  for (const { f, text } of sources) {
    for (const re of forbidden) assert.ok(!re.test(text), `${path.relative(CLIENT, f)} contains misleading copy: ${re}`);
  }
  const permissions = read("src/constants/permissions.js");
  assert.ok(permissions.includes("gmail.modify") && /never sends/i.test(permissions) && /cannot delete/i.test(permissions));
  for (const page of ["src/pages/LoginPage.jsx", "src/pages/SettingsPage.jsx", "src/pages/LandingPage.jsx"]) {
    assert.ok(read(page).includes("constants/permissions.js"), `${page} must read the shared permission text`);
  }
  console.log("  [3/6] Permission and capability copy is honest and shared: PASSED");

  // 4. Every routed path has a document title
  const routes = [...read("src/AppRoutes.jsx").matchAll(/path="(\/[^"*]*)"/g)].map((m) => m[1]);
  const titles = read("src/hooks/useDocumentTitle.js");
  for (const route of routes) assert.ok(titles.includes(`"${route}"`), `No document title for ${route}`);
  assert.ok(titles.includes("noindex"), "Unknown routes must be noindex");
  console.log(`  [4/6] ${routes.length} routes have document titles, 404 is noindex: PASSED`);

  // 5. Deploy headers: CSP hash matches the inline theme script, security headers present
  const config = JSON.parse(read("vercel.json"));
  const headers = Object.fromEntries(config.headers[0].headers.map((h) => [h.key, h.value]));
  const inline = read("index.html").match(/<script>([\s\S]*?)<\/script>/)[1];
  const hash = `sha256-${crypto.createHash("sha256").update(inline).digest("base64")}`;
  assert.ok(headers["Content-Security-Policy"].includes(`'${hash}'`), "CSP must allow exactly the inline theme script (hash out of date)");
  assert.ok(headers["Content-Security-Policy"].includes("frame-ancestors 'none'"));
  assert.ok(!/script-src[^;]*unsafe-inline/.test(headers["Content-Security-Policy"]), "script-src must not allow unsafe-inline");
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.ok(headers["Referrer-Policy"] && headers["Permissions-Policy"]);
  assert.ok(config.rewrites?.length >= 1, "SPA rewrite must remain");
  console.log("  [5/6] vercel.json CSP hash and security headers: PASSED");

  // 6. Crawl and sharing basics
  assert.ok(/Disallow: \/inbox/.test(read("public/robots.txt")));
  assert.ok(!read("index.html").includes("inforge.app"), "og:url must not point at a domain that is not ours");
  console.log("  [6/6] robots.txt present, og:url corrected: PASSED");
  console.log("--- Test 4.4c Completed: 6/6 sections passed ---");
}
