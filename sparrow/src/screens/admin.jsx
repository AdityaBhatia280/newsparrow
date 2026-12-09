// Launch dashboard (admins only): how many people sign up, get through setup and use Sparrow, what they save and
// get into, Find more's reach, and email health. Everything is counted in aggregate; no student is named.
// Charts follow one rule set: one series each, one hue, thin marks, hover readouts and a table view for every chart.
import { useState } from "preact/hooks";
import { INTERESTS, stateName } from "../../../shared/taxonomy.mjs";
import { api } from "../lib/api.js";
import { dayLabel, timeAgo } from "../lib/format.js";
import { useApi, useTitle } from "../lib/hooks.js";
import { session, toast } from "../lib/store.js";
import { ExternalLink, Button, Empty, Notice, PageHead, Skeleton, Tag } from "../ui/kit.jsx";

const n = (v) => (Number.isFinite(v) ? v.toLocaleString("en-US") : "0");
const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");
const SOURCE = { extension: "Extension", link: "Pasted link", bookmarklet: "Bookmark", video: "From a video", post: "From posts", catalog: "Find more", shared: "Shared link", assistant: "Ask Sparrow", manual: "Typed in" };
const STATUS = { saved: "Saved", working: "Working on it", submitted: "Submitted", accepted: "Accepted", closed: "Closed" };
const RESULT = { accepted: "Accepted", waitlisted: "Waitlisted", not_accepted: "Not accepted", withdrew: "Withdrew" };
const interestLabel = (id) => INTERESTS.find((i) => i.id === id)?.label || id;

function Tile({ label, value, note }) {
  return (
    <div class="stat-tile glass">
      <p class="stat-tile__label">{label}</p>
      <p class="stat-tile__value">{value}</p>
      {note && <p class="stat-tile__note">{note}</p>}
    </div>
  );
}

/** A table view of any chart's rows, folded away until asked for. */
function TableView({ rows, head }) {
  return (
    <details class="chart-table">
      <summary>Show as table</summary>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]}>
              {r.map((c, i) => (i === 0 ? <th key={i} scope="row">{c}</th> : <td key={i}>{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Horizontal bars for one series: label, bar, value (and its share of `of`, when given). */
function Bars({ title, rows, of, empty = "Nothing yet." }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section class="chart glass glass--pad" aria-label={title}>
      <h3 class="chart__title">{title}</h3>
      {rows.length === 0 ? (
        <p class="muted small">{empty}</p>
      ) : (
        <>
          <ul class="list-reset hbars">
            {rows.map((r) => (
              <li key={r.label} class="hbars__row" title={`${r.label}: ${n(r.value)}${of ? ` (${pct(r.value, of)})` : ""}`}>
                <span class="hbars__label">{r.label}</span>
                <span class="hbars__track" aria-hidden="true">
                  <span class="hbars__bar" style={{ width: `${Math.max(r.value ? 1.5 : 0, (r.value / max) * 100)}%` }} />
                </span>
                <span class="hbars__value">
                  {n(r.value)}
                  {of ? <span class="muted"> · {pct(r.value, of)}</span> : null}
                </span>
              </li>
            ))}
          </ul>
          <TableView head={["", "Count"]} rows={rows.map((r) => [r.label, n(r.value)])} />
        </>
      )}
    </section>
  );
}

/** Thirty days as thin columns, one series; hover or focus a day to read it. */
function Days({ title, series }) {
  const [hover, setHover] = useState(null);
  const rows = series || [];
  const max = Math.max(1, ...rows.map((d) => d.n));
  const total = rows.reduce((s, d) => s + d.n, 0);
  const W = 300, H = 90, gap = 2;
  const w = rows.length ? (W - gap * (rows.length - 1)) / rows.length : 0;
  const shown = hover !== null ? rows[hover] : null;
  return (
    <section class="chart glass glass--pad" aria-label={`${title}, last 30 days`}>
      <div class="row row--between">
        <h3 class="chart__title">{title}</h3>
        <p class="chart__readout" aria-live="polite">
          {shown ? `${dayLabel(shown.day)}: ${n(shown.n)}` : `${n(total)} in 30 days`}
        </p>
      </div>
      <svg class="columns" viewBox={`0 0 ${W} ${H + 1}`} preserveAspectRatio="none" role="img" aria-label={`${title}: ${n(total)} in the last 30 days`} onMouseLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H + 0.5} y2={H + 0.5} class="columns__base" />
        {rows.map((d, i) => {
          const h = d.n ? Math.max(3, (d.n / max) * (H - 4)) : 0;
          const x = i * (w + gap);
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)}>
              <rect x={x} y={0} width={w + gap} height={H} fill="transparent" />
              {h > 0 && <rect class="columns__bar" data-on={String(hover === i)} x={x} y={H - h} width={w} height={h} rx={Math.min(2, w / 2)} />}
            </g>
          );
        })}
      </svg>
      <div class="row row--between tiny muted">
        <span>{rows[0] ? dayLabel(rows[0].day) : ""}</span>
        <span>Today</span>
      </div>
      <TableView head={["Day", title]} rows={rows.map((d) => [dayLabel(d.day), n(d.n)])} />
    </section>
  );
}

export function Admin() {
  useTitle("Launch dashboard");
  const isAdmin = session.value?.user?.isAdmin;
  const stats = useApi(isAdmin ? "/api/admin/stats" : null);
  const suggestions = useApi(isAdmin ? "/api/admin/suggestions" : null);
  const [sending, setSending] = useState(false);
  if (!isAdmin)
    return (
      <Empty icon="lock" title="Admins only" action={<Button href="/app">Back to your list</Button>}>
        This page is for the people who run Sparrow.
      </Empty>
    );
  if (stats.loading) return <Skeleton height={120} count={4} />;
  if (stats.error) return <Notice tone="bad">{stats.error.message}</Notice>;
  const s = stats.data;
  const f = s.funnel;
  const funnel = [
    ["Signed up", f.signed_up],
    ["Signed in with publik", f.publik],
    ["Finished setup", f.onboarded],
    ["Saved 1 opportunity", f.saved_one],
    ["Saved 3 or more", f.saved_three],
    ["Drafted an answer", f.drafted],
    ["Connected the extension", f.extension],
    ["Reported a result", f.reported],
  ].map(([label, value]) => ({ label, value }));
  const ai = s.ai.reduce((m, r) => ((m[r.status] = (m[r.status] || 0) + r.n), m), {});
  const aiTotal = s.ai.reduce((t, r) => t + r.n, 0);
  const mail = s.email.last7.reduce((m, r) => ((m[r.status] = (m[r.status] || 0) + r.n), m), {});
  const testEmail = async () => {
    setSending(true);
    try {
      const r = await api.post("/api/admin/test-email", {});
      toast(`Sent a test email to ${r.to}.`, "ok");
    } catch (e) {
      toast(e.message, "bad", 6000);
    } finally {
      setSending(false);
    }
  };
  const review = async (id, status) => {
    try {
      await api.patch(`/api/admin/suggestions/${id}`, { status });
      suggestions.setData((d) => ({ ...d, items: d.items.map((x) => (x.id === id ? { ...x, status } : x)) }));
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  const pending = (suggestions.data?.items || []).filter((x) => x.status === "new");

  return (
    <div class="stack stack--xl admin">
      <PageHead kicker="Admin" pre="Launch" accent="dashboard" lead={`Updated ${timeAgo(s.generatedAt)}. Counts only; no student is named here, and groups under 3 are hidden.`} actions={<Button variant="ghost" icon="refresh" onClick={() => (stats.reload(), suggestions.reload())}>Refresh</Button>} />

      <section class="stat-grid" aria-label="People">
        <Tile label="People" value={n(s.users.total)} note={`${n(s.users.new_1d)} new today`} />
        <Tile label="New this week" value={n(s.users.new_7d)} note={`${n(s.users.new_30d)} in 30 days`} />
        <Tile label="Active this week" value={n(s.users.active_7d)} note={`${n(s.users.active_1d)} today`} />
        <Tile label="Active this month" value={n(s.users.active_30d)} note={pct(s.users.active_30d, s.users.total) + " of everyone"} />
      </section>

      <div class="admin-grid">
        <Bars title="From sign-up to using it" rows={funnel} of={f.signed_up} />
        <div class="stack stack--lg">
          <Days title="Sign-ups" series={s.daily.signups} />
          <Days title="Active people" series={s.daily.active} />
        </div>
      </div>

      <h2>What students save</h2>
      <section class="stat-grid" aria-label="Saved work">
        <Tile label="Opportunities saved" value={n(s.captures.captures)} />
        <Tile label="Questions" value={n(s.captures.questions)} note={`${n(s.captures.ready)} answers marked ready`} />
        <Tile label="Answer bank entries" value={n(s.captures.answers)} />
        <Tile label="Activities and honors" value={n(s.captures.activities)} note={`${n(s.captures.recommenders)} recommenders tracked`} />
      </section>
      <div class="admin-grid">
        <Days title="Opportunities saved" series={s.daily.captures} />
        <Bars title="How they were saved" rows={s.captures.sources.map((r) => ({ label: SOURCE[r.source] || r.source, value: r.n }))} />
        <Bars title="Where they stand" rows={s.captures.statuses.map((r) => ({ label: STATUS[r.status] || r.status, value: r.n }))} />
        <Bars title="Results students reported" rows={s.captures.results.map((r) => ({ label: RESULT[r.result] || r.result, value: r.n }))} empty="No results reported yet." />
      </div>

      <section class="glass glass--pad stack" aria-labelledby="accepted-title">
        <h2 id="accepted-title" class="h-sub">
          Programs students got into
        </h2>
        {s.accepted.length ? (
          <ol class="ranked">
            {s.accepted.map((a) => (
              <li key={a.title}>
                <span>{a.title}</span>
                <strong>{n(a.n)}</strong>
              </li>
            ))}
          </ol>
        ) : (
          <p class="muted small">Shown once at least 3 students report getting into the same program.</p>
        )}
      </section>

      <h2>Find more</h2>
      <section class="stat-grid" aria-label="Find more">
        <Tile label="Entries" value={n(s.findMore.size)} note={s.findMore.builtAt ? `Built ${dayLabel(s.findMore.builtAt.slice(0, 10), { year: true })}` : "Not built yet"} />
        <Tile label="Suggestions waiting" value={n(s.findMore.suggestions.new)} note={`${n(s.findMore.suggestions.total)} all time`} />
        <Tile label="Shared links" value={n(s.shares.links)} note={`${n(s.shares.opens)} opens · ${n(s.shares.saves)} saves`} />
        <Tile label="Official pages watched" value={n(s.pages.tracked)} note={`${n(s.pages.changed)} changed this week`} />
      </section>
      <div class="admin-grid">
        <Bars title="Most saved from Find more" rows={s.findMore.topSaved.map((r) => ({ label: r.name, value: r.n }))} empty="Shown once 3 students save the same entry." />
        <section class="glass glass--pad stack" aria-labelledby="suggest-title">
          <h3 id="suggest-title" class="chart__title">
            Suggestions to review
          </h3>
          {suggestions.loading ? (
            <Skeleton height={60} />
          ) : pending.length === 0 ? (
            <p class="muted small">All caught up.</p>
          ) : (
            <ul class="list-reset stack">
              {pending.slice(0, 20).map((x) => (
                <li key={x.id} class="suggestion">
                  <div class="stack stack--sm">
                    <strong>{x.name || x.url}</strong>
                    <ExternalLink href={x.url} class="small">
                      {x.url}
                    </ExternalLink>
                    {x.note && <p class="small muted">{x.note}</p>}
                  </div>
                  <div class="row">
                    <Button size="sm" variant="secondary" onClick={() => review(x.id, "added")}>
                      Added
                    </Button>
                    <Button size="sm" variant="quiet" onClick={() => review(x.id, "declined")}>
                      Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p class="tiny muted">Add an accepted suggestion to a list in scripts/catalog/sources, then run npm run catalog:build.</p>
        </section>
      </div>

      <h2>AI and email</h2>
      <section class="stat-grid" aria-label="AI and email">
        <Tile label="AI requests, 7 days" value={n(aiTotal)} note={`${n(ai.succeeded || ai.done || 0)} succeeded · ${n((ai.failed || 0) + (ai.unknown || 0))} failed`} />
        <Tile label="Emails, 7 days" value={n(mail.sent || 0)} note={`${n(mail.failed || 0)} failed`} />
        <Tile label="Reminders on" value={n(s.email.reminders_on)} note={`${n(s.email.weekly_on)} get the weekly summary`} />
        <Tile label="Calendar links" value={n(s.email.calendar_links)} note={`${n(s.email.ai_reading)} use AI reading`} />
      </section>
      <div class="admin-grid">
        <Days title="AI requests" series={s.daily.ai} />
        <section class="glass glass--pad stack" aria-labelledby="email-title">
          <h3 id="email-title" class="chart__title">
            Email
          </h3>
          {s.email.configured ? (
            <Tag tone="ok" icon="circle-check">
              Ready to send
            </Tag>
          ) : (
            <Notice tone="warn">Email isn't set up. Add RESEND_API_KEY and SPARROW_EMAIL_FROM on Vercel, then redeploy.</Notice>
          )}
          <p class="small muted">Daily reminders go out at 14:00 UTC; the weekly summary on each person's Sunday.</p>
          <Button variant="secondary" icon="mail" loading={sending} disabled={!s.email.configured} onClick={testEmail}>
            Send me a test email
          </Button>
        </section>
      </div>

      <h2>Who's using it</h2>
      <div class="admin-grid admin-grid--three">
        <Bars title="Grade" rows={s.profiles.grades.map((r) => ({ label: r.grade ? `Grade ${r.grade}` : "Not given", value: r.n }))} />
        <Bars title="Top states" rows={s.profiles.states.map((r) => ({ label: stateName(r.region) || r.region, value: r.n }))} />
        <Bars title="Interests" rows={s.profiles.interests.map((r) => ({ label: interestLabel(r.interest), value: r.n }))} />
      </div>
    </div>
  );
}
