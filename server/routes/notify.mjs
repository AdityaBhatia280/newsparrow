// Reminders and the calendar: the daily jobs Vercel Cron calls, the unsubscribe link, and the private calendar link
// (one URL that Google Calendar, Apple Calendar or Outlook subscribe to and keep up to date).
import { timingSafeEqual } from "node:crypto";
import { appOrigin } from "../config.mjs";
import { emailConfigured } from "../email/send.mjs";
import { buildEmail, unsubscribePage } from "../email/templates.mjs";
import { fail, respond } from "../http.mjs";
import { buildCalendar } from "../ics.mjs";
import { calendarToken, readCalendarToken, readUnsubscribe, unsubscribeQuery } from "../links.mjs";
import { runPageChecks } from "../page-checks.mjs";
import { runReminders } from "../reminders.mjs";
import { calendarEvents } from "./captures.mjs";

const html = (body, status = 200) => respond(status, body, { raw: true, headers: { "Content-Type": "text/html; charset=utf-8" } });

/** Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Nothing else can start a job. */
function requireCron(ctx) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 16) fail(503, "Scheduled jobs aren't set up on this server.");
  const given = Buffer.from(String(ctx.req.headers.authorization || ""));
  const want = Buffer.from(`Bearer ${secret}`);
  if (given.length !== want.length || !timingSafeEqual(given, want)) fail(401, "Not allowed.");
  if (!ctx.db) fail(503, "Sparrow's database is not configured yet.");
}

async function reminderJob(ctx) {
  requireCron(ctx);
  if (!ctx.deps.sendEmails && !emailConfigured()) return { skipped: "Email isn't set up (RESEND_API_KEY)." };
  return runReminders({ db: ctx.db, send: ctx.services.sendEmails, now: ctx.services.now(), origin: appOrigin(ctx.req) });
}

async function pageCheckJob(ctx) {
  requireCron(ctx);
  return runPageChecks({ db: ctx.db, fetchPage: ctx.services.fetchPage, now: ctx.services.now });
}

// ---------- unsubscribe ----------

async function unsubscribeForm(ctx) {
  const uid = readUnsubscribe(ctx.query);
  if (!uid) return html(unsubscribePage({ done: false, action: "#", appUrl: appOrigin(ctx.req) }).replace(/<form[\s\S]*<\/form>/, "<p>This link isn't valid. Turn emails off in Sparrow's Settings instead.</p>"), 400);
  return html(unsubscribePage({ done: false, action: `/api/email/unsubscribe?${unsubscribeQuery(uid)}`, appUrl: appOrigin(ctx.req) }));
}

/** One click from the email app (RFC 8058) or the button on the page above. The signature in the link is the proof. */
async function unsubscribe(ctx) {
  const uid = readUnsubscribe(ctx.query);
  if (!uid || !ctx.db) fail(400, "This link isn't valid. Turn emails off in Sparrow's Settings instead.");
  await ctx.db.query(
    `update profiles set settings = settings || '{"emailReminders": false, "weeklyDigest": false}'::jsonb, updated_at = now() where user_id = $1`,
    [uid],
  );
  return html(unsubscribePage({ done: true, appUrl: appOrigin(ctx.req) }));
}

// ---------- the calendar link ----------

function linkJson(ctx, feedId) {
  if (!feedId) return { url: null };
  const url = `${appOrigin(ctx.req)}/api/cal/${calendarToken(feedId)}.ics`;
  const webcal = url.replace(/^https?:\/\//, "webcal://");
  return { url, webcal, google: `https://calendar.google.com/calendar/render?cid=${webcal}` };
}

async function getLink(ctx) {
  const [row] = await ctx.db.query("select calendar_feed_id from profiles where user_id = $1", [ctx.user.id]);
  return linkJson(ctx, row?.calendar_feed_id);
}

/** Makes the link, or a new one: the old link stops working at once. */
async function newLink(ctx) {
  const [row] = await ctx.db.query("update profiles set calendar_feed_id = gen_random_uuid() where user_id = $1 returning calendar_feed_id", [ctx.user.id]);
  if (!row) fail(409, "Finish setting up Sparrow first.");
  return linkJson(ctx, row.calendar_feed_id);
}

async function removeLink(ctx) {
  await ctx.db.query("update profiles set calendar_feed_id = null where user_id = $1", [ctx.user.id]);
  return { url: null };
}

/** The calendar itself, fetched by calendar apps. The signed token is the only key, so it never needs a cookie. */
async function feed(ctx) {
  const feedId = readCalendarToken(String(ctx.params.feed).replace(/\.ics$/i, ""));
  if (!feedId || !ctx.db) fail(404, "This calendar link isn't valid anymore. Make a new one in Sparrow's Settings.");
  const [row] = await ctx.db.query("select user_id from profiles where calendar_feed_id = $1", [feedId]);
  if (!row) fail(404, "This calendar link isn't valid anymore. Make a new one in Sparrow's Settings.");
  const events = await calendarEvents(ctx.db, row.user_id, appOrigin(ctx.req));
  return respond(200, buildCalendar(events, ctx.services.now(), { name: "Sparrow", refresh: true }), {
    raw: true,
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="sparrow.ics"', "Cache-Control": "private, max-age=900" },
  });
}

// ---------- a test email, for admins setting up email ----------

async function testEmail(ctx) {
  if (!ctx.deps.sendEmails && !emailConfigured()) fail(503, "Add RESEND_API_KEY (and SPARROW_EMAIL_FROM) on the server first.");
  const origin = appOrigin(ctx.req);
  const links = { app: `${origin}/app`, settings: `${origin}/app/settings#reminders`, unsubscribe: `${origin}/api/email/unsubscribe?${unsubscribeQuery(ctx.user.id)}` };
  const sample = buildEmail({
    firstName: ctx.user.name?.split(" ")[0] || null,
    reminders: [{ title: "This is a test from Sparrow", url: links.app, when: "Test", detail: "Email is working", subjectLine: "Test email from Sparrow" }],
    links,
  });
  const ref = `test:${Date.now()}`;
  const [log] = await ctx.db.query("insert into email_log (user_id, kind, ref, subject) values ($1, 'test', $2, $3) returning id", [ctx.user.id, ref, sample.subject]);
  const [result] = await ctx.services.sendEmails([{ to: ctx.user.email, subject: sample.subject, html: sample.html, text: sample.text }]);
  await ctx.db.query("update email_log set status = $2, provider_id = $3, error = $4 where id = $1", [log.id, result?.id ? "sent" : "failed", result?.id ?? null, result?.error ?? null]);
  if (!result?.id) fail(502, `The email didn't send: ${result?.error || "no answer from the email service."}`);
  return { sent: true, to: ctx.user.email };
}

export default [
  { method: "GET", path: "/api/cron/reminders", access: "public", handler: reminderJob },
  { method: "GET", path: "/api/cron/page-checks", access: "public", handler: pageCheckJob },
  { method: "GET", path: "/api/email/unsubscribe", access: "public", handler: unsubscribeForm },
  { method: "POST", path: "/api/email/unsubscribe", access: "public", form: true, handler: unsubscribe },
  { method: "GET", path: "/api/calendar-link", access: "app", handler: getLink },
  { method: "POST", path: "/api/calendar-link", access: "app", handler: newLink },
  { method: "DELETE", path: "/api/calendar-link", access: "app", handler: removeLink },
  { method: "GET", path: "/api/cal/:feed", access: "public", handler: feed },
  { method: "POST", path: "/api/admin/test-email", access: "admin", handler: testEmail },
];
