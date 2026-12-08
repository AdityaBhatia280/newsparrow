// "This page changed": about once a week Sparrow reads the official pages students saved and compares the future dates
// on them (deadlines, program dates). A new or removed date is shown on the opportunity and in the next reminder email.
// Public pages only, through the same guarded fetch as pasted links; no one's data is sent anywhere.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const WRITTEN = new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*[-–]\\s*\\d{1,2})?,?\\s+(20\\d\\d)\\b`, "gi");
const DAY_FIRST = new RegExp(`\\b(\\d{1,2})\\s+${MONTH}\\.?,?\\s+(20\\d\\d)\\b`, "gi");
const NUMERIC = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/g;

// Application forms and portals: nothing to compare, and often behind a sign-in.
const SKIP_HOSTS = /(^|\.)(docs\.google\.com|forms\.gle|typeform\.com|jotform\.com|airtable\.com|smapply\.\w+|submittable\.com|slideroom\.com|formstack\.com|wufoo\.com|surveymonkey\.com|qualtrics\.com|cognitoforms\.com|commonapp\.org)$/i;

const iso = (y, m, d) => {
  const date = new Date(Date.UTC(+y, m, +d));
  return date.getUTCMonth() === m && date.getUTCDate() === +d ? date.toISOString().slice(0, 10) : null;
};

/** The distinct calendar dates written on a page (with a year), as YYYY-MM-DD. */
export function pageDates(text) {
  const out = new Set();
  const s = String(text || "");
  for (const m of s.matchAll(WRITTEN)) out.add(iso(m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), m[2]));
  for (const m of s.matchAll(DAY_FIRST)) out.add(iso(m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), m[1]));
  for (const m of s.matchAll(NUMERIC)) out.add(iso(m[3], +m[1] - 1, m[2]));
  out.delete(null);
  return [...out].sort().slice(0, 80);
}

/** Future dates that appeared and disappeared between two readings. Past dates (news posts, last year) don't count. */
export function dateChanges(before, after, today) {
  const was = new Set(before.filter((d) => d >= today));
  const now = new Set(after.filter((d) => d >= today));
  return { added: [...now].filter((d) => !was.has(d)), removed: [...was].filter((d) => !now.has(d)) };
}

export const shouldCheck = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !SKIP_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
};

/**
 * Checks pages that are due (never checked, or not for six days), within a time budget. Returns counts.
 * Pages of opportunities a student is still working on, whose deadline hasn't long passed.
 */
export async function runPageChecks({ db, fetchPage, now = () => new Date(), budgetMs = 45_000, max = 150, concurrency = 6 }) {
  const started = Date.now();
  const today = now().toISOString().slice(0, 10);
  const due = await db.query(
    `select x.url, pc.dates from (
        select distinct c.url from captures c
         where c.status in ('saved', 'working') and (c.deadline is null or c.deadline >= current_date - 7)
      ) x left join page_checks pc on pc.url = x.url
      where pc.url is null or pc.checked_at is null or (pc.checked_at < now() - interval '6 days' and pc.failures < 6)
      order by pc.checked_at nulls first
      limit $1`,
    [max * 2],
  );
  const queue = due.filter((r) => shouldCheck(r.url)).slice(0, max);
  const stats = { due: queue.length, checked: 0, changed: 0, failed: 0 };
  async function work() {
    while (queue.length && Date.now() - started < budgetMs) {
      const { url, dates: before } = queue.shift();
      let page;
      try {
        page = await fetchPage(url);
      } catch {
        page = { ok: false };
      }
      if (!page?.ok) {
        stats.failed++;
        await db.query(
          `insert into page_checks (url, checked_at, failures) values ($1, now(), 1)
           on conflict (url) do update set checked_at = now(), failures = page_checks.failures + 1`,
          [url],
        );
        continue;
      }
      stats.checked++;
      const dates = pageDates([page.title, page.description, page.text].filter(Boolean).join("\n"));
      if (!before) {
        // First reading: the baseline.
        await db.query(
          `insert into page_checks (url, dates, checked_at, failures) values ($1, $2::text[], now(), 0)
           on conflict (url) do update set dates = excluded.dates, checked_at = now(), failures = 0`,
          [url, `{${dates.join(",")}}`],
        );
        continue;
      }
      const { added, removed } = dateChanges(before, dates, today);
      const changed = added.length > 0 || removed.length > 0;
      if (changed) stats.changed++;
      await db.query(
        `update page_checks set dates = $2::text[], checked_at = now(), failures = 0
           ${changed ? ", added = $3::text[], removed = $4::text[], changed_at = now()" : ""}
         where url = $1`,
        changed ? [url, `{${dates.join(",")}}`, `{${added.join(",")}}`, `{${removed.join(",")}}`] : [url, `{${dates.join(",")}}`],
      );
    }
  }
  await Promise.all(Array.from({ length: concurrency }, work));
  return stats;
}
