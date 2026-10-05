import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../../../");

export async function run() {
  console.log("--- Running Test 1.10: Authenticated Shell, Session & Route Protection ---");

  const clientJsPath = path.join(projectRoot, "client/src/api/client.js");
  const authApiPath = path.join(projectRoot, "client/src/api/auth.api.js");
  const constantsPath = path.join(projectRoot, "client/src/utils/constants.js");
  const contextPath = path.join(projectRoot, "client/src/context/AuthContext.jsx");
  const hookPath = path.join(projectRoot, "client/src/hooks/useAuth.js");
  const protectedRoutePath = path.join(projectRoot, "client/src/routes/ProtectedRoute.jsx");
  const sidebarPath = path.join(projectRoot, "client/src/components/layout/Sidebar.jsx");
  const headerPath = path.join(projectRoot, "client/src/components/layout/Header.jsx");
  const mobileNavPath = path.join(projectRoot, "client/src/components/layout/MobileNav.jsx");
  const syncIndicatorPath = path.join(projectRoot, "client/src/components/layout/SyncIndicator.jsx");
  const appLayoutPath = path.join(projectRoot, "client/src/AppLayout.jsx");
  const appRoutesPath = path.join(projectRoot, "client/src/AppRoutes.jsx");
  const appPath = path.join(projectRoot, "client/src/App.jsx");
  const distAssetsDir = path.join(projectRoot, "client/dist/assets");

  // --------------------------------------------------------------------------
  // ASSERTION 1: API Client Contract, Credentials & Error Normalization
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(clientJsPath), "client/src/api/client.js must exist");
  assert.ok(fs.existsSync(authApiPath), "client/src/api/auth.api.js must exist");

  const clientCode = fs.readFileSync(clientJsPath, "utf-8");
  assert.match(
    clientCode,
    /credentials:\s*['"]include['"]/,
    "API client must strictly enforce credentials: 'include' for HTTP-only cookies"
  );
  assert.match(
    clientCode,
    /export\s+class\s+ApiError\s+extends\s+Error/,
    "API client must export normalized ApiError class"
  );

  const { ApiError } = await import(pathToFileURL(clientJsPath).href);
  const testError = new ApiError("Session expired", 401, ["Unauthorized access"]);
  assert.ok(testError instanceof Error, "ApiError must be an instance of Error");
  assert.strictEqual(testError.status, 401, "ApiError status must match");
  assert.strictEqual(testError.errors.length, 1, "ApiError must preserve error list");

  const authCode = fs.readFileSync(authApiPath, "utf-8");
  assert.match(authCode, /getMe\(\)/, "authApi must implement getMe()");
  assert.match(authCode, /logout\(\)/, "authApi must implement logout()");
  assert.match(authCode, /getGoogleAuthUrl\(\)/, "authApi must implement getGoogleAuthUrl()");
  console.log("  [1/8] API client contract, credentials & ApiError normalization: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 2: Navigation Constants SSOT (constants.js)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(constantsPath), "client/src/utils/constants.js must exist");
  const constantsModule = await import(pathToFileURL(constantsPath).href);
  assert.ok(Array.isArray(constantsModule.NAV_ITEMS), "NAV_ITEMS must be an array");
  assert.strictEqual(constantsModule.NAV_ITEMS.length, 7, "NAV_ITEMS must have exactly 7 items");

  const expectedPaths = ["/inbox", "/triage", "/replies", "/analytics", "/history", "/safety", "/settings"];
  const actualPaths = constantsModule.NAV_ITEMS.map((item) => item.path);
  assert.deepStrictEqual(
    actualPaths,
    expectedPaths,
    "NAV_ITEMS paths must match canonical dashboard routes"
  );

  const sidebarCode = fs.readFileSync(sidebarPath, "utf-8");
  const mobileNavCode = fs.readFileSync(mobileNavPath, "utf-8");
  assert.match(
    sidebarCode,
    /NAV_ITEMS/,
    "Sidebar.jsx must consume single source of truth NAV_ITEMS"
  );
  assert.match(
    mobileNavCode,
    /NAV_ITEMS/,
    "MobileNav.jsx must consume single source of truth NAV_ITEMS"
  );
  console.log("  [2/8] Navigation constants SSOT & consumer mapping: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 3: AuthContext & Public Resilience (Zero Fatal Throw Invariant)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(contextPath), "client/src/context/AuthContext.jsx must exist");
  assert.ok(fs.existsSync(hookPath), "client/src/hooks/useAuth.js must exist");

  const contextCode = fs.readFileSync(contextPath, "utf-8");
  const hookCode = fs.readFileSync(hookPath, "utf-8");

  assert.match(
    contextCode,
    /export\s+function\s+AuthProvider/,
    "AuthContext must export AuthProvider"
  );
  assert.match(
    hookCode,
    /export\s+function\s+useAuth/,
    "useAuth.js must implement and export useAuth hook"
  );
  assert.match(
    contextCode,
    /defaultAuthContext/,
    "AuthContext must provide default fallback context"
  );
  assert.match(
    contextCode,
    /isAuthenticated:\s*false/,
    "Default context must be unauthenticated safely"
  );
  console.log("  [3/8] AuthContext fallback safety & zero-throw contract: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 4: ProtectedRoute Guarding & Zero-CLS Layout Skeleton
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(protectedRoutePath), "ProtectedRoute.jsx must exist");
  const protectedCode = fs.readFileSync(protectedRoutePath, "utf-8");

  assert.match(
    protectedCode,
    /<Navigate\s+to=['"]\/login['"]/,
    "ProtectedRoute must redirect unauthenticated sessions to /login"
  );
  assert.match(
    protectedCode,
    /state=\{\{\s*from:\s*location\s*\}\}/,
    "ProtectedRoute must preserve user location state for return intent"
  );
  assert.match(
    protectedCode,
    /skeleton-pulse|SkeletonShell/,
    "ProtectedRoute must render zero-CLS skeleton while session is loading"
  );
  assert.match(
    protectedCode,
    /<Outlet\s*\/>/,
    "ProtectedRoute must render <Outlet /> for authenticated users"
  );
  console.log("  [4/8] ProtectedRoute redirect guard & zero-CLS skeleton: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 5: AppLayout Container Query Architecture (@container)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(appLayoutPath), "AppLayout.jsx must exist");
  const layoutCode = fs.readFileSync(appLayoutPath, "utf-8");

  assert.match(
    layoutCode,
    /<main[^>]*class(?:Name)?=['"][^'"]*@container[^'"]*['"]/,
    "AppLayout <main> element MUST contain @container class for component container queries"
  );
  assert.match(layoutCode, /<Sidebar/, "AppLayout must render Sidebar component");
  assert.match(layoutCode, /<Header/, "AppLayout must render Header component");
  assert.match(layoutCode, /<Outlet\s*\/>/, "AppLayout must render Outlet for child views");
  assert.match(layoutCode, /<MobileNav/, "AppLayout must render MobileNav component");
  console.log("  [5/8] AppLayout @container architecture & component mounting: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 6: Mobile Ergonomics & iOS Safe Area Standards
  // --------------------------------------------------------------------------
  assert.match(
    mobileNavCode,
    /safe-bottom/,
    "MobileNav.jsx must include safe-bottom class for iOS home bar padding"
  );
  assert.match(
    mobileNavCode,
    /touch-target/,
    "MobileNav.jsx items must include touch-target class for >=44px ergonomic touch areas"
  );
  assert.match(
    mobileNavCode,
    /md:hidden/,
    "MobileNav.jsx must be strictly hidden on desktop (md:hidden)"
  );
  assert.match(
    sidebarCode,
    /hidden\s+md:flex/,
    "Sidebar.jsx must be hidden on mobile and visible on desktop (hidden md:flex)"
  );
  console.log("  [6/8] Mobile ergonomics (safe-bottom + >=44px touch targets): PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 7: Root Provider Hierarchy & Routing Integration
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(appPath), "App.jsx must exist");
  assert.ok(fs.existsSync(appRoutesPath), "AppRoutes.jsx must exist");

  const appCode = fs.readFileSync(appPath, "utf-8");
  assert.match(appCode, /<ThemeProvider>/, "App.jsx must mount ThemeProvider at root");
  assert.match(appCode, /<AuthProvider>/, "App.jsx must mount AuthProvider inside ThemeProvider");
  assert.match(appCode, /<BrowserRouter>/, "App.jsx must mount BrowserRouter");
  assert.match(appCode, /<AppRoutes\s*\/>/, "App.jsx must mount AppRoutes");

  const routesCode = fs.readFileSync(appRoutesPath, "utf-8");
  assert.match(routesCode, /path=['"]\/login['"]/, "AppRoutes must declare public /login route");
  assert.match(
    routesCode,
    /element=\{<ProtectedRoute\s*\/>\}/,
    "AppRoutes must guard authenticated tree with ProtectedRoute"
  );
  assert.match(
    routesCode,
    /element=\{<AppLayout\s*\/>\}/,
    "AppRoutes must wrap protected routes in AppLayout"
  );
  for (const p of expectedPaths) {
    assert.match(
      routesCode,
      new RegExp(`path=['"]${p}['"]`),
      `AppRoutes must register protected route for ${p}`
    );
  }
  console.log("  [7/8] Root provider hierarchy & protected routing tree: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 8: Production Build Verification (Bundle Integrity)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(distAssetsDir), "client/dist/assets must exist from vite build");
  const assetFiles = fs.readdirSync(distAssetsDir);
  const cssBundle = assetFiles.find((f) => f.endsWith(".css"));
  assert.ok(cssBundle, "Compiled CSS bundle must exist");

  const compiledCss = fs.readFileSync(path.join(distAssetsDir, cssBundle), "utf-8");
  assert.match(
    compiledCss,
    /env\(safe-area-inset-bottom\)/,
    "Compiled CSS bundle must preserve safe-area-inset-bottom rule"
  );
  assert.match(
    compiledCss,
    /min-height:\s*44px/i,
    "Compiled CSS bundle must preserve 44px touch target ergonomics"
  );
  console.log("  [8/8] Production bundle integrity & compiled CSS verification: PASSED");

  console.log("Test 1.10: All 8 assertions passed cleanly! \u2705\n");
}
