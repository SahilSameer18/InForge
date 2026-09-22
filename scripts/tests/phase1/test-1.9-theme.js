import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../../../");

export async function run() {
  console.log("--- Running Test 1.9: Client Foundation, 'The Forge' Palette & 4-Layer CSS ---");

  const indexPath = path.join(projectRoot, "client/index.html");
  const cssPath = path.join(projectRoot, "client/src/index.css");
  const contextPath = path.join(projectRoot, "client/src/context/ThemeContext.jsx");
  const hookPath = path.join(projectRoot, "client/src/hooks/useTheme.js");
  const distHtmlPath = path.join(projectRoot, "client/dist/index.html");

  // --------------------------------------------------------------------------
  // ASSERTION 1: Verify index.html Anti-FOUC & Safe Area Viewport
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(indexPath), "client/index.html must exist");
  const htmlContent = fs.readFileSync(indexPath, "utf-8");

  assert.match(
    htmlContent,
    /viewport-fit=cover/i,
    "viewport meta tag must contain viewport-fit=cover for iOS safe areas"
  );

  assert.match(
    htmlContent,
    /localStorage\.getItem\(['"]inforge_theme['"]\)/,
    "index.html must contain inline anti-FOUC script reading inforge_theme in <head>"
  );

  assert.match(
    htmlContent,
    /setAttribute\(['"]data-theme['"]/,
    "anti-FOUC script must set data-theme attribute on documentElement"
  );
  console.log("  [1/8] index.html anti-FOUC script and viewport-fit=cover: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 2: Typography Links in index.html
  // --------------------------------------------------------------------------
  assert.match(htmlContent, /(Fraunces|Plus\+Jakarta\+Sans)/, "Display font (Plus Jakarta Sans / Fraunces) must be linked in index.html");
  assert.match(htmlContent, /Hanken\+Grotesk/, "Google Font Hanken Grotesk must be linked in index.html");
  assert.match(htmlContent, /IBM\+Plex\+Mono/, "Google Font IBM Plex Mono must be linked in index.html");
  console.log("  [2/8] Committed typography (Plus Jakarta Sans + Hanken Grotesk + IBM Plex Mono): PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 3: Section 1 Raw Tokens in index.css (:root & [data-theme="dark"])
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(cssPath), "client/src/index.css must exist");
  const cssContent = fs.readFileSync(cssPath, "utf-8");

  // Light theme tokens
  assert.match(cssContent, /:root\s*\{[^}]*--bg-primary:\s*(#F7F5F0|#FAFAFA)/i);
  assert.match(cssContent, /--accent-primary:\s*#4C5FA0/i);
  assert.match(cssContent, /--steel:\s*#5B5E68/i);
  assert.match(cssContent, /--brass:\s*#6B7280/i);
  assert.match(cssContent, /--rust:\s*#9E3024/i);

  // Dark theme tokens
  assert.match(cssContent, /\[data-theme="dark"\]\s*\{[^}]*--bg-primary:\s*#0F0E0C/i);
  assert.match(cssContent, /\[data-theme="dark"\]\s*\{[^}]*--accent-primary:\s*#7286BE/i);
  assert.match(cssContent, /\[data-theme="dark"\]\s*\{[^}]*--steel:\s*#B8BCC4/i);
  assert.match(cssContent, /\[data-theme="dark"\]\s*\{[^}]*--brass:\s*#9AA1AD/i);
  assert.match(cssContent, /\[data-theme="dark"\]\s*\{[^}]*--rust:\s*#C0574A/i);
  console.log("  [3/8] Dual theme semantic tokens (:root & [data-theme='dark']): PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 4: Layer 1 (@theme) & Container Query Token Invariance
  // --------------------------------------------------------------------------
  assert.match(cssContent, /@theme\s*\{/, "@theme block must be defined in index.css");
  assert.match(
    cssContent,
    /--container-table:\s*900px;/,
    "Must strictly define --container-table: 900px under @theme (not --breakpoint-table)"
  );
  assert.doesNotMatch(
    cssContent,
    /--breakpoint-table:/,
    "Must NOT define --breakpoint-table (container query token namespace violation)"
  );
  assert.match(cssContent, /--font-display:\s*'Plus Jakarta Sans'/);
  assert.match(cssContent, /--font-body:\s*'Hanken Grotesk'/);
  assert.match(cssContent, /--font-mono:\s*'IBM Plex Mono'/);
  console.log("  [4/8] Layer 1 (@theme) mapping & container token invariance: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 5: Layer 2 (@layer base) Resets & Reduced Motion Support
  // --------------------------------------------------------------------------
  assert.match(cssContent, /@layer base\s*\{/);
  assert.match(cssContent, /\*:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent-primary\)/i);
  assert.match(
    cssContent,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*transition-duration:\s*0\.01ms/i,
    "prefers-reduced-motion override must be present in base layer"
  );
  console.log("  [5/8] Layer 2 (@layer base) focus-visible & reduced motion standard: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 6: Layer 3 & 4 Components and Touch Ergonomics Utilities
  // --------------------------------------------------------------------------
  assert.match(cssContent, /@layer components\s*\{/);
  assert.match(cssContent, /\.btn-primary\s*\{/);
  assert.match(cssContent, /\.status-dot--pending\s*\{/);
  assert.match(cssContent, /\.status-dot--safe\s*\{/);
  assert.match(cssContent, /\.status-dot--denied\s*\{/);
  assert.match(cssContent, /\.row-hairline\s*\{/);
  assert.match(cssContent, /\.skeleton-pulse\s*\{/);

  // 44px touch targets utility
  assert.match(cssContent, /@layer utilities\s*\{/);
  assert.match(cssContent, /\.touch-target\s*\{[^}]*min-height:\s*44px/i);
  assert.match(cssContent, /\.touch-target\s*\{[^}]*min-width:\s*44px/i);
  assert.match(cssContent, /\.safe-bottom\s*\{[^}]*padding-bottom:\s*env\(safe-area-inset-bottom\)/i);
  console.log("  [6/8] Layer 3 components & 44px mobile touch targets: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 7: ThemeContext and useTheme Export Contract
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(contextPath), "client/src/context/ThemeContext.jsx must exist");
  assert.ok(fs.existsSync(hookPath), "client/src/hooks/useTheme.js must exist");

  const contextCode = fs.readFileSync(contextPath, "utf-8");
  assert.match(contextCode, /export function ThemeProvider/);
  assert.match(contextCode, /export const ThemeContext/);
  assert.match(contextCode, /STORAGE_KEY\s*=\s*['"]inforge_theme['"]/);
  assert.match(contextCode, /localStorage\.setItem\((STORAGE_KEY|['"]inforge_theme['"])/);

  const hookCode = fs.readFileSync(hookPath, "utf-8");
  assert.match(hookCode, /export function useTheme/);
  console.log("  [7/8] ThemeContext, ThemeProvider, and useTheme hook exports: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 8: Production Build Verification (Vite bundle integrity)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(distHtmlPath), "client/dist/index.html must exist from production build");
  const distHtml = fs.readFileSync(distHtmlPath, "utf-8");
  assert.match(distHtml, /<div id="root">/);
  assert.match(distHtml, /inforge_theme/);

  const distAssetsDir = path.join(projectRoot, "client/dist/assets");
  assert.ok(fs.existsSync(distAssetsDir), "client/dist/assets must exist");
  const assetsFiles = fs.readdirSync(distAssetsDir);
  const hasCss = assetsFiles.some((f) => f.endsWith(".css"));
  const hasJs = assetsFiles.some((f) => f.endsWith(".js"));
  assert.ok(hasCss, "Compiled CSS bundle must exist in dist/assets");
  assert.ok(hasJs, "Compiled JS bundle must exist in dist/assets");
  console.log("  [8/8] Vite production build bundle integrity & CSS compilation: PASSED");

  console.log("Test 1.9: All 8 assertions passed cleanly! \u2705\n");
}

