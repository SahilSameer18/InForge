import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "../../../");

export async function run() {
  console.log("--- Running Test 1.11: Responsive Grid Rows & Dual-Layout Skeletons ---");

  const emailsApiPath = path.join(projectRoot, "client/src/api/emails.api.js");
  const useEmailsPath = path.join(projectRoot, "client/src/hooks/useEmails.js");
  const useDebouncePath = path.join(projectRoot, "client/src/hooks/useDebounce.js");
  const skeletonPath = path.join(projectRoot, "client/src/components/ui/Skeleton.jsx");
  const badgePath = path.join(projectRoot, "client/src/components/ui/Badge.jsx");
  const categoryFiltersPath = path.join(projectRoot, "client/src/components/inbox/CategoryFilters.jsx");
  const emailRowPath = path.join(projectRoot, "client/src/components/inbox/EmailRow.jsx");
  const emailListPath = path.join(projectRoot, "client/src/components/inbox/EmailList.jsx");
  const inboxPagePath = path.join(projectRoot, "client/src/pages/InboxPage.jsx");
  const distAssetsDir = path.join(projectRoot, "client/dist/assets");

  // --------------------------------------------------------------------------
  // ASSERTION 1: Layer 4 Service Layer (emails.api.js)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(emailsApiPath), "client/src/api/emails.api.js must exist");
  const emailsApiCode = fs.readFileSync(emailsApiPath, "utf-8");

  assert.match(emailsApiCode, /export\s+async\s+function\s+getEmails/, "emails.api.js must export getEmails()");
  assert.match(emailsApiCode, /export\s+async\s+function\s+getEmailById/, "emails.api.js must export getEmailById()");
  assert.match(emailsApiCode, /export\s+async\s+function\s+getEmailBody/, "emails.api.js must export getEmailBody()");
  assert.match(emailsApiCode, /signal/, "emails.api.js methods must accept AbortController signal for cancellation");

  const emailsApiModule = await import(pathToFileURL(emailsApiPath).href);
  assert.strictEqual(typeof emailsApiModule.getEmails, "function", "getEmails must be a function");
  assert.strictEqual(typeof emailsApiModule.getEmailById, "function", "getEmailById must be a function");
  assert.strictEqual(typeof emailsApiModule.getEmailBody, "function", "getEmailBody must be a function");
  console.log("  [1/7] Layer 4 API service contract & AbortController support: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 2: Layer 2 Hooks (useEmails.js & useDebounce.js)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(useEmailsPath), "client/src/hooks/useEmails.js must exist");
  assert.ok(fs.existsSync(useDebouncePath), "client/src/hooks/useDebounce.js must exist");

  const useEmailsCode = fs.readFileSync(useEmailsPath, "utf-8");
  assert.match(useEmailsCode, /AbortController/, "useEmails must instantiate AbortController to prevent race conditions");
  assert.match(useEmailsCode, /setCategory/, "useEmails must expose setCategory handler");
  assert.match(useEmailsCode, /setSearch/, "useEmails must expose setSearch handler");
  assert.match(useEmailsCode, /loadMore/, "useEmails must expose loadMore handler");
  assert.match(useEmailsCode, /refresh/, "useEmails must expose refresh handler");

  const useDebounceCode = fs.readFileSync(useDebouncePath, "utf-8");
  assert.match(useDebounceCode, /setTimeout/, "useDebounce must debounce value changes");
  assert.match(useDebounceCode, /clearTimeout/, "useDebounce must clean up timer on unmount/re-render");
  console.log("  [2/7] Layer 2 useEmails & useDebounce hook orchestration: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 3: Custom Multi-Variant Luxury Skeleton System (Skeleton.jsx)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(skeletonPath), "client/src/components/ui/Skeleton.jsx must exist");
  const skeletonCode = fs.readFileSync(skeletonPath, "utf-8");

  assert.match(skeletonCode, /export\s+function\s+Skeleton\b/, "Skeleton.jsx must export base Skeleton component");
  assert.match(skeletonCode, /export\s+function\s+SkeletonMessage\b/, "Skeleton.jsx must export SkeletonMessage banner");
  assert.match(skeletonCode, /export\s+function\s+SkeletonRow\b/, "Skeleton.jsx must export SkeletonRow component");
  assert.match(skeletonCode, /export\s+function\s+SkeletonTable\b/, "Skeleton.jsx must export SkeletonTable component");
  assert.match(skeletonCode, /message\s*=/, "SkeletonMessage and SkeletonTable must accept custom messages");
  assert.match(skeletonCode, /skeleton-pulse/, "Skeleton components must consume .skeleton-pulse animation class");
  assert.match(skeletonCode, /@\[900px\]:grid/, "SkeletonRow must mirror the 900px container-query grid dimensions of EmailRow");
  console.log("  [3/7] Custom multi-variant luxury Skeleton system with message support: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 4: WAI-ARIA 1.2 Table, Row, and Cell Semantics
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(emailListPath), "client/src/components/inbox/EmailList.jsx must exist");
  assert.ok(fs.existsSync(emailRowPath), "client/src/components/inbox/EmailRow.jsx must exist");

  const emailListCode = fs.readFileSync(emailListPath, "utf-8");
  const emailRowCode = fs.readFileSync(emailRowPath, "utf-8");

  assert.match(emailListCode, /role=['"]table['"]/, "EmailList container must declare role='table'");
  assert.match(emailListCode, /aria-label=['"]Inbox Messages['"]/, "EmailList must declare accessible aria-label");
  assert.match(emailListCode, /role=['"]columnheader['"]/, "EmailList header row must declare role='columnheader'");

  assert.match(emailRowCode, /role=['"]row['"]/, "EmailRow must declare role='row'");
  assert.match(emailRowCode, /role=['"]cell['"]/, "EmailRow must declare role='cell' on all columns");
  assert.match(emailRowCode, /tabIndex=\{0\}/, "EmailRow must be keyboard focusable (tabIndex={0})");
  assert.match(emailRowCode, /onKeyDown/, "EmailRow must support keyboard selection via Enter/Space");
  console.log("  [4/7] WAI-ARIA 1.2 table, row, cell semantics and keyboard accessibility: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 5: Container Query Reflow & Touch Ergonomics
  // --------------------------------------------------------------------------
  assert.match(
    emailRowCode,
    /@\[900px\]:grid/,
    "EmailRow must define @[900px]:grid for container query reflow"
  );
  assert.match(
    emailRowCode,
    /@\[900px\]:grid-cols-\[200px_1fr_130px_110px\]/,
    "EmailRow must define 4-column container grid matching the 900px desktop table threshold"
  );

  assert.ok(fs.existsSync(categoryFiltersPath), "client/src/components/inbox/CategoryFilters.jsx must exist");
  const categoryFiltersCode = fs.readFileSync(categoryFiltersPath, "utf-8");
  assert.match(categoryFiltersCode, /touch-target/, "CategoryFilters must enforce >=44px touch targets (.touch-target)");
  assert.match(categoryFiltersCode, /overflow-x-auto/, "CategoryFilters must support horizontal scroll-snap");
  console.log("  [5/7] Container query (@[900px]) reflow and >=44px touch ergonomics: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 6: Luxury Category Badge Semantic Tints (Badge.jsx)
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(badgePath), "client/src/components/ui/Badge.jsx must exist");
  const badgeCode = fs.readFileSync(badgePath, "utf-8");

  assert.match(badgeCode, /PROTECTED/, "Badge must support PROTECTED category");
  assert.match(badgeCode, /RECEIPT/, "Badge must support RECEIPT category");
  assert.match(badgeCode, /NEWSLETTER/, "Badge must support NEWSLETTER category");
  assert.match(badgeCode, /var\(--steel\)/, "Badge must map PROTECTED to --steel token");
  assert.match(badgeCode, /var\(--brass\)/, "Badge must map RECEIPT to --brass token");
  assert.match(badgeCode, /var\(--accent-primary\)/, "Badge must map NEWSLETTER to --accent-primary token");
  console.log("  [6/7] Luxury Category Badge semantic color tokens and subcategories: PASSED");

  // --------------------------------------------------------------------------
  // ASSERTION 7: Production Build Bundle & Compiled CSS Verification
  // --------------------------------------------------------------------------
  assert.ok(fs.existsSync(distAssetsDir), "client/dist/assets must exist");
  const assetFiles = fs.readdirSync(distAssetsDir);
  const cssBundle = assetFiles.find((f) => f.endsWith(".css"));
  const jsBundle = assetFiles.find((f) => f.endsWith(".js"));

  assert.ok(cssBundle, "Compiled CSS bundle must exist in dist/assets");
  assert.ok(jsBundle, "Compiled JS bundle must exist in dist/assets");

  const compiledCss = fs.readFileSync(path.join(distAssetsDir, cssBundle), "utf-8");
  assert.match(compiledCss, /min-height:\s*44px/i, "Compiled CSS must preserve touch-target rule");
  assert.match(compiledCss, /env\(safe-area-inset-bottom\)/, "Compiled CSS must preserve safe-bottom rule");
  console.log("  [7/7] Production bundle integrity & compiled CSS verification: PASSED");

  console.log("Test 1.11: All 7 assertions passed cleanly! \u2705\n");
}
