import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../../../");

export async function run() {
  console.log("--- Running Test 1.13: Public Marketing Zone & Auth Entry ---");

  const publicLayoutPath = path.join(projectRoot, "client/src/routes/PublicLayout.jsx");
  const navbarPath = path.join(projectRoot, "client/src/components/layout/Navbar.jsx");
  const footerPath = path.join(projectRoot, "client/src/components/layout/Footer.jsx");
  const landingPagePath = path.join(projectRoot, "client/src/pages/LandingPage.jsx");
  const comparisonTablePath = path.join(projectRoot, "client/src/components/marketing/ComparisonTable.jsx");
  const howItWorksPath = path.join(projectRoot, "client/src/pages/HowItWorksPage.jsx");
  const notFoundPath = path.join(projectRoot, "client/src/pages/NotFoundPage.jsx");
  const appRoutesPath = path.join(projectRoot, "client/src/AppRoutes.jsx");
  const distAssetsDir = path.join(projectRoot, "client/dist/assets");

  // --------------------------------------------------------------------------
  // ASSERTION 1: PublicLayout Shell Architecture
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(publicLayoutPath), "client/src/routes/PublicLayout.jsx must exist");
  const publicLayoutCode = fs.readFileSync(publicLayoutPath, "utf-8");

  assert.match(publicLayoutCode, /<Navbar\s*\/>/, "PublicLayout must render Navbar at the top");
  assert.match(publicLayoutCode, /<Outlet\s*\/>/, "PublicLayout must render <Outlet /> for nested public routes");
  assert.match(publicLayoutCode, /<Footer\s*\/>/, "PublicLayout must render Footer at the bottom");
  console.log("  [1/8] PublicLayout shell architecture & component mounting: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 2: Auth-Aware Public Navbar
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(navbarPath), "client/src/components/layout/Navbar.jsx must exist");
  const navbarCode = fs.readFileSync(navbarPath, "utf-8");

  assert.match(navbarCode, /useAuth/, "Navbar must consume useAuth() for dynamic session awareness");
  assert.match(navbarCode, /useTheme/, "Navbar must consume useTheme() for theme toggling");
  assert.match(navbarCode, /\/how-it-works/, "Navbar must provide link to /how-it-works");
  assert.match(navbarCode, /touch-target/, "Navbar links and buttons must enforce >=44px touch targets");
  assert.match(navbarCode, /stamp-press/, "Navbar interactive elements must consume .stamp-press micro-interaction");
  console.log("  [2/8] Auth-aware Navbar resilience, navigation links & touch ergonomics: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 3: Public Footer & Security Invariant Badges
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(footerPath), "client/src/components/layout/Footer.jsx must exist");
  const footerCode = fs.readFileSync(footerPath, "utf-8");

  assert.match(footerCode, /Zero-Persistence Body/, "Footer must display Zero-Persistence Body invariant");
  assert.match(footerCode, /AES-256-GCM Token Vault/, "Footer must display AES-256-GCM Token Vault certification");
  assert.match(footerCode, /Rule 1 Precedence/, "Footer must display Rule 1 Precedence badge");
  assert.match(footerCode, /env\(safe-area-inset-bottom\)/, "Footer must include safe-area-inset-bottom padding for iOS notch areas");
  console.log("  [3/8] Public Footer security invariant badges & notch safe-area styling: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 4: Landing Page Display Headline & Value Pillars
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(landingPagePath), "client/src/pages/LandingPage.jsx must exist");
  const landingPageCode = fs.readFileSync(landingPagePath, "utf-8");

  assert.match(
    landingPageCode,
    /The AI proposes[\s\S]*The Safety Engine[\s\S]*disposes/i,
    "LandingPage must feature authoritative Fraunces display headline"
  );
  assert.match(landingPageCode, /Deterministic Precedence/, "LandingPage must present Pillar 1: Deterministic Precedence");
  assert.match(landingPageCode, /Zero-Persistence Bodies/, "LandingPage must present Pillar 2: Zero-Persistence Bodies");
  assert.match(landingPageCode, /1-Click Rollback State/, "LandingPage must present Pillar 3: 1-Click Rollback State");
  assert.match(landingPageCode, /ComparisonTable/, "LandingPage must embed ComparisonTable");
  console.log("  [4/8] LandingPage display headline, value pillars & comparison integration: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 5: ComparisonTable Architectural Contrast Matrix
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(comparisonTablePath), "client/src/components/marketing/ComparisonTable.jsx must exist");
  const comparisonCode = fs.readFileSync(comparisonTablePath, "utf-8");

  assert.match(comparisonCode, /Zero-Persistence/, "ComparisonTable must contrast body storage with zero-persistence");
  assert.match(comparisonCode, /Deterministic Tier-1 Rules/, "ComparisonTable must contrast triage with deterministic rules");
  assert.match(comparisonCode, /gmail\.readonly/, "ComparisonTable must contrast permissions with least-privilege gmail.readonly");
  assert.match(comparisonCode, /AES-256-GCM Cryptographic Vault/, "ComparisonTable must contrast credentials with AES-256-GCM");
  console.log("  [5/8] ComparisonTable architectural contrast matrix & invariants: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 6: HowItWorksPage 3-Way Policy Decision Engine
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(howItWorksPath), "client/src/pages/HowItWorksPage.jsx must exist");
  const howItWorksCode = fs.readFileSync(howItWorksPath, "utf-8");

  assert.match(howItWorksCode, /ALLOW_AUTO/, "HowItWorksPage must document ALLOW_AUTO policy state");
  assert.match(howItWorksCode, /REQUIRE_APPROVAL/, "HowItWorksPage must document REQUIRE_APPROVAL policy state");
  assert.match(howItWorksCode, /DENY/, "HowItWorksPage must document DENY policy state");
  assert.match(howItWorksCode, /Rollback State Machine/, "HowItWorksPage must explain 1-click rollback state machine");
  console.log("  [6/8] HowItWorksPage 3-state Safety Engine decision breakdown: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 7: NotFoundPage & AppRoutes Route Wiring
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(notFoundPath), "client/src/pages/NotFoundPage.jsx must exist");
  const notFoundCode = fs.readFileSync(notFoundPath, "utf-8");
  assert.match(notFoundCode, /404/, "NotFoundPage must display 404 code");
  assert.match(notFoundCode, /Return to Home/, "NotFoundPage must offer return to home link");

  assert.ok(fs.existsSync(appRoutesPath), "client/src/AppRoutes.jsx must exist");
  const routesCode = fs.readFileSync(appRoutesPath, "utf-8");

  assert.match(routesCode, /<Route\s+element=\{<PublicLayout\s*\/>\}>/, "AppRoutes must wrap public routes with PublicLayout");
  assert.match(routesCode, /path=['"]\/['"]\s+element=\{<LandingPage\s*\/>\}/, "AppRoutes must route / to LandingPage");
  assert.match(routesCode, /path=['"]\/how-it-works['"]\s+element=\{<HowItWorksPage\s*\/>\}/, "AppRoutes must route /how-it-works to HowItWorksPage");
  assert.match(routesCode, /path=['"]\/login['"]\s+element=\{<LoginPage\s*\/>\}/, "AppRoutes must route /login to LoginPage");
  assert.match(routesCode, /path=['"]\*['"]\s+element=\{<NotFoundPage\s*\/>\}/, "AppRoutes must route * to NotFoundPage");
  console.log("  [7/8] NotFoundPage & AppRoutes public marketing route configuration: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 8: Production Bundle Verification
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(distAssetsDir), "client/dist/assets must exist");
  const distFiles = fs.readdirSync(distAssetsDir);
  const jsBundle = distFiles.find((f) => f.endsWith(".js"));
  const cssBundle = distFiles.find((f) => f.endsWith(".css"));

  assert.ok(jsBundle, "Vite production build must produce a JS bundle");
  assert.ok(cssBundle, "Vite production build must produce a CSS bundle");

  const jsContent = fs.readFileSync(path.join(distAssetsDir, jsBundle), "utf-8");
  assert.match(jsContent, /InForge/i, "Production JS bundle must contain compiled marketing copy");
  console.log("  [8/8] Production bundle integrity & compiled marketing assets: PASSED");

  console.log("Test 1.13: All 8 assertions passed cleanly! ✅\n");
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((err) => {
    console.error("Test 1.13 failed with exception:", err);
    process.exit(1);
  });
}
