// Find more ("Need more to apply to? Look here"): search the catalog, open an entry, save it to your list, or suggest one.
import { z } from "zod";
import { INTERESTS, STATES, ids, stateName } from "../../shared/taxonomy.mjs";
import { itemJson, loadCatalog, scoreItem, searchCatalog, upcoming } from "../catalog/index.mjs";
import { KINDS } from "../ai/capture.mjs";
import { pgArray } from "../db/index.mjs";
import { fail, parseWith } from "../http.mjs";
import { loadMatchProfile } from "../models.mjs";
import { detailJson, ownCapture, saveRaw } from "./captures.mjs";

const STATE_CODES = new Set(STATES.map(([code]) => code));
const INTEREST_IDS = new Set(ids(INTERESTS));
const int = (v, min, max, fallback) => {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Which entries this student saved (entry id → their opportunity id), and how many students got into each. */
async function extras(ctx, entryIds) {
  if (!entryIds.length) return { saved: new Map(), accepted: new Map() };
  const list = pgArray(entryIds);
  const [saved, accepted] = await Promise.all([
    ctx.db.query("select catalog_id, id from captures where user_id = $1 and catalog_id = any($2::text[])", [ctx.user.id, list]),
    ctx.db.query(
      "select catalog_id, count(distinct user_id)::int as n from captures where catalog_id = any($1::text[]) and result = 'accepted' group by catalog_id",
      [list],
    ),
  ]);
  return { saved: new Map(saved.map((r) => [r.catalog_id, r.id])), accepted: new Map(accepted.map((r) => [r.catalog_id, r.n])) };
}

async function search(ctx) {
  const q = ctx.query;
  const profile = await loadMatchProfile(ctx.db, ctx.user.id);
  const where = q.get("where");
  const opts = {
    q: (q.get("q") || "").slice(0, 120),
    type: KINDS.includes(q.get("type")) ? q.get("type") : null,
    interest: INTEREST_IDS.has(q.get("interest")) ? q.get("interest") : null,
    where: where === "all" || STATE_CODES.has(where) ? where : "near",
    includeNational: q.get("national") === "1",
    cost: q.get("cost") === "free" ? "free" : null,
    format: q.get("format") === "virtual" ? "virtual" : null,
    soon: q.get("soon") === "1",
    sort: ["match", "deadline", "name"].includes(q.get("sort")) ? q.get("sort") : null,
  };
  const offset = int(q.get("offset"), 0, 10_000, 0);
  const limit = int(q.get("limit"), 1, 60, 24);
  const now = ctx.services.now().getTime();
  const { total, results, typeCounts } = searchCatalog(profile, opts, now);
  const page = results.slice(offset, offset + limit);
  const { saved, accepted } = await extras(ctx, page.map((r) => r.item.id));
  const catalog = loadCatalog();
  return {
    total,
    offset,
    limit,
    typeCounts,
    size: catalog.items.length,
    builtAt: catalog.builtAt,
    home: profile.region && profile.region !== "INTL" ? { code: profile.region, name: stateName(profile.region) } : null,
    items: page.map(({ item, match }) => itemJson(item, { match, saved: saved.get(item.id) ?? null, accepted: accepted.get(item.id) ?? 0 })),
  };
}

function entry(slug) {
  const item = loadCatalog().byId.get(String(slug || ""));
  if (!item) fail(404, "That entry isn't in Find more anymore.");
  return item;
}

async function detail(ctx) {
  const item = entry(ctx.params.slug);
  const profile = await loadMatchProfile(ctx.db, ctx.user.id);
  const now = ctx.services.now().getTime();
  // A few like it: same kind and a shared interest, national or in the student's state.
  const home = profile.region;
  const similar = loadCatalog()
    .items.filter((o) => o.id !== item.id && o.type === item.type && o.interests.some((i) => item.interests.includes(i)) && (!o.states.length || o.states.includes(home)))
    .map((o) => ({ o, match: scoreItem(o, profile, now) }))
    .sort((a, b) => b.match.score - a.match.score)
    .slice(0, 4);
  const { saved, accepted } = await extras(ctx, [item.id, ...similar.map((s) => s.o.id)]);
  return {
    ...itemJson(item, { match: scoreItem(item, profile, now), saved: saved.get(item.id) ?? null, accepted: accepted.get(item.id) ?? 0 }),
    similar: similar.map(({ o, match }) => itemJson(o, { match, saved: saved.get(o.id) ?? null, accepted: accepted.get(o.id) ?? 0 })),
  };
}

/** Adds an entry to the student's list, with the facts Sparrow has for it and a two-step starting checklist. */
async function save(ctx) {
  const item = entry(ctx.params.slug);
  const now = ctx.services.now().getTime();
  const saved = await saveRaw(ctx, { url: item.url, title: item.name, questions: [], source: "catalog" });
  const deadline = upcoming(item, now) ? item.deadline : null;
  if (saved.created) {
    await ctx.db.query(
      `update captures set organization = $3, kind = $4, summary = $5, location = $6, deadline = $7::date, deadline_quote = $8, catalog_id = $9
        where id = $1 and user_id = $2`,
      [
        saved.id, ctx.user.id, item.org || null, KINDS.includes(item.type) ? item.type : "other", item.blurb || null,
        item.states.length ? item.states.map(stateName).join(", ") : item.format === "virtual" ? "Online" : null,
        deadline?.date ?? null, deadline?.quote ?? null, item.id,
      ],
    );
    const steps = ["Check eligibility and dates on the official page", "Submit the application"];
    for (const [position, title] of steps.entries())
      await ctx.db.query("insert into capture_steps (capture_id, user_id, title, due, position) values ($1, $2, $3, $4::date, $5)", [
        saved.id, ctx.user.id, title, position === steps.length - 1 ? deadline?.date ?? null : null, position,
      ]);
  } else {
    await ctx.db.query("update captures set catalog_id = coalesce(catalog_id, $3) where id = $1 and user_id = $2", [saved.id, ctx.user.id, item.id]);
  }
  return { created: saved.created, capture: await detailJson(ctx, await ownCapture(ctx, saved.id)) };
}

const suggestion = z.object({
  url: z
    .string()
    .trim()
    .max(2000)
    .refine((v) => {
      try {
        const u = new URL(v);
        return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password;
      } catch {
        return false;
      }
    }, "Paste the program's official web address."),
  name: z.string().trim().max(200).optional(),
  note: z.string().trim().max(1000).optional(),
});

/** A program a student thinks belongs in Find more. Sparrow's admins check it before it's added. */
async function suggest(ctx) {
  const body = parseWith(suggestion, await ctx.body(4000));
  const [{ n }] = await ctx.db.query("select count(*)::int as n from catalog_suggestions where user_id = $1 and created_at > now() - interval '1 day'", [ctx.user.id]);
  if (n >= 10) fail(429, "That's plenty for today. Thank you! Suggest more tomorrow.");
  await ctx.db.query("insert into catalog_suggestions (user_id, url, name, note) values ($1, $2, $3, $4)", [ctx.user.id, body.url, body.name || null, body.note || null]);
  return { received: true };
}

export default [
  { method: "GET", path: "/api/catalog", access: "app", handler: search },
  { method: "GET", path: "/api/catalog/:slug", access: "app", handler: detail },
  { method: "POST", path: "/api/catalog/:slug/save", access: "app", handler: save },
  { method: "POST", path: "/api/catalog-suggestions", access: "app", handler: suggest },
];
