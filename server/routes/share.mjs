// "Send to a friend": a public page with one opportunity's facts as read from its official page, and a way to save it.
// Never the sender's name, notes, answers, checklist, recommenders or status.
import { cleanUrl } from "../../shared/text.mjs";
import { appOrigin } from "../config.mjs";
import { fail, respond } from "../http.mjs";
import { detailJson, ownCapture, saveRaw } from "./captures.mjs";
import { pgArray } from "../db/index.mjs";

const TOKEN = /^[A-Za-z0-9_-]{16}$/;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function sharedRow(ctx) {
  const token = String(ctx.params.token || "");
  if (!TOKEN.test(token) || !ctx.db) return null;
  const rows = await ctx.db.query(
    `select s.token, c.id, c.url, c.site, c.title, c.organization, c.kind, c.summary, c.eligibility, c.cost, c.location,
            c.deadline::text as deadline, c.deadline_quote, c.requirements, c.catalog_id
       from share_links s join captures c on c.id = s.capture_id where s.token = $1`,
    [token],
  );
  return rows[0] || null;
}

const facts = (row) => ({
  title: row.title,
  organization: row.organization ?? null,
  url: cleanUrl(row.url),
  site: row.site,
  kind: row.kind ?? null,
  summary: row.summary ?? null,
  eligibility: row.eligibility ?? null,
  cost: row.cost ?? null,
  location: row.location ?? null,
  deadline: row.deadline ?? null,
  deadlineQuote: row.deadline_quote ?? null,
  requirements: row.requirements || [],
});

async function sharedJson(ctx) {
  const row = await sharedRow(ctx);
  if (!row) fail(404, "This link isn't shared anymore.");
  return facts(row);
}

/** Saves the shared opportunity to the viewer's own list: the page's facts and its questions, nothing personal. */
async function saveShared(ctx) {
  const row = await sharedRow(ctx);
  if (!row) fail(404, "This link isn't shared anymore.");
  const questions = await ctx.db.query("select prompt, limit_text from capture_questions where capture_id = $1 order by position", [row.id]);
  const saved = await saveRaw(ctx, { url: row.url, title: row.title, questions: questions.map((q) => ({ prompt: q.prompt, limit: q.limit_text })), source: "shared" });
  if (saved.created) {
    await ctx.db.query(
      `update captures set organization = $3, kind = $4, summary = $5, eligibility = $6, cost = $7, location = $8, deadline = $9::date,
              deadline_quote = $10, requirements = $11::text[], catalog_id = $12, ai_status = case when $5::text is null then ai_status else 'done' end
        where id = $1 and user_id = $2`,
      [saved.id, ctx.user.id, row.organization, row.kind, row.summary, row.eligibility, row.cost, row.location, row.deadline, row.deadline_quote, pgArray(row.requirements || []), row.catalog_id],
    );
    await ctx.db.query("update share_links set saves = saves + 1 where token = $1", [row.token]);
  }
  return { created: saved.created, capture: await detailJson(ctx, await ownCapture(ctx, saved.id)) };
}

const dateText = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The page a friend opens (/s/<token>), with link-preview tags. */
async function sharedPage(ctx) {
  const row = await sharedRow(ctx);
  const origin = appOrigin(ctx.req);
  if (!row) {
    return respond(404, page({ origin, title: "Link not available", description: "This opportunity isn't shared anymore.", body: `<h1 class="display">Not shared anymore</h1><p>The person who sent this stopped sharing it. You can still find opportunities in Sparrow.</p><p><a class="btn btn--primary" href="/app/find">Find opportunities</a></p>` }), {
      raw: true,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  await ctx.db.query("update share_links set opens = opens + 1 where token = $1", [row.token]);
  const f = facts(row);
  const items = [
    f.deadline && `<li><strong>Deadline:</strong> ${esc(dateText(f.deadline))}${f.deadlineQuote ? `<br><span class="muted">From the page: &ldquo;${esc(f.deadlineQuote)}&rdquo;</span>` : ""}</li>`,
    f.eligibility && `<li><strong>Who can apply:</strong> ${esc(f.eligibility)}</li>`,
    f.cost && `<li><strong>Cost:</strong> ${esc(f.cost)}</li>`,
    f.location && `<li><strong>Where:</strong> ${esc(f.location)}</li>`,
  ].filter(Boolean);
  const body = `
<p class="kicker">Shared with you on Sparrow</p>
<h1 class="display">${esc(f.title)}</h1>
<p class="muted">${esc([f.organization, f.site].filter(Boolean).join(" · "))}</p>
${f.summary ? `<p>${esc(f.summary)}</p>` : ""}
${items.length ? `<ul>${items.join("")}</ul>` : ""}
${f.requirements.length ? `<h2>What you'll need</h2><ul>${f.requirements.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
<p class="share-actions"><a class="btn btn--primary" href="/app/s/${esc(row.token)}">Save to my Sparrow</a> <a class="btn" href="${esc(f.url)}" rel="noopener noreferrer" target="_blank">Open the official page &#8599;</a></p>
<p class="muted small">Details were read from the official page and can change. Check there before you apply. Sparrow is a free planner for high school students' applications.</p>`;
  return respond(200, page({ origin, title: f.title, description: f.summary || `${f.title}${f.organization ? ` from ${f.organization}` : ""}, shared on Sparrow.`, url: `${origin}/s/${row.token}`, body }), {
    raw: true,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}

function page({ origin, title, description, url, body }) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} · Sparrow</title>
<meta name="description" content="${esc(description).slice(0, 300)}">
<meta name="robots" content="noindex">
<meta property="og:type" content="website"><meta property="og:site_name" content="Sparrow">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description).slice(0, 300)}">
${url ? `<meta property="og:url" content="${esc(url)}">` : ""}<meta property="og:image" content="${esc(origin)}/images/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#08205f">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script src="/theme.js"></script>
<link rel="stylesheet" href="/site.css">
</head><body class="site">
<header class="site-nav"><a class="brand" href="/" aria-label="Sparrow home"><svg class="brand__mark" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="#2b7fff" /><path d="M10 22 31 31 52 13 41 37 24 48 28 35Z" fill="#fff" /></svg><span>Sparrow</span></a>
<div class="site-nav__actions"><a class="btn btn--primary btn--sm" href="/app">Open Sparrow</a></div></header>
<main id="content" class="doc-page"><article class="glass prose">${body}</article></main>
</body></html>`;
}

export default [
  { method: "GET", path: "/api/share/:token", access: "public", handler: sharedJson },
  { method: "POST", path: "/api/share/:token/save", access: "app", handler: saveShared },
  { method: "GET", path: "/api/share-page/:token", access: "public", handler: sharedPage },
];
