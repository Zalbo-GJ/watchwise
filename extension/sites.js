// Per-site tracking helpers (pure, no chrome.* calls). ES module.
// sites shape: { [pageOrigin]: { players: string[] } } where players are origin patterns.

const STATIC_HOSTS = ["https://www.netflix.com/*", "http://localhost:3010/*"];

export function originPattern(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return `${u.origin}/*`;
  } catch {
    return null;
  }
}

export function planGrant(pageOrigin, frameOrigins = []) {
  const out = [];
  for (const raw of [pageOrigin, ...frameOrigins]) {
    const p = originPattern(raw);
    if (p && !out.includes(p)) out.push(p);
  }
  // The page itself must be web-grantable, otherwise there is nothing to track.
  return originPattern(pageOrigin) ? out : [];
}

export function addSite(sites, pageOrigin, patterns) {
  const page = originPattern(pageOrigin);
  return { ...sites, [pageOrigin]: { players: patterns.filter((p) => p !== page) } };
}

export function removeSite(sites, pageOrigin) {
  if (!sites[pageOrigin]) return { sites: { ...sites }, revoke: [] };
  const { [pageOrigin]: gone, ...rest } = sites;
  const inUse = new Set();
  for (const [origin, s] of Object.entries(rest)) {
    inUse.add(originPattern(origin));
    for (const p of s.players || []) inUse.add(p);
  }
  const candidates = [originPattern(pageOrigin), ...(gone.players || [])];
  const revoke = [];
  for (const p of candidates) {
    if (p && !inUse.has(p) && !STATIC_HOSTS.includes(p) && !revoke.includes(p)) revoke.push(p);
  }
  return { sites: rest, revoke };
}

export function siteKind(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return "unsupported";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "unsupported";
  if (u.origin === "https://www.netflix.com") return "netflix";
  if (u.origin === "http://localhost:3010") return "watchwise";
  if (u.hostname === "chromewebstore.google.com") return "unsupported";
  if (u.hostname === "chrome.google.com" && u.pathname.startsWith("/webstore")) return "unsupported";
  return "other";
}
