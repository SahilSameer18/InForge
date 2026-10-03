import dns from "node:dns";
import net from "node:net";
import https from "node:https";

/**
 * SSRF-safe outbound HTTP client.
 *
 * InForge dereferences URLs that arrive inside untrusted email headers (List-Unsubscribe). A
 * malicious sender could point those at cloud metadata (169.254.169.254), localhost, or private
 * network services. Defenses, in layers:
 *   1. Static URL policy: https only, default port, no embedded credentials, no internal-looking names.
 *   2. Address policy applied at CONNECT time via a custom DNS `lookup`, so DNS rebinding (a name that
 *      resolves public during validation and private during connect) cannot bypass it.
 *   3. Redirects are followed manually (bounded) and every hop is re-validated.
 *   4. Hard total deadline, response body is never read into memory.
 */

export class UnsafeUrlError extends Error {
  constructor(message) {
    super(message);
    this.name = "UnsafeUrlError";
    this.isPermanent = true;
  }
}

const V4_BLOCKED_RANGES = [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local (cloud metadata)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

function ipv4ToInt(ip) {
  return ip.split(".").reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function isBlockedIPv4(ip) {
  const value = ipv4ToInt(ip);
  return V4_BLOCKED_RANGES.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (value & mask) === (ipv4ToInt(base) & mask);
  });
}

/**
 * Expands an IPv6 literal into 8 numeric hextets. Returns null if it cannot be parsed.
 * @param {string} ip
 * @returns {number[]|null}
 */
export function parseIPv6(ip) {
  let address = ip.split("%")[0].toLowerCase();

  // Convert an embedded dotted IPv4 tail (e.g. ::ffff:10.0.0.1) into two hextets
  const lastColon = address.lastIndexOf(":");
  const tail = address.slice(lastColon + 1);
  if (tail.includes(".")) {
    if (net.isIPv4(tail) === false) return null;
    const [a, b, c, d] = tail.split(".").map(Number);
    address = `${address.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const halves = address.split("::");
  if (halves.length > 2) return null;

  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;

  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  if (groups.length !== 8) return null;

  const hextets = groups.map((g) => parseInt(g, 16));
  return hextets.some((h) => Number.isNaN(h) || h < 0 || h > 0xffff) ? null : hextets;
}

/**
 * True when an IP address must NOT be contacted from the server (private, loopback, link-local,
 * multicast, reserved, or an unparseable value — fail-closed).
 *
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateAddress(ip) {
  const family = net.isIP(String(ip));
  if (family === 4) return isBlockedIPv4(ip);
  if (family !== 6) return true;

  const h = parseIPv6(ip);
  if (!h) return true;

  const embeddedV4 = `${h[6] >> 8}.${h[6] & 255}.${h[7] >> 8}.${h[7] & 255}`;
  const first6Zero = h.slice(0, 6).every((x) => x === 0);

  if (h.every((x) => x === 0)) return true; // :: unspecified
  if (first6Zero && h[6] === 0 && h[7] === 1) return true; // ::1 loopback
  if (first6Zero) return true; // deprecated IPv4-compatible ::a.b.c.d
  if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) return isBlockedIPv4(embeddedV4); // IPv4-mapped
  if (h[0] === 0x64 && h[1] === 0xff9b) return true; // 64:ff9b::/96 NAT64
  if ((h[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((h[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((h[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true; // documentation
  if (h[0] === 0x0100 && h.slice(1, 4).every((x) => x === 0)) return true; // discard-only
  return false;
}

/**
 * Validates an outbound URL against the static policy. Throws UnsafeUrlError when rejected.
 *
 * @param {string|URL} input
 * @returns {URL}
 */
export function validateOutboundUrl(input) {
  let url;
  try {
    url = input instanceof URL ? input : new URL(String(input));
  } catch {
    throw new UnsafeUrlError("Outbound URL is not a valid absolute URL.");
  }

  if (url.protocol !== "https:") {
    throw new UnsafeUrlError("Only https:// URLs may be contacted.");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("URLs with embedded credentials are not allowed.");
  }
  if (url.port && url.port !== "443") {
    throw new UnsafeUrlError("Only the default HTTPS port (443) may be contacted.");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");

  if (net.isIP(host)) {
    if (isPrivateAddress(host)) {
      throw new UnsafeUrlError("URL targets a private, loopback, or reserved IP address.");
    }
    return url;
  }

  const internalSuffixes = [".localhost", ".local", ".internal", ".localdomain", ".lan", ".home", ".corp"];
  if (
    host === "localhost" ||
    !host.includes(".") ||
    internalSuffixes.some((suffix) => host.endsWith(suffix))
  ) {
    throw new UnsafeUrlError("URL targets an internal or non-public hostname.");
  }

  return url;
}

/**
 * DNS lookup that refuses to resolve to a private/reserved address. Passed to https.request so the
 * check is applied to the exact address the socket will connect to (defeats DNS rebinding).
 */
export function guardedLookup(hostname, options, callback) {
  const lookupOptions = typeof options === "function" ? {} : options || {};
  const done = typeof options === "function" ? options : callback;

  dns.lookup(hostname, { ...lookupOptions, all: true, verbatim: true }, (error, addresses) => {
    if (error) return done(error);

    const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: lookupOptions.family || 4 }];
    const blocked = list.find((entry) => isPrivateAddress(entry.address));
    if (!list.length || blocked) {
      return done(new UnsafeUrlError(`Hostname '${hostname}' resolves to a private or reserved address.`));
    }

    if (lookupOptions.all) return done(null, list);
    return done(null, list[0].address, list[0].family);
  });
}

function requestOnce({ url, method, headers, body, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? null : Buffer.from(body);
    const req = https.request(
      url,
      {
        method,
        lookup: guardedLookup,
        agent: false,
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": "InForge-Unsubscribe/1.0 (+https://inforge-s.vercel.app)",
          Accept: "*/*",
          ...headers,
          ...(payload ? { "Content-Length": String(payload.length) } : {}),
        },
      },
      (res) => {
        res.resume(); // discard the body — we only need the status line and Location header
        res.on("end", () => resolve({ status: res.statusCode, location: res.headers.location || null }));
        res.on("error", reject);
      }
    );

    req.on("error", (error) => {
      if (error?.name === "AbortError" || error?.name === "TimeoutError") {
        const timeoutError = new Error(`Outbound request timed out after ${timeoutMs}ms`);
        timeoutError.code = "ETIMEDOUT";
        return reject(timeoutError);
      }
      return reject(error);
    });

    if (payload) req.write(payload);
    req.end();
  });
}

/**
 * Performs an SSRF-safe HTTPS request, following up to `maxRedirects` redirects with every hop
 * re-validated.
 *
 * @param {Object} params
 * @param {string} params.url
 * @param {"GET"|"POST"} [params.method="GET"]
 * @param {Record<string,string>} [params.headers]
 * @param {string|null} [params.body]
 * @param {number} [params.timeoutMs=8000] - Total deadline per hop
 * @param {number} [params.maxRedirects=3]
 * @returns {Promise<{ status: number, finalUrl: string }>}
 */
export async function safeRequest({
  url,
  method = "GET",
  headers = {},
  body = null,
  timeoutMs = 8000,
  maxRedirects = 3,
}) {
  let currentUrl = validateOutboundUrl(url);
  let currentMethod = method;
  let currentBody = body;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const { status, location } = await requestOnce({
      url: currentUrl,
      method: currentMethod,
      headers,
      body: currentBody,
      timeoutMs,
    });

    const isRedirect = [301, 302, 303, 307, 308].includes(status) && location;
    if (!isRedirect) {
      return { status, finalUrl: currentUrl.toString() };
    }

    // Re-validate the redirect target with the same policy — a public host may redirect inward.
    currentUrl = validateOutboundUrl(new URL(location, currentUrl));
    if (status !== 307 && status !== 308) {
      currentMethod = "GET";
      currentBody = null;
    }
  }

  throw new UnsafeUrlError(`Too many redirects (limit ${maxRedirects}).`);
}

export default {
  UnsafeUrlError,
  parseIPv6,
  isPrivateAddress,
  validateOutboundUrl,
  guardedLookup,
  safeRequest,
};
