import type { Item } from "../store";
export const normalizeSecret = (value: string) => value.replace(/\s/g, "").toUpperCase();
export const validPeriod = (value: unknown) => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 86400;
export function setupLink(item: Partial<Item>): string {
  return `otpauth://totp/${encodeURIComponent(`${item.title ?? ""}:${item.username ?? ""}`)}?secret=${encodeURIComponent(normalizeSecret(item.secret ?? ""))}&issuer=${encodeURIComponent(item.title ?? "")}&period=${item.period ?? 30}&algorithm=SHA1&digits=6`;
}
/** Separators accepted between sites in an account's `url` field (core matching uses the same set). */
export const SITE_SEPARATORS = /[\s,;]+/;
/** True when a site token is a wildcard subdomain rule like `*.signin.aws.amazon.com`. */
export function isWildcardSite(entry: string): boolean {
  const clean = entry.trim().replace(/^https?:\/\//i, "").split(/[/?#]/)[0].toLowerCase();
  if (!clean.startsWith("*.")) return false;
  const suffix = clean.slice(2);
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(suffix);
}
export function websites(value: string): string[] {
  return value.split(SITE_SEPARATORS).filter(Boolean).flatMap(part => {
    if (isWildcardSite(part)) {
      const clean = part.trim().replace(/^https?:\/\//i, "").split(/[/?#]/)[0].toLowerCase();
      return [clean];
    }
    const candidate = part.includes(":") ? part : `https://${part}`;
    return /^https?:\/\/[^\s/]+(?:\/.*)?$/i.test(candidate) ? [candidate] : [];
  });
}
let sequence = 0;
export const newID = () => `entry-${Date.now().toString(36)}-${++sequence}-${Math.random().toString(36).slice(2)}`;
export function normalizeAccountIDs(accounts: any[]): any[] {
  const seen = new Set<string>();
  return accounts.map(a => { let id = a.id; if (!id || seen.has(id)) id = newID(); seen.add(id); return { ...a, id }; });
}
export const colors = ["", "红色", "橙色", "黄色", "绿色", "蓝色", "紫色", "粉色", "青色"];

/** Hostname without "www.", lower-cased (preserves `*.suffix` wildcards); "" when not a web address. */
export function hostOf(url: string): string {
  if (isWildcardSite(url)) return url.trim().replace(/^https?:\/\//i, "").split(/[/?#]/)[0].toLowerCase();
  try { return new URL(url.includes("://") ? url : `https://${url}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
}
/** URL safe to open in a browser (strips `*.` to open the base domain). */
export function openableSiteUrl(entry: string): string {
  if (isWildcardSite(entry)) return `https://${hostOf(entry).slice(2)}`;
  return entry.includes("://") ? entry : `https://${entry}`;
}
/** Extracts a grouping root domain (handles `aws.amazon.com` and common two-label ccSLDs). */
export function rootDomainOf(host: string): string {
  const h = String(host || "").replace(/^\*\./, "").toLowerCase().trim();
  if (!h || /^\d+(\.\d+){3}$/.test(h) || h === "localhost") return h;
  const parts = h.split(".").filter(Boolean);
  if (parts.length <= 2) return h;
  if (parts.slice(-3).join(".") === "aws.amazon.com") return "aws.amazon.com";
  const sld2 = new Set(["co", "com", "net", "org", "gov", "edu", "ac"]);
  if (parts.length >= 3 && sld2.has(parts[parts.length - 2]) && parts[parts.length - 1].length === 2) {
    return parts.slice(-3).join(".");
  }
  return parts.slice(-2).join(".");
}
/** Suggests `*.suffix` wildcard patterns (longest common suffix + root domain) for a set of hosts. */
export function wildcardSuggestionsFor(hosts: string[]): string[] {
  const clean = [...new Set(hosts.map(h => String(h || "").replace(/^\*\./, "").toLowerCase()).filter(Boolean))];
  if (!clean.length) return [];
  const out: string[] = [];
  const add = (w: string) => { if (w && !out.includes(w)) out.push(w); };
  const split = clean.map(h => h.split("."));
  const minLen = Math.min(...split.map(p => p.length));
  const common: string[] = [];
  for (let i = 1; i <= minLen; i++) {
    const tok = split[0][split[0].length - i];
    if (split.every(p => p[p.length - i] === tok)) common.unshift(tok);
    else break;
  }
  const root = rootDomainOf(clean[0]);
  const rootParts = root.split(".");
  if (clean.length > 1 && common.length >= rootParts.length) add(`*.${common.join(".")}`);
  else if (clean.length === 1 && split[0].length > rootParts.length) add(`*.${split[0].slice(1).join(".")}`);
  const roots = [...new Set(clean.map(rootDomainOf).filter(Boolean))];
  if (roots.length === 1 && roots[0].includes(".")) add(`*.${roots[0]}`);
  return out;
}
/** The raw site entries of an account (kept verbatim for editing). */
export const siteEntries = (value: string): string[] => value.split(SITE_SEPARATORS).filter(Boolean);
