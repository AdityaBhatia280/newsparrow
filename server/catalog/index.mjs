// Find more: a catalog of real programs, competitions, scholarships, research, internships and more, built by
// scripts/catalog/build.mjs. Every entry's official page answered when it was built (`checked`). Deadlines appear only
// with the words they were read from and where; everything else says to check the official site.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { normalizeForMatch } from "../../shared/text.mjs";
import { stateName } from "../../shared/taxonomy.mjs";
import { scoreOpportunity } from "../match.mjs";

const FILE = fileURLToPath(new URL("./catalog.json", import.meta.url));
let cache = null;

/** The catalog, read once per server process. */
export function loadCatalog() {
  if (cache) return cache;
  let data = { builtAt: null, items: [] };
  try {
    data = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const items = data.items.map((item) => ({
    ...item,
    interests: item.interests || [],
    grades: item.grades || [],
    states: item.states || [],
    tags: item.tags || [],
  }));
  cache = {
    builtAt: data.builtAt,
    items,
    byId: new Map(items.map((item) => [item.id, item])),
    haystack: items.map((item) => ` ${normalizeForMatch([item.name, item.org, item.tags.join(" "), item.states.map(stateName).join(" "), item.blurb].join(" "))} `),
  };
  return cache;
}

/** For tests: use this catalog instead of the file. */
export function setCatalog(data) {
  cache = null;
  if (data) {
    const items = data.items.map((item) => ({ interests: [], grades: [], states: [], tags: [], ...item }));
    cache = {
      builtAt: data.builtAt ?? null,
      items,
      byId: new Map(items.map((item) => [item.id, item])),
      haystack: items.map((item) => ` ${normalizeForMatch([item.name, item.org, item.tags.join(" "), item.blurb].join(" "))} `),
    };
  }
}

/** How well an entry fits a student, with up to three reasons. State-only entries sink for students elsewhere. */
export function scoreItem(item, profile, now = Date.now()) {
  const match = scoreOpportunity(
    {
      interests: item.interests,
      grades: item.grades,
      type: item.type,
      format: item.format,
      cost: item.cost,
      location: item.states.map(stateName).join(", "),
      deadline: upcoming(item, now) ? item.deadline.date : null,
    },
    profile,
    now,
  );
  if (item.states.length && profile.region) {
    if (item.states.includes(profile.region)) {
      match.score += 18;
      match.reasons = [`For students in ${stateName(profile.region)}`, ...match.reasons.filter((r) => !r.startsWith("In "))].slice(0, 3);
    } else {
      match.score -= 60;
      match.label = "Other state";
    }
  }
  return match;
}

/** True when the entry has a deadline read from its page that hasn't passed. */
export function upcoming(item, now = Date.now()) {
  return !!item.deadline?.date && Date.parse(item.deadline.date + "T23:59:59Z") >= now;
}

/** A Find more entry as the app shows it. */
export function itemJson(item, { match = null, saved = null, accepted = 0 } = {}) {
  return {
    id: item.id,
    name: item.name,
    org: item.org || null,
    url: item.url,
    site: new URL(item.url).hostname.replace(/^www\./, ""),
    type: item.type,
    interests: item.interests,
    format: item.format || null,
    cost: item.cost || null,
    states: item.states,
    tags: item.tags,
    blurb: item.blurb || null,
    deadline: item.deadline ? { date: item.deadline.date, quote: item.deadline.quote, from: item.deadline.from || item.url } : null,
    checked: item.checked || null,
    // Published by the program's own page, with the sentence it came from.
    acceptance: item.acceptance ? { ...item.acceptance, from: item.acceptance.from || item.url } : null,
    match: match ? { label: match.label, reasons: match.reasons, score: match.score } : null,
    saved,
    // How many Sparrow students said they got in, shown only from three up so no one can be singled out.
    accepted: accepted >= 3 ? accepted : 0,
  };
}

/**
 * Searches and filters the catalog. Options: q, type, interest, where ("near" | "all" | a state code), cost ("free"),
 * format ("virtual"), soon (only entries with an upcoming deadline), sort ("match" | "deadline" | "name").
 */
export function searchCatalog(profile, opts = {}, now = Date.now()) {
  const { items, haystack } = loadCatalog();
  const words = normalizeForMatch(opts.q || "").split(" ").filter(Boolean);
  const where = opts.where || "near";
  const home = profile.region && profile.region !== "INTL" ? profile.region : null;
  const scored = [];
  const typeCounts = {};
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (words.length && !words.every((w) => haystack[i].includes(` ${w}`))) continue;
    if (opts.interest && !item.interests.includes(opts.interest)) continue;
    if (where === "near" && item.states.length && !(home && item.states.includes(home))) continue;
    if (/^[A-Z]{2}$/.test(where) && !(item.states.includes(where) || (!item.states.length && opts.includeNational))) continue;
    if (opts.cost === "free" && !(item.cost === "free" || item.cost === "stipend")) continue;
    if (opts.format === "virtual" && item.format !== "virtual") continue;
    if (opts.soon && !upcoming(item, now)) continue;
    typeCounts[item.type] = (typeCounts[item.type] || 0) + 1;
    if (opts.type && item.type !== opts.type) continue;
    scored.push({ item, match: scoreItem(item, profile, now) });
  }
  const sort = opts.sort || (words.length ? "relevance" : "match");
  const dl = (x) => (upcoming(x.item, now) ? Date.parse(x.item.deadline.date) : Infinity);
  if (sort === "deadline") scored.sort((a, b) => dl(a) - dl(b) || b.match.score - a.match.score);
  else if (sort === "name") scored.sort((a, b) => a.item.name.localeCompare(b.item.name));
  else if (sort === "relevance") {
    const phrase = words.join(" ");
    const rel = (x) => (normalizeForMatch(x.item.name).includes(phrase) ? 100 : 0) + x.match.score;
    scored.sort((a, b) => rel(b) - rel(a));
  } else scored.sort((a, b) => b.match.score - a.match.score || dl(a) - dl(b) || a.item.name.localeCompare(b.item.name));
  return { total: scored.length, results: scored, typeCounts };
}

/** A few unsaved, well-matched entries for the weekly email, favoring ones with a deadline coming up. */
export function suggestFor(profile, skip, now = Date.now(), count = 3) {
  const { items } = loadCatalog();
  const home = profile.region && profile.region !== "INTL" ? profile.region : null;
  return items
    .filter((item) => !skip.has(item.id) && (!item.states.length || (home && item.states.includes(home))))
    .map((item) => {
      const match = scoreItem(item, profile, now);
      const days = upcoming(item, now) ? (Date.parse(item.deadline.date) - now) / 86_400_000 : null;
      return { item, match, rank: match.score + (days !== null && days >= 10 && days <= 75 ? 12 : 0) };
    })
    .filter((x) => x.match.eligible && x.match.score >= 38)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, count);
}
