// Reminder emails, run once a day (Vercel Cron → GET /api/cron/reminders). Each person gets at most one email a day,
// in their own time zone's dates: deadlines 14, 7, 3 and 1 days out and on the day, checklist steps due today or
// tomorrow, letters due soon, and official pages that changed. On Sundays it's the weekly summary instead, with the
// same reminders on top. What an email covered is marked, so nothing repeats; a failed send is not retried that day.
import { createHash } from "node:crypto";
import { buildEmail } from "./email/templates.mjs";
import { unsubscribeQuery } from "./links.mjs";
import { suggestFor } from "./catalog/index.mjs";
import { matchProfile } from "./match.mjs";
import { pgArray } from "./db/index.mjs";

const DEADLINE_STEPS = [0, 1, 3, 7, 14];
const STEP_STEPS = [0, 1];
const LETTER_STEPS = [3, 7];
const DEFAULT_TZ = "America/New_York";
const DAY = 86_400_000;

export function validTimeZone(tz) {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The calendar date (YYYY-MM-DD) and weekday (0 = Sunday) right now in a time zone. */
export function localDay(now, tz) {
  const zone = validTimeZone(tz) ? tz : DEFAULT_TZ;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday) };
}

const daysFrom = (today, date) => Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / DAY);
const bucketFor = (days, steps) => steps.find((b) => days <= b);
const dateLabel = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const shortDate = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const dueLabel = (days) => (days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : `Due in ${days} days`);
const group = (rows) => {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.user_id)) map.set(r.user_id, []);
    map.get(r.user_id).push(r);
  }
  return map;
};

/** Today's reminders for one person (not yet covered by an earlier email). */
export function remindersFor({ today, deadlines = [], steps = [], letters = [], changes = [], marks = new Set(), origin }) {
  const page = (id) => `${origin}/app/o/${id}`;
  const out = [];
  for (const c of deadlines) {
    const days = daysFrom(today, c.deadline);
    const bucket = days >= 0 ? bucketFor(days, DEADLINE_STEPS) : undefined;
    if (bucket === undefined) continue;
    const ref = `due:${c.id}:${c.deadline}:${bucket}`;
    if (marks.has(ref)) continue;
    out.push({
      ref, days, title: c.title, url: page(c.id), when: dueLabel(days), detail: dateLabel(c.deadline), urgent: days <= 1,
      quote: c.deadline_quote ? String(c.deadline_quote).slice(0, 180) : null,
      subjectLine: days === 0 ? `Due today: ${c.title}` : days === 1 ? `Due tomorrow: ${c.title}` : `${c.title} is due in ${days} days`,
    });
  }
  for (const s of steps) {
    const days = daysFrom(today, s.due);
    const bucket = days >= 0 ? bucketFor(days, STEP_STEPS) : undefined;
    if (bucket === undefined || s.due === s.capture_deadline) continue;
    const ref = `step:${s.id}:${s.due}:${bucket}`;
    if (marks.has(ref)) continue;
    out.push({
      ref, days, title: s.title, url: page(s.capture_id), when: days === 0 ? "Step due today" : "Step due tomorrow", detail: s.capture_title,
      subjectLine: `${days === 0 ? "Today" : "Tomorrow"}: ${s.title}`,
    });
  }
  for (const r of letters) {
    const days = daysFrom(today, r.due);
    const bucket = days >= 0 ? bucketFor(days, LETTER_STEPS) : undefined;
    if (bucket === undefined) continue;
    const ref = `letter:${r.id}:${r.due}:${bucket}`;
    if (marks.has(ref)) continue;
    const title = r.status === "to_ask" ? `Ask ${r.name} for a letter` : `Check in with ${r.name} about your letter`;
    out.push({
      ref, days, title, url: page(r.capture_id), when: `Letter ${dueLabel(days).toLowerCase()}`, detail: r.capture_title,
      subjectLine: `${title} (${r.capture_title})`,
    });
  }
  for (const c of changes) {
    const ref = `changed:${c.id}:${new Date(c.changed_at).toISOString()}`;
    if (marks.has(ref)) continue;
    const added = (c.added || []).slice(0, 3).map(shortDate);
    const removed = (c.removed || []).slice(0, 3).map(shortDate);
    out.push({
      ref, days: 99, title: c.title, url: page(c.id), when: "The official page changed",
      detail: [added.length && `new date${added.length > 1 ? "s" : ""}: ${added.join(", ")}`, removed.length && `no longer shows ${removed.join(", ")}`].filter(Boolean).join("; "),
      subjectLine: `The page for ${c.title} changed`,
    });
  }
  return out.sort((a, b) => a.days - b.days);
}

/**
 * Sends today's emails. Returns counts. `send` is sendEmails from server/email/send.mjs (a fake in tests).
 */
export async function runReminders({ db, send, now = new Date(), origin, maxUsers = 3000 }) {
  const people = await db.query(
    `select u.id, u.email, p.first_name, p.settings, p.grade, p.interests, p.goals, p.region, p.format, p.budget, p.study_location
       from app_users u join profiles p on p.user_id = u.id
      where p.onboarded_at is not null and u.email like '%@%'
        and (coalesce(p.settings->>'emailReminders', 'true') <> 'false' or coalesce(p.settings->>'weeklyDigest', 'true') <> 'false')
      order by u.created_at
      limit $1`,
    [maxUsers],
  );
  const stats = { people: people.length, sent: 0, failed: 0, quiet: 0, already: 0 };
  if (!people.length) return stats;
  const ids = `{${people.map((p) => p.id).join(",")}}`;
  const [deadlines, steps, letters, changes, marks] = await Promise.all([
    db.query(
      `select id, user_id, title, deadline::text as deadline, deadline_quote from captures
        where user_id = any($1::uuid[]) and status in ('saved', 'working') and deadline between current_date - 2 and current_date + 16`,
      [ids],
    ),
    db.query(
      `select s.id, s.user_id, s.title, s.due::text as due, c.id as capture_id, c.title as capture_title, c.deadline::text as capture_deadline
         from capture_steps s join captures c on c.id = s.capture_id
        where s.user_id = any($1::uuid[]) and s.done_at is null and c.status in ('saved', 'working') and s.due between current_date - 2 and current_date + 3`,
      [ids],
    ),
    db.query(
      `select r.id, r.user_id, r.name, r.status, r.due::text as due, c.id as capture_id, c.title as capture_title
         from recommenders r join captures c on c.id = r.capture_id
        where r.user_id = any($1::uuid[]) and r.status <> 'submitted' and c.status in ('saved', 'working', 'submitted')
          and r.due between current_date - 2 and current_date + 9`,
      [ids],
    ),
    db.query(
      `select c.id, c.user_id, c.title, pc.changed_at, pc.added, pc.removed from captures c join page_checks pc on pc.url = c.url
        where c.user_id = any($1::uuid[]) and c.status in ('saved', 'working')
          and pc.changed_at > coalesce(c.page_seen_at, c.created_at) and pc.changed_at > now() - interval '8 days'`,
      [ids],
    ),
    db.query("select user_id, ref from reminder_marks where user_id = any($1::uuid[]) and created_at > now() - interval '120 days'", [ids]),
  ]);
  const byUser = { deadlines: group(deadlines), steps: group(steps), letters: group(letters), changes: group(changes), marks: group(marks) };

  // Sunday (in their time zone): the weekly summary for people who keep it on.
  const local = new Map(people.map((p) => [p.id, localDay(now, p.settings?.timezone)]));
  const weeklyIds = people.filter((p) => p.settings?.weeklyDigest !== false && local.get(p.id).weekday === 0).map((p) => p.id);
  let weekly = { upcoming: new Map(), results: new Map(), toFinish: new Map(), saved: new Map() };
  if (weeklyIds.length) {
    const wids = `{${weeklyIds.join(",")}}`;
    const [upcoming, results, toFinish, saved] = await Promise.all([
      db.query(
        `select id, user_id, title, deadline::text as deadline from captures
          where user_id = any($1::uuid[]) and status in ('saved', 'working') and deadline between current_date - 1 and current_date + 15 order by deadline`,
        [wids],
      ),
      db.query(
        `select id, user_id, title from captures
          where user_id = any($1::uuid[]) and status = 'submitted' and result is null
            and (deadline < current_date - 21 or (deadline is null and updated_at < now() - interval '30 days'))
          order by deadline nulls last limit 200`,
        [wids],
      ),
      db.query(
        `select c.user_id,
                count(*) filter (where q.id is not null and q.status <> 'ready')::int as questions,
                (select count(*)::int from capture_steps s join captures c2 on c2.id = s.capture_id
                  where s.user_id = c.user_id and s.done_at is null and c2.status in ('saved', 'working')) as steps
           from captures c left join capture_questions q on q.capture_id = c.id
          where c.user_id = any($1::uuid[]) and c.status in ('saved', 'working') group by c.user_id`,
        [wids],
      ),
      db.query("select user_id, catalog_id from captures where user_id = any($1::uuid[]) and catalog_id is not null", [wids]),
    ]);
    weekly = { upcoming: group(upcoming), results: group(results), toFinish: new Map(toFinish.map((r) => [r.user_id, r])), saved: group(saved) };
  }

  const outgoing = [];
  for (const p of people) {
    const { date: today, weekday } = local.get(p.id);
    const marks = new Set((byUser.marks.get(p.id) || []).map((m) => m.ref));
    const remindersOn = p.settings?.emailReminders !== false;
    const reminders = remindersOn
      ? remindersFor({
          today, origin, marks,
          deadlines: byUser.deadlines.get(p.id), steps: byUser.steps.get(p.id), letters: byUser.letters.get(p.id), changes: byUser.changes.get(p.id),
        })
      : [];
    let digest = null;
    if (p.settings?.weeklyDigest !== false && weekday === 0) {
      const covered = new Set(reminders.map((r) => r.url));
      const upcoming = (weekly.upcoming.get(p.id) || [])
        .map((c) => ({ c, days: daysFrom(today, c.deadline) }))
        .filter(({ c, days }) => days >= 0 && days <= 14 && !covered.has(`${origin}/app/o/${c.id}`))
        .map(({ c, days }) => ({ title: c.title, url: `${origin}/app/o/${c.id}`, when: dueLabel(days), detail: dateLabel(c.deadline), urgent: days <= 1 }));
      const results = (weekly.results.get(p.id) || []).slice(0, 5).map((c) => ({ title: c.title, url: `${origin}/app/o/${c.id}`, when: "Applied" }));
      const left = weekly.toFinish.get(p.id);
      const toFinish =
        left && (left.questions || left.steps)
          ? {
              title: [left.questions && `${left.questions} question${left.questions === 1 ? "" : "s"} to answer`, left.steps && `${left.steps} checklist step${left.steps === 1 ? "" : "s"}`].filter(Boolean).join(" and "),
              url: `${origin}/app`,
            }
          : null;
      const skip = new Set([...(weekly.saved.get(p.id) || []).map((r) => r.catalog_id), ...[...marks].filter((r) => r.startsWith("suggest:")).map((r) => r.slice(8))]);
      const suggestions = suggestFor(matchProfile(p), skip, now.getTime()).map(({ item, match }) => ({
        ref: `suggest:${item.id}`,
        title: item.name,
        url: `${origin}/app/find/${encodeURIComponent(item.id)}`,
        when: item.org || null,
        detail: match.reasons[0] || null,
      }));
      if (upcoming.length || results.length || toFinish || suggestions.length || reminders.length) digest = { upcoming, results, toFinish, suggestions };
    }
    if (!reminders.length && !digest) {
      stats.quiet++;
      continue;
    }
    const links = {
      app: `${origin}/app`,
      settings: `${origin}/app/settings#reminders`,
      unsubscribe: `${origin}/api/email/unsubscribe?${unsubscribeQuery(p.id)}`,
    };
    const email = buildEmail({ firstName: p.first_name, reminders, digest, links });
    outgoing.push({
      person: p,
      ref: `day:${today}`,
      kind: digest ? "weekly" : "daily",
      refs: [...reminders.map((r) => r.ref), ...(digest?.suggestions || []).map((s) => s.ref)],
      message: {
        to: p.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: { "List-Unsubscribe": `<${links.unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      },
    });
  }

  // Claim each person's email for today before sending, so a second run the same day sends nothing twice.
  const claimed = [];
  for (const o of outgoing) {
    const rows = await db.query(
      "insert into email_log (user_id, kind, ref, subject) values ($1, $2, $3, $4) on conflict (user_id, ref) do nothing returning id",
      [o.person.id, o.kind, o.ref, o.message.subject],
    );
    if (rows[0]) claimed.push({ ...o, logId: rows[0].id });
    else stats.already++;
  }
  for (let i = 0; i < claimed.length; i += 100) {
    const batch = claimed.slice(i, i + 100);
    const key = createHash("sha256").update(batch.map((o) => o.logId).join(",")).digest("hex").slice(0, 40);
    let results;
    try {
      results = await send(batch.map((o) => o.message), { idempotencyKey: `sparrow-reminders-${key}` });
    } catch (error) {
      results = batch.map(() => ({ error: String(error?.message || "The email service failed.").slice(0, 300) }));
    }
    for (const [j, o] of batch.entries()) {
      const r = results[j] || { error: "No answer from the email service." };
      if (r.id) {
        stats.sent++;
        await db.query("update email_log set status = 'sent', provider_id = $2 where id = $1", [o.logId, r.id]);
        if (o.refs.length)
          await db.query(
            "insert into reminder_marks (user_id, ref) select $1, unnest($2::text[]) on conflict do nothing",
            [o.person.id, pgArray(o.refs)],
          );
      } else {
        stats.failed++;
        await db.query("update email_log set status = 'failed', error = $2 where id = $1", [o.logId, String(r.error).slice(0, 300)]);
      }
    }
  }
  return stats;
}
