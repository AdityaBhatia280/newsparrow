// Account: export everything, sign out everywhere, and delete the account with all of its data.
import { z } from "zod";
import { clearCookies } from "../auth/session.mjs";
import { parseWith, respond } from "../http.mjs";

async function exportData(ctx) {
  const uid = ctx.user.id;
  const q = (sql) => ctx.db.query(sql, [uid]);
  const [user] = await ctx.db.query("select email, display_name, created_at, terms_accepted_at from app_users where id = $1", [uid]);
  const [profile, captures, steps, questions, answers, activities, recommenders, shares, emails, suggestions, extensions] = await Promise.all([
    q("select * from profiles where user_id = $1"),
    q("select *, deadline::text as deadline from captures where user_id = $1 order by created_at"),
    q("select *, due::text as due from capture_steps where user_id = $1 order by capture_id, position"),
    q("select * from capture_questions where user_id = $1 order by capture_id, position"),
    q("select * from answers where user_id = $1 order by created_at"),
    q("select * from activities where user_id = $1 order by kind, sort"),
    q("select *, asked_on::text as asked_on, due::text as due from recommenders where user_id = $1 order by capture_id, created_at"),
    q("select capture_id, opens, saves, created_at from share_links where user_id = $1"),
    q("select kind, status, subject, created_at from email_log where user_id = $1 order by created_at desc limit 500"),
    q("select url, name, note, status, created_at from catalog_suggestions where user_id = $1 order by created_at"),
    q("select label, created_at, last_used_at from extension_tokens where user_id = $1"),
  ]);
  const strip = (rows) => rows.map(({ user_id, ...rest }) => rest);
  const body = JSON.stringify(
    {
      exportedAt: ctx.services.now().toISOString(),
      account: user,
      profile: strip(profile)[0] ?? null,
      opportunities: strip(captures),
      checklist: strip(steps),
      questions: strip(questions),
      answerBank: strip(answers),
      activitiesList: strip(activities),
      recommenders: strip(recommenders),
      sharedLinks: strip(shares),
      emailsSent: emails,
      findMoreSuggestions: suggestions,
      connectedBrowsers: extensions,
    },
    null,
    2,
  );
  return respond(200, body, {
    raw: true,
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="sparrow-data.json"' },
  });
}

async function signOutEverywhere(ctx) {
  await ctx.db.query("update app_users set session_version = session_version + 1 where id = $1", [ctx.user.id]);
  ctx.cookies.push(...clearCookies(ctx.secure));
  return { signedOut: true };
}

async function deleteAccount(ctx) {
  parseWith(z.object({ confirm: z.literal("DELETE") }), await ctx.body(256), 'Type DELETE to confirm.');
  const uid = ctx.user.id;
  await ctx.db.query("delete from app_users where id = $1", [uid]);
  ctx.cookies.push(...clearCookies(ctx.secure));
  return { deleted: true };
}

export default [
  { method: "GET", path: "/api/export", access: "user", handler: exportData },
  { method: "POST", path: "/api/account/sign-out-everywhere", access: "user", handler: signOutEverywhere },
  { method: "DELETE", path: "/api/account", access: "user", handler: deleteAccount },
];
