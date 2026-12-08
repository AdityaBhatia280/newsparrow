// The launch dashboard for Sparrow's admins (SPARROW_ADMIN_EMAILS): counts and trends only. No student's content,
// email address or answers appear here; programs are listed only when at least three students share them.
import { z } from "zod";
import { emailConfigured } from "../email/send.mjs";
import { fail, parseWith } from "../http.mjs";
import { loadCatalog } from "../catalog/index.mjs";

const MIN_GROUP = 3;

async function stats(ctx) {
  const q = (sql, params = []) => ctx.db.query(sql, params);
  const daily = (table, column = "created_at", where = "true") =>
    q(
      `select to_char(d, 'YYYY-MM-DD') as day, coalesce(x.n, 0)::int as n
         from generate_series(current_date - 29, current_date, interval '1 day') d
         left join (select ${column}::date as day, count(*) as n from ${table} where ${column} >= current_date - 29 and ${where} group by 1) x on x.day = d::date
        order by d`,
    );
  const [
    [users], [funnel], signups, captures, active, sources, statuses, results, accepted, saved, ai, aiDaily, emails, [reach], [shares],
    grades, states, interests, [suggestions], [pages], [counts],
  ] = await Promise.all([
    q(`select count(*)::int as total,
              count(*) filter (where created_at > now() - interval '1 day')::int as new_1d,
              count(*) filter (where created_at > now() - interval '7 days')::int as new_7d,
              count(*) filter (where created_at > now() - interval '30 days')::int as new_30d,
              count(*) filter (where last_seen_at > now() - interval '1 day')::int as active_1d,
              count(*) filter (where last_seen_at > now() - interval '7 days')::int as active_7d,
              count(*) filter (where last_seen_at > now() - interval '30 days')::int as active_30d
         from app_users`),
    q(`select (select count(*) from app_users)::int as signed_up,
              (select count(*) from publik_users where coalesce((record->>'claimed')::boolean, false))::int as publik,
              (select count(*) from profiles where onboarded_at is not null)::int as onboarded,
              (select count(distinct user_id) from captures)::int as saved_one,
              (select count(*) from (select user_id from captures group by user_id having count(*) >= 3) x)::int as saved_three,
              (select count(distinct user_id) from capture_questions where draft <> '')::int as drafted,
              (select count(distinct user_id) from extension_tokens)::int as extension,
              (select count(distinct user_id) from captures where result is not null)::int as reported`),
    daily("app_users"),
    daily("captures"),
    daily("app_users", "last_seen_at"),
    q("select source, count(*)::int as n from captures group by source order by n desc"),
    q("select status, count(*)::int as n from captures group by status"),
    q("select result, count(*)::int as n from captures where result is not null group by result"),
    q(
      `select min(title) as title, count(distinct user_id)::int as n from captures where result = 'accepted'
        group by coalesce(catalog_id, lower(title)) having count(distinct user_id) >= $1 order by n desc limit 12`,
      [MIN_GROUP],
    ),
    q(
      `select catalog_id, count(*)::int as n from captures where catalog_id is not null
        group by catalog_id having count(*) >= $1 order by n desc limit 12`,
      [MIN_GROUP],
    ),
    q("select kind, status, count(*)::int as n from provider_requests where created_at > now() - interval '7 days' group by kind, status"),
    daily("provider_requests"),
    q("select kind, status, count(*)::int as n from email_log where created_at > now() - interval '7 days' group by kind, status"),
    q(`select count(*) filter (where coalesce(settings->>'emailReminders', 'true') <> 'false')::int as reminders_on,
              count(*) filter (where coalesce(settings->>'weeklyDigest', 'true') <> 'false')::int as weekly_on,
              count(*) filter (where calendar_feed_id is not null)::int as calendar_links,
              count(*) filter (where coalesce(settings->>'aiCapture', 'false') = 'true')::int as ai_reading
         from profiles where onboarded_at is not null`),
    q("select count(*)::int as links, coalesce(sum(opens), 0)::int as opens, coalesce(sum(saves), 0)::int as saves from share_links"),
    q("select grade, count(*)::int as n from profiles where onboarded_at is not null group by grade order by grade nulls last"),
    q("select region, count(*)::int as n from profiles where region is not null group by region order by n desc limit 10"),
    q("select i as interest, count(*)::int as n from profiles, unnest(interests) i group by i order by n desc"),
    q("select count(*) filter (where status = 'new')::int as new, count(*)::int as total from catalog_suggestions"),
    q(`select count(*) filter (where checked_at > now() - interval '7 days')::int as checked,
              count(*) filter (where changed_at > now() - interval '7 days')::int as changed, count(*)::int as tracked from page_checks`),
    q(`select (select count(*) from captures)::int as captures, (select count(*) from answers)::int as answers,
              (select count(*) from capture_questions)::int as questions, (select count(*) from capture_questions where status = 'ready')::int as ready,
              (select count(*) from activities)::int as activities, (select count(*) from recommenders)::int as recommenders`),
  ]);
  const catalog = loadCatalog();
  const nameOf = (id) => catalog.byId.get(id)?.name ?? id;
  return {
    generatedAt: ctx.services.now().toISOString(),
    users,
    funnel,
    daily: { signups, captures, active, ai: aiDaily },
    captures: { sources, statuses, results, ...counts },
    accepted,
    findMore: { size: catalog.items.length, builtAt: catalog.builtAt, topSaved: saved.map((r) => ({ id: r.catalog_id, name: nameOf(r.catalog_id), n: r.n })), suggestions },
    ai,
    email: { configured: !!ctx.deps.sendEmails || emailConfigured(), last7: emails, ...reach },
    shares,
    pages,
    profiles: { grades, states, interests },
  };
}

async function listSuggestions(ctx) {
  const rows = await ctx.db.query(
    `select id, url, name, note, status, created_at from catalog_suggestions
      order by (status = 'new') desc, created_at desc limit 200`,
  );
  // Who suggested it stays private: reviewers see the program, not the student.
  return { items: rows.map((r) => ({ id: r.id, url: r.url, name: r.name, note: r.note, status: r.status, createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at })) };
}

async function reviewSuggestion(ctx) {
  const { status } = parseWith(z.object({ status: z.enum(["new", "added", "declined"]) }), await ctx.body(200));
  const rows = await ctx.db.query("update catalog_suggestions set status = $2 where id = $1 returning id", [ctx.params.id, status]);
  if (!rows.length) fail(404, "That suggestion is gone.");
  return { id: ctx.params.id, status };
}

export default [
  { method: "GET", path: "/api/admin/stats", access: "admin", handler: stats },
  { method: "GET", path: "/api/admin/suggestions", access: "admin", handler: listSuggestions },
  { method: "PATCH", path: "/api/admin/suggestions/:id", access: "admin", handler: reviewSuggestion },
];
