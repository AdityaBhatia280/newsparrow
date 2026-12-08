import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startHarness, uuidFor } from "../support/harness.mjs";
import { localDay, remindersFor } from "../../server/reminders.mjs";
import { dateChanges, pageDates } from "../../server/page-checks.mjs";
import { setCatalog } from "../../server/catalog/index.mjs";

let h, a, b;
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

before(async () => {
  h = await startHarness();
  setCatalog({ items: [] });
  a = await h.client("remind-a@example.test").ready(h.provider);
  b = await h.client("remind-b@example.test").ready(h.provider);
  for (const c of [a, b]) await c.patch("/api/profile", { firstName: "Sam", grade: 11, onboarded: true, settings: { timezone: "UTC" } });
});
after(() => {
  setCatalog(null);
  return h.close();
});

async function save(c, url, title, deadline) {
  const r = await c.post("/api/captures", { url, title, text: "", questions: [] });
  assert.equal(r.status, 200, r.text);
  if (deadline) await c.patch(`/api/captures/${r.body.capture.id}`, { deadline });
  return r.body.capture.id;
}

test("scheduled jobs need the cron secret", async () => {
  for (const path of ["/api/cron/reminders", "/api/cron/page-checks"]) {
    assert.equal((await fetch(h.origin + path)).status, 401, path);
    assert.equal((await fetch(h.origin + path, { headers: { authorization: "Bearer wrong-secret-wrong-secret-xx" } })).status, 401, path);
  }
});

test("reminder buckets: 14, 7, 3, 1 and 0 days out, each sent once; steps and letters too", () => {
  const origin = "https://sparrow.test";
  const today = "2027-01-10";
  const deadlines = [
    { id: "a", title: "Far", deadline: "2027-02-20" },
    { id: "b", title: "Two weeks", deadline: "2027-01-24" },
    { id: "c", title: "Tomorrow", deadline: "2027-01-11" },
    { id: "d", title: "Passed", deadline: "2027-01-09" },
  ];
  const first = remindersFor({ today, origin, deadlines });
  assert.deepEqual(first.map((r) => r.title), ["Tomorrow", "Two weeks"]);
  assert.equal(first[0].subjectLine, "Due tomorrow: Tomorrow");
  const marks = new Set(first.map((r) => r.ref));
  assert.equal(remindersFor({ today, origin, deadlines, marks }).length, 0, "nothing repeats");
  // Four days later the two-week deadline is 10 days out: still the 14-day bucket, already sent.
  assert.equal(remindersFor({ today: "2027-01-14", origin, deadlines, marks }).filter((r) => r.title === "Two weeks").length, 0);
  // Three days later it's 7 days out: a new reminder.
  assert.equal(remindersFor({ today: "2027-01-17", origin, deadlines, marks }).filter((r) => r.title === "Two weeks").length, 1);
  const steps = [{ id: "s", title: "Ask for transcript", due: "2027-01-11", capture_id: "c2", capture_title: "Program", capture_deadline: "2027-03-01" }];
  assert.equal(remindersFor({ today, origin, steps })[0].when, "Step due tomorrow");
  const letters = [{ id: "r", name: "Ms. Lee", status: "to_ask", due: "2027-01-15", capture_id: "c3", capture_title: "Scholarship" }];
  assert.equal(remindersFor({ today, origin, letters })[0].title, "Ask Ms. Lee for a letter");
  assert.equal(localDay(new Date("2027-01-10T03:00:00Z"), "America/Los_Angeles").date, "2027-01-09", "dates follow the person's time zone");
  assert.equal(localDay(new Date("2027-01-10T15:00:00Z"), "Not/AZone").weekday, 0, "a bad time zone falls back");
});

test("the daily job emails due-soon deadlines once, respects the switch, and never mixes people", async () => {
  h.outbox.length = 0;
  const soon = await save(a, "https://example.org/remind-soon", "Robotics Summer Lab", day(1));
  await save(a, "https://example.org/remind-later", "Far Away Program", day(40));
  await save(b, "https://example.org/remind-b", "B's Scholarship", day(3));
  // Not a Sunday, so no weekly summary in this run.
  const notSunday = new Date();
  while (localDay(notSunday, "UTC").weekday === 0) notSunday.setUTCDate(notSunday.getUTCDate() + 1);
  h.clock.now = notSunday.toISOString();
  const run = await h.cron("/api/cron/reminders");
  assert.equal(run.status, 200, JSON.stringify(run.body));
  const toA = h.outbox.filter((e) => e.to === "remind-a@example.test");
  const toB = h.outbox.filter((e) => e.to === "remind-b@example.test");
  assert.equal(toA.length, 1);
  assert.equal(toB.length, 1);
  assert.match(toA[0].subject, /Robotics Summer Lab/);
  assert.ok(toA[0].html.includes(`/app/o/${soon}`));
  assert.ok(!toA[0].html.includes("Far Away Program"), "40 days out is too early");
  assert.ok(!toA[0].html.includes("B's Scholarship") && !toA[0].html.includes("B&#39;s Scholarship"), "never another person's list");
  assert.match(toA[0].headers["List-Unsubscribe"], /^<http:\/\/127\.0\.0\.1:\d+\/api\/email\/unsubscribe\?u=[0-9a-f-]{36}&s=[A-Za-z0-9_-]{24}>$/);
  assert.equal(toA[0].headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  assert.ok(toA[0].text.includes("Robotics Summer Lab"));

  const again = await h.cron("/api/cron/reminders");
  assert.equal(again.body.sent, 0, "one email a day");
  assert.equal(h.outbox.length, 2);
  const [log] = await h.db.query("select count(*)::int as n from email_log where user_id = $1 and status = 'sent'", [uuidFor(a.email)]);
  assert.equal(log.n, 1);

  // Turned off: nothing, even with something due.
  await b.patch("/api/profile", { settings: { emailReminders: false, weeklyDigest: false } });
  await h.db.query("delete from email_log");
  await h.db.query("delete from reminder_marks");
  h.outbox.length = 0;
  await h.cron("/api/cron/reminders");
  assert.equal(h.outbox.filter((e) => e.to === "remind-b@example.test").length, 0);
  assert.equal(h.outbox.filter((e) => e.to === "remind-a@example.test").length, 1);
  await b.patch("/api/profile", { settings: { emailReminders: true, weeklyDigest: true } });
  h.clock.now = null;
});

test("Sunday brings the weekly summary: next two weeks, results to report, and what's left", async () => {
  const c = await h.client("remind-weekly@example.test").ready(h.provider);
  await c.patch("/api/profile", { firstName: "Ana", grade: 10, onboarded: true, settings: { timezone: "UTC" } });
  await save(c, "https://example.org/weekly-1", "Ten Days Out", day(10));
  const applied = await save(c, "https://example.org/weekly-2", "Applied Long Ago", day(-40));
  await c.patch(`/api/captures/${applied}`, { status: "submitted" });
  // The nearest Sunday (at most three days away), so deadlines stay inside the database's window around today.
  const sunday = new Date();
  const weekday = localDay(sunday, "UTC").weekday;
  sunday.setUTCDate(sunday.getUTCDate() + (weekday <= 3 ? -weekday : 7 - weekday));
  assert.equal(localDay(sunday, "UTC").weekday, 0);
  h.clock.now = sunday.toISOString();
  h.outbox.length = 0;
  await h.cron("/api/cron/reminders");
  h.clock.now = null;
  const mail = h.outbox.find((e) => e.to === "remind-weekly@example.test");
  assert.ok(mail, "weekly email sent");
  assert.match(mail.subject, /Your week in Sparrow/);
  assert.ok(mail.html.includes("Ten Days Out"));
  assert.ok(mail.html.includes("Did you hear back?") && mail.html.includes("Applied Long Ago"));
});

test("unsubscribe: the link shows a confirmation, one click turns emails off, a forged link does nothing", async () => {
  const run = await h.client("remind-unsub@example.test").ready(h.provider);
  await run.patch("/api/profile", { onboarded: true });
  const { unsubscribeQuery } = await import("../../server/links.mjs");
  const query = unsubscribeQuery(uuidFor(run.email));
  const page = await fetch(`${h.origin}/api/email/unsubscribe?${query}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Turn off Sparrow emails\?/);
  assert.equal((await run.get("/api/profile")).body.settings.emailReminders, undefined, "looking doesn't unsubscribe");
  const forged = await fetch(`${h.origin}/api/email/unsubscribe?u=${uuidFor(run.email)}&s=${"x".repeat(24)}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "List-Unsubscribe=One-Click",
  });
  assert.equal(forged.status, 400);
  // A mail app posts the one-click form from anywhere, without an Origin.
  const click = await fetch(`${h.origin}/api/email/unsubscribe?${query}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "List-Unsubscribe=One-Click",
  });
  assert.equal(click.status, 200);
  const settings = (await run.get("/api/profile")).body.settings;
  assert.equal(settings.emailReminders, false);
  assert.equal(settings.weeklyDigest, false);
});

test("calendar link: one private URL, kept up to date, rotated or turned off", async () => {
  const id = await save(a, "https://example.org/cal-program", "Calendar Program", day(20));
  const step = await a.post(`/api/captures/${id}/steps`, { title: "Request transcript", due: day(12) });
  assert.equal(step.status, 200);
  await a.post(`/api/captures/${id}/recommenders`, { name: "Mr. Okafor", due: day(15) });
  assert.equal((await a.get("/api/calendar-link")).body.url, null);
  const made = await a.post("/api/calendar-link", {});
  assert.equal(made.status, 200);
  assert.match(made.body.url, /^http:\/\/127\.0\.0\.1:\d+\/api\/cal\/[0-9a-f]{32}\.[A-Za-z0-9_-]{24}\.ics$/);
  assert.equal(made.body.webcal, made.body.url.replace("http://", "webcal://"));
  assert.ok(made.body.google.startsWith("https://calendar.google.com/calendar/render?cid=webcal://"));
  const feed = await fetch(made.body.url);
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get("content-type"), /text\/calendar/);
  const ics = await feed.text();
  assert.ok(ics.includes("SUMMARY:Deadline: Calendar Program"));
  assert.ok(ics.includes("Request transcript (Calendar Program)"));
  assert.ok(ics.includes("Letter due from Mr. Okafor (Calendar Program)"));
  assert.ok(ics.includes("BEGIN:VALARM") && ics.includes("REFRESH-INTERVAL;VALUE=DURATION:PT6H"));
  assert.ok(!ics.includes("Robotics") || ics.includes("Robotics Summer Lab"), "only this person's list");
  assert.ok(!ics.includes("B's Scholarship"));
  // A tampered signature or someone else's id doesn't open it.
  const bad = made.body.url.replace(/\.([A-Za-z0-9_-]{24})\.ics$/, ".AAAAAAAAAAAAAAAAAAAAAAAA.ics");
  assert.equal((await fetch(bad)).status, 404);
  // A new link ends the old one.
  const rotated = await a.post("/api/calendar-link", {});
  assert.notEqual(rotated.body.url, made.body.url);
  assert.equal((await fetch(made.body.url)).status, 404);
  assert.equal((await fetch(rotated.body.url)).status, 200);
  assert.equal((await a.del("/api/calendar-link")).body.url, null);
  assert.equal((await fetch(rotated.body.url)).status, 404);
});

test("page checks: future dates that appear or disappear are flagged on the opportunity and in the next email", async () => {
  assert.deepEqual(pageDates("Apply by March 1, 2027. Program runs June 20-28, 2027, then July 5-Aug 1, 2027 and 7/15/2027. Posted 3 Feb 2026."), [
    "2026-02-03", "2027-03-01", "2027-06-20", "2027-07-15", "2027-08-01",
  ]);
  assert.deepEqual(dateChanges(["2026-01-01", "2027-03-01"], ["2027-03-15"], "2026-12-01"), { added: ["2027-03-15"], removed: ["2027-03-01"] });
  assert.deepEqual(dateChanges(["2026-01-01"], [], "2026-12-01"), { added: [], removed: [] }, "past dates don't count");

  const url = "https://www.example.org/changing-program";
  const later = new Date(Date.now() + 200 * 86_400_000);
  const written = (d) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  h.pages.set(url, { ok: true, title: "Changing Program", text: `Applications are due ${written(later)}.` });
  const id = await save(a, url, "Changing Program");
  const first = await h.cron("/api/cron/page-checks");
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.ok(first.body.checked >= 1);
  assert.equal((await a.get(`/api/captures/${id}`)).body.pageChange, null, "the first reading is the baseline");

  const moved = new Date(later.getTime() + 14 * 86_400_000);
  h.pages.set(url, { ok: true, title: "Changing Program", text: `Applications are due ${written(moved)}.` });
  await h.db.query("update page_checks set checked_at = now() - interval '7 days' where url = $1", [url]);
  const second = await h.cron("/api/cron/page-checks");
  assert.equal(second.body.changed, 1);
  const detail = (await a.get(`/api/captures/${id}`)).body;
  assert.deepEqual(detail.pageChange.added, [moved.toISOString().slice(0, 10)]);
  assert.deepEqual(detail.pageChange.removed, [later.toISOString().slice(0, 10)]);
  assert.ok((await a.get("/api/captures")).body.items.find((c) => c.id === id).pageChangedAt);
  // The next reminder email mentions it once.
  await h.db.query("delete from email_log");
  h.outbox.length = 0;
  await h.cron("/api/cron/reminders");
  const mail = h.outbox.find((e) => e.to === a.email);
  assert.ok(mail && mail.html.includes("The official page changed"));
  const seen = await a.post(`/api/captures/${id}/seen-change`, {});
  assert.equal(seen.body.pageChange, null);
  assert.equal(seen.body.pageChangedAt, null);
  // Not checked again until next week.
  const third = await h.cron("/api/cron/page-checks");
  assert.equal(third.body.due, 0);
});

test("settings: reminder switches and the time zone are validated", async () => {
  assert.equal((await a.patch("/api/profile", { settings: { timezone: "Mars/Olympus" } })).status, 400);
  assert.equal((await a.patch("/api/profile", { settings: { emailReminders: "yes" } })).status, 400);
  const ok = await a.patch("/api/profile", { settings: { timezone: "America/Chicago", weeklyDigest: false, remindersIntro: true } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.settings.timezone, "America/Chicago");
  assert.equal(ok.body.settings.weeklyDigest, false);
});

test("admins can send themselves a test email; students can't", async () => {
  const admin = await h.client("admin@example.test").ready(h.provider);
  h.outbox.length = 0;
  const r = await admin.post("/api/admin/test-email", {});
  assert.equal(r.status, 200, r.text);
  assert.equal(h.outbox[0].to, "admin@example.test");
  assert.equal((await a.post("/api/admin/test-email", {})).status, 403);
});
