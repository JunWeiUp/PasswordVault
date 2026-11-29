import type { Item } from "../store";
import {
  hostOf,
  isWildcardSite,
  newID,
  normalizeAccountIDs,
  rootDomainOf,
  siteEntries,
  wildcardSuggestionsFor,
} from "./model";

export type CredDiffKind = "same" | "diff_pw" | "diff_user";
export type DiffPwMode = "extra" | "history";
export type MergeSiteMode = "wildcard" | "exact" | "custom";

export interface RelatedAccount {
  item: Item;
  root: string;
  kind: CredDiffKind;
  score: number;
}

export interface SiteCandidate {
  url: string;
  host: string;
  wild: boolean;
  added: boolean;
}

const credKey = (user: unknown, pw: unknown) =>
  `${String(user ?? "").trim().toLowerCase()}\0${String(pw ?? "")}`;

export function rootsOf(item: Item): string[] {
  return [...new Set(siteEntries(item.url ?? "").map(u => rootDomainOf(hostOf(u))).filter(Boolean))];
}

export function credDiffKind(primary: Item, src: Item): CredDiffKind {
  const existing = new Set<string>([
    credKey(primary.username, primary.password),
    ...(primary.accounts ?? []).map((a: any) => credKey(a.username, a.password)),
  ]);
  if (existing.has(credKey(src.username, src.password))) return "same";
  if (String(primary.username ?? "").trim().toLowerCase() === String(src.username ?? "").trim().toLowerCase()) {
    return "diff_pw";
  }
  return "diff_user";
}

export function subdomainLabelOf(src: Item, primary: Item): string {
  const pHosts = new Set(siteEntries(primary.url ?? "").map(hostOf).filter(Boolean));
  const diffHost = siteEntries(src.url ?? "").map(hostOf).find(h => h && !pHosts.has(h));
  if (diffHost) {
    const clean = diffHost.replace(/^\*\./, "");
    const root = rootDomainOf(clean);
    const sub = clean.endsWith(`.${root}`) ? clean.slice(0, -(root.length + 1)) : "";
    if (sub) return sub.split(".")[0];
  }
  if (src.title && src.title !== primary.title) return String(src.title).slice(0, 18);
  return src.username && src.username !== primary.username ? String(src.username) : "备用账号";
}

export function relatedAccountsFor(item: Item, allItems: Item[]): RelatedAccount[] {
  if (item.type !== "password" || item.isDeleted) return [];
  const myRoots = new Set(rootsOf(item));
  const myTitle = String(item.title ?? "").trim().toLowerCase();
  const out: RelatedAccount[] = [];
  for (const x of allItems) {
    if (x.id === item.id || x.type !== "password" || x.isDeleted) continue;
    const xRoots = rootsOf(x);
    const sharedRoot = xRoots.find(r => myRoots.has(r));
    const sameTitle = !!myTitle && String(x.title ?? "").trim().toLowerCase() === myTitle;
    if (!sharedRoot && !sameTitle) continue;
    const kind = credDiffKind(item, x);
    out.push({
      item: x,
      root: sharedRoot || String(item.title ?? "关联网站"),
      kind,
      score: kind === "same" ? 3 : sharedRoot ? 2 : 1,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function mergeTitleSuggestions(primary: Item, sources: Item[]): string[] {
  const all = [primary, ...sources];
  const titles = [...new Set(all.map(x => String(x.title ?? "").trim()).filter(Boolean))];
  const hosts = [...new Set(all.flatMap(x => siteEntries(x.url ?? "").map(hostOf)).filter(Boolean))];
  const roots = [...new Set(hosts.map(rootDomainOf).filter(Boolean))];
  const out: string[] = [];
  if (roots.length === 1) {
    const r = roots[0];
    const pretty = r === "aws.amazon.com" ? "AWS 控制台（aws.amazon.com）" : r;
    if (!titles.includes(pretty)) out.push(pretty);
  }
  for (const t of titles) if (!out.includes(t)) out.push(t);
  return out.slice(0, 3);
}

export function mergeExactSitesOf(all: Item[]): { list: SiteCandidate[]; dup: number } {
  const pHostSet = new Set(siteEntries(all[0]?.url ?? "").map(hostOf).filter(Boolean));
  const list: SiteCandidate[] = [];
  const seen = new Set<string>();
  let dup = 0;
  all.forEach((x, idx) => {
    for (const u of siteEntries(x.url ?? "")) {
      const h = hostOf(u) || u.trim();
      if (!h) continue;
      if (seen.has(h)) {
        dup++;
        continue;
      }
      seen.add(h);
      list.push({ url: u.trim(), host: h, wild: isWildcardSite(u), added: idx > 0 && !pHostSet.has(h) });
    }
  });
  return { list, dup };
}

export function resolveMergedSites(
  all: Item[],
  siteMode: MergeSiteMode,
  pickedWild: string,
  customSites: string[],
): { sites: SiteCandidate[]; wilds: string[]; exactList: SiteCandidate[]; dup: number } {
  const { list, dup } = mergeExactSitesOf(all);
  const wilds = wildcardSuggestionsFor(list.map(s => s.host));
  if (siteMode === "wildcard" && wilds.length) {
    const w = pickedWild && wilds.includes(pickedWild) ? pickedWild : wilds[0];
    return { sites: [{ url: w, host: w, wild: true, added: true }], wilds, exactList: list, dup };
  }
  if (siteMode === "custom") {
    const pHosts = new Set(siteEntries(all[0]?.url ?? "").map(hostOf).filter(Boolean));
    const sites = customSites
      .map(s => s.trim())
      .filter(Boolean)
      .map(u => {
        const h = hostOf(u) || u;
        return { url: u, host: h, wild: isWildcardSite(u), added: !pHosts.has(h) };
      });
    return { sites, wilds, exactList: list, dup };
  }
  return { sites: list, wilds, exactList: list, dup };
}

export interface MergeOptions {
  title: string;
  resolvedUrls: string[];
  labels: Record<string, string>;
  modes: Record<string, DiffPwMode>;
  nowIso?: string;
}

export function buildMergedAccount(
  primary: Item,
  sources: Item[],
  opts: MergeOptions,
): { merged: Item; dedupSame: number; addedExtra: number } {
  const at = opts.nowIso ?? new Date().toISOString();
  const merged: Item = JSON.parse(JSON.stringify(primary));
  merged.accounts = normalizeAccountIDs(merged.accounts ?? []);
  merged.tags = [...(merged.tags ?? [])];
  merged.passwordHistory = [...(merged.passwordHistory ?? [])];
  merged.passkeys = [...(merged.passkeys ?? [])];
  merged.customFields = [...(merged.customFields ?? [])];

  const seenCred = new Set<string>([
    credKey(merged.username, merged.password),
    ...merged.accounts.map((a: any) => credKey(a.username, a.password)),
  ]);
  const seenHist = new Set<string>(merged.passwordHistory.map((h: any) => String(h.password ?? "")));
  const seenPasskey = new Set<string>(merged.passkeys.map((pk: any) => String(pk.id ?? pk.credentialId ?? "")));

  let dedupSame = 0;
  let addedExtra = 0;

  for (const s of sources) {
    const kind = credDiffKind(merged, s);
    const mode = opts.modes[s.id] ?? "extra";
    if (kind === "same") {
      dedupSame++;
    } else if (kind === "diff_pw" && mode === "history") {
      const oldPw = String(s.password ?? "");
      if (oldPw && !seenHist.has(oldPw)) {
        seenHist.add(oldPw);
        merged.passwordHistory.unshift({ password: oldPw, changedAt: s.updatedAt ?? at });
      }
    } else {
      const k = credKey(s.username, s.password);
      if (!seenCred.has(k)) {
        seenCred.add(k);
        merged.accounts.push({
          id: newID(),
          label: (opts.labels[s.id] ?? "").trim() || subdomainLabelOf(s, primary),
          username: s.username ?? "",
          password: s.password ?? "",
          ...(s.passwordHistory?.length ? { passwordHistory: JSON.parse(JSON.stringify(s.passwordHistory)) } : {}),
        });
        addedExtra++;
      }
    }

    for (const ex of s.accounts ?? []) {
      const k = credKey(ex.username, ex.password);
      if (!seenCred.has(k)) {
        seenCred.add(k);
        merged.accounts.push({ ...JSON.parse(JSON.stringify(ex)), id: newID() });
        addedExtra++;
      }
    }

    if (!merged.secret && s.secret) {
      merged.secret = s.secret;
      if (!merged.period && s.period) merged.period = s.period;
    }
    if (!merged.email && s.email) merged.email = s.email;

    for (const t of s.tags ?? []) {
      if (t && !merged.tags.includes(t)) merged.tags.push(t);
    }
    for (const h of s.passwordHistory ?? []) {
      const pw = String(h.password ?? "");
      if (pw && !seenHist.has(pw)) {
        seenHist.add(pw);
        merged.passwordHistory.push({ ...h });
      }
    }
    for (const pk of s.passkeys ?? []) {
      const pkId = String(pk.id ?? pk.credentialId ?? "");
      if (!pkId || !seenPasskey.has(pkId)) {
        if (pkId) seenPasskey.add(pkId);
        merged.passkeys.push(JSON.parse(JSON.stringify(pk)));
      }
    }
    for (const cf of s.customFields ?? []) {
      const dupCf = merged.customFields.some((m: any) => m.label === cf.label && m.value === cf.value);
      if (!dupCf) merged.customFields.push(JSON.parse(JSON.stringify(cf)));
    }
    const sNote = String(s.note ?? "").trim();
    const mNote = String(merged.note ?? "").trim();
    if (sNote && sNote !== mNote) {
      merged.note = mNote ? `${mNote}\n\n—— 合并自 ${s.title || "未命名账号"} ——\n${sNote}` : sNote;
    }
  }

  merged.title = opts.title.trim() || merged.title;
  merged.url = opts.resolvedUrls.filter(Boolean).join(" ");
  merged.updatedAt = at;
  return { merged, dedupSame, addedExtra };
}
