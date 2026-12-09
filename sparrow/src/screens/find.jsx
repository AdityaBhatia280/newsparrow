// Find more: real programs, competitions, scholarships and awards, each checked against its official page.
// Students search and filter, see why something fits them, and save it to their list with one tap.
import { useEffect, useState } from "preact/hooks";
import { selectivity } from "../../../shared/acceptance.mjs";
import { INTERESTS, OPPORTUNITY_TYPES, STATES, stateName } from "../../../shared/taxonomy.mjs";
import { api, query } from "../lib/api.js";
import { KIND_LABELS } from "../lib/capture.js";
import { dayLabel, gradesLabel, parseDay, plural, relativeDay } from "../lib/format.js";
import { useApi, useDebounced, useTitle } from "../lib/hooks.js";
import { navigate, route, setQuery } from "../lib/router.js";
import { toast } from "../lib/store.js";
import { Icon } from "../ui/icons.jsx";
import { Button, Chip, Empty, ExternalLink, Notice, PageHead, PillSelect, Sheet, Skeleton, Tag, TextField } from "../ui/kit.jsx";

const TYPE_ICON = Object.fromEntries(OPPORTUNITY_TYPES.map((t) => [t.id, t.icon]));
TYPE_ICON.job = "briefcase";
const TYPE_PLURAL = {
  program: "Programs", competition: "Competitions", research: "Research", internship: "Internships", volunteering: "Volunteering",
  award: "Awards", scholarship: "Scholarships", club: "Clubs", job: "Jobs",
};
const SORTS = [
  { id: "match", label: "Best match" },
  { id: "deadline", label: "Deadline soonest" },
  { id: "name", label: "A to Z" },
];
const PAGE = 24;

/** Where an entry is open to: "Nationwide", "Texas", "Online". */
function whereLabel(item) {
  if (item.states?.length === 1) return stateName(item.states[0]) || item.states[0];
  if (item.states?.length > 1) return item.states.length <= 3 ? item.states.map((s) => stateName(s) || s).join(", ") : `${item.states.length} states`;
  return item.format === "virtual" ? "Online" : "Nationwide";
}
const costLabel = (c) => ({ free: "Free", stipend: "Paid stipend", paid: "Has a fee" })[c] || null;

async function saveEntry(item, onSaved) {
  try {
    const r = await api.post(`/api/catalog/${item.id}/save`, {});
    onSaved?.(r.capture.id);
    toast(r.created ? "Saved to your list, with a checklist." : "Already in your list.", "ok");
    return r.capture.id;
  } catch (e) {
    toast(e.message, "bad");
    return null;
  }
}

// ---------- the list ----------

export function FindMore() {
  useTitle("Find more");
  const q = route.value.query;
  const opts = {
    q: q.get("q") || "",
    type: q.get("type") || "",
    interest: q.get("interest") || "",
    where: q.get("where") || "near",
    cost: q.get("cost") || "",
    format: q.get("format") || "",
    soon: q.get("soon") === "1",
    sort: q.get("sort") || "match",
  };
  const [text, setText] = useState(opts.q);
  const typed = useDebounced(text, 300);
  useEffect(() => {
    if (typed !== opts.q) setQuery({ q: typed || null });
  }, [typed]);
  const [pages, setPages] = useState(1);
  const params = query({ ...opts, soon: opts.soon, sort: opts.sort === "match" ? null : opts.sort, where: opts.where === "near" ? null : opts.where, limit: PAGE * pages });
  useEffect(() => setPages(1), [route.value.query.toString()]);
  const { data, error, loading, setData } = useApi(`/api/catalog${params}`);
  const [suggesting, setSuggesting] = useState(false);
  const items = data?.items || [];
  const home = data?.home;
  const total = data?.total ?? 0;
  const counts = data?.typeCounts || {};
  const filtered = opts.type || opts.interest || opts.cost || opts.format || opts.soon || opts.q || opts.where !== "near";
  const markSaved = (id, captureId) => setData((d) => ({ ...d, items: d.items.map((x) => (x.id === id ? { ...x, saved: captureId } : x)) }));

  return (
    <div class="stack stack--xl">
      <PageHead
        kicker="Find more"
        pre="Need more to"
        accent="apply"
        post="to?"
        lead={
          data?.size
            ? `Look here. ${data.size.toLocaleString("en-US")} programs, competitions, scholarships and awards, each checked against its official page.`
            : "Look here. Programs, competitions, scholarships and awards, each checked against its official page."
        }
      />

      <section class="find-controls glass glass--pad stack" aria-label="Search and filters">
        <div class="search-field">
          <Icon name="search" />
          <label class="visually-hidden" for="find-q">
            Search Find more
          </label>
          <input
            id="find-q"
            class="input input--search"
            type="search"
            placeholder="Search by name, subject or organization"
            value={text}
            onInput={(e) => setText(e.currentTarget.value)}
            autoComplete="off"
          />
        </div>
        <div class="chips find-types" role="group" aria-label="Kind">
          <Chip size="sm" selected={!opts.type} onClick={() => setQuery({ type: null })}>
            Everything
          </Chip>
          {Object.keys(TYPE_PLURAL)
            .filter((t) => counts[t] || opts.type === t)
            .map((t) => (
              <Chip key={t} size="sm" icon={TYPE_ICON[t]} selected={opts.type === t} onClick={() => setQuery({ type: opts.type === t ? null : t })}>
                {TYPE_PLURAL[t]}
                {counts[t] ? <span class="chip__count">{counts[t].toLocaleString("en-US")}</span> : null}
              </Chip>
            ))}
        </div>
        <div class="row find-filters">
          <PillSelect
            label="Where"
            value={opts.where === "near" ? null : opts.where}
            allLabel={home ? `Near me (${home.name}) + nationwide` : "Nationwide + my state"}
            onChange={(v) => setQuery({ where: v })}
            options={[{ id: "all", label: "Everywhere" }, ...STATES.map(([code, name]) => ({ id: code, label: name }))]}
          />
          <PillSelect label="Subject" value={opts.interest || null} allLabel="Any subject" onChange={(v) => setQuery({ interest: v })} options={INTERESTS.filter((i) => i.id !== "exploring")} />
          <Chip size="sm" icon="wallet" selected={opts.cost === "free"} onClick={() => setQuery({ cost: opts.cost === "free" ? null : "free" })}>
            Free
          </Chip>
          <Chip size="sm" icon="globe" selected={opts.format === "virtual"} onClick={() => setQuery({ format: opts.format === "virtual" ? null : "virtual" })}>
            Online
          </Chip>
          <Chip size="sm" icon="clock" selected={opts.soon} onClick={() => setQuery({ soon: !opts.soon || null })}>
            Deadline soon
          </Chip>
          <span class="find-filters__sort">
            <PillSelect label="Sort" value={opts.sort === "match" ? null : opts.sort} allLabel="Best match" onChange={(v) => setQuery({ sort: v })} options={SORTS.slice(1)} />
          </span>
        </div>
      </section>

      {error && <Notice tone="bad">{error.message}</Notice>}

      <div class="row row--between">
        <p class="muted small" aria-live="polite">
          {loading && !data ? "Looking…" : `${plural(total, "match", "matches")}${opts.sort === "match" ? ", best fit first" : ""}`}
        </p>
        {filtered && (
          <button type="button" class="link-btn small" onClick={() => navigate("/app/find")}>
            Clear filters
          </button>
        )}
      </div>

      {loading && !data ? (
        <Skeleton height={190} count={6} grid />
      ) : !items.length ? (
        <Empty icon="telescope" title="Nothing matches that yet" action={<Button variant="ghost" onClick={() => setSuggesting(true)}>Suggest a program</Button>}>
          Try fewer filters, or "Everywhere". If you know a program that belongs here, tell us.
        </Empty>
      ) : (
        <>
          <ul class="list-reset card-grid stagger" aria-label="Results">
            {items.map((item) => (
              <li key={item.id}>
                <FindCard item={item} onSaved={(captureId) => markSaved(item.id, captureId)} />
              </li>
            ))}
          </ul>
          {items.length < total && (
            <div class="row row--center">
              <Button variant="ghost" loading={loading} onClick={() => setPages(pages + 1)}>
                Show more ({(total - items.length).toLocaleString("en-US")} left)
              </Button>
            </div>
          )}
        </>
      )}

      <section class="glass glass--pad find-suggest row row--between" aria-label="Suggest a program">
        <div class="stack stack--sm">
          <h2 class="h-sub">Know one we're missing?</h2>
          <p class="muted small">Send its official page. We check every suggestion before it's added.</p>
        </div>
        <Button variant="secondary" icon="plus" onClick={() => setSuggesting(true)}>
          Suggest a program
        </Button>
      </section>
      <SuggestSheet open={suggesting} onClose={() => setSuggesting(false)} />
    </div>
  );
}

function Deadline({ deadline, compact }) {
  if (!deadline?.date) return compact ? null : <span class="muted small">Dates on the official page</span>;
  const rel = relativeDay(deadline.date);
  return (
    <Tag tone={rel?.tone === "bad" ? "bad" : rel?.tone === "warn" ? "warn" : ""} icon="calendar">
      {compact ? `Due ${dayLabel(deadline.date)}` : `Due ${dayLabel(deadline.date, { year: true })}`}
    </Tag>
  );
}

function FindCard({ item, onSaved }) {
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (item.saved) return navigate(`/app/o/${item.saved}`);
    setBusy(true);
    const id = await saveEntry(item, onSaved);
    setBusy(false);
    return id;
  };
  const reason = item.match?.reasons?.[0];
  return (
    <article class="find-card glass glass--interactive">
      <div class="find-card__top">
        <span class="type-tile" data-type={item.type} aria-hidden="true">
          <Icon name={TYPE_ICON[item.type] || "sparkles"} />
        </span>
        <span class="find-card__kind small muted">{KIND_LABELS[item.type] || "Opportunity"}</span>
        {item.match?.label && item.match.score >= 50 && (
          <Tag tone="ok" icon="target">
            {item.match.label}
          </Tag>
        )}
      </div>
      <h3 class="find-card__title">
        <a class="stretched" href={`/app/find/${item.id}`}>
          {item.name}
        </a>
      </h3>
      {item.org && item.org !== item.name && <p class="small muted find-card__org">{item.org}</p>}
      {item.blurb ? <p class="small find-card__blurb">{item.blurb}</p> : reason ? <p class="small find-card__blurb">{reason}</p> : null}
      <div class="find-card__foot">
        <ul class="list-reset row find-card__meta">
          <li>
            <Tag icon={item.states?.length ? "map-pin" : item.format === "virtual" ? "globe" : "globe"}>{whereLabel(item)}</Tag>
          </li>
          {costLabel(item.cost) && (
            <li>
              <Tag icon="wallet">{costLabel(item.cost)}</Tag>
            </li>
          )}
          {item.deadline?.date && (
            <li>
              <Deadline deadline={item.deadline} compact />
            </li>
          )}
          {item.accepted > 0 && (
            <li>
              <Tag tone="ok" icon="party">
                {item.accepted} Sparrow students got in
              </Tag>
            </li>
          )}
        </ul>
        <Button size="sm" variant={item.saved ? "quiet" : "secondary"} icon={item.saved ? "bookmark-check" : "bookmark"} loading={busy} onClick={save} class="find-card__save">
          {item.saved ? "Saved" : "Save"}
        </Button>
      </div>
    </article>
  );
}

function SuggestSheet({ open, onClose }) {
  const [form, setForm] = useState({ url: "", name: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (open) {
      setForm({ url: "", name: "", note: "" });
      setError(null);
    }
  }, [open]);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      let url = form.url.trim();
      if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
      await api.post("/api/catalog-suggestions", { url, ...(form.name.trim() ? { name: form.name.trim() } : {}), ...(form.note.trim() ? { note: form.note.trim() } : {}) });
      toast("Thanks! We'll check it and add it if it fits.", "ok");
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Suggest a program"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!form.url.trim()} onClick={send}>
            Send
          </Button>
        </>
      }
    >
      <p class="small">Anything a high schooler applies to: programs, competitions, scholarships, awards, research, internships. We check the official page before adding it.</p>
      <TextField label="Official page" value={form.url} onInput={(url) => setForm({ ...form, url })} placeholder="https://" inputMode="url" error={error} />
      <TextField label="Name (optional)" value={form.name} onInput={(name) => setForm({ ...form, name })} max={200} />
      <TextField label="Anything we should know? (optional)" value={form.note} onInput={(note) => setForm({ ...form, note })} max={1000} multiline rows={3} />
    </Sheet>
  );
}

// ---------- one entry ----------

export function FindItem({ slug }) {
  const { data, error, loading, setData } = useApi(`/api/catalog/${encodeURIComponent(slug)}`);
  useTitle(data?.name || "Find more");
  const [busy, setBusy] = useState(false);
  if (loading) return <Skeleton height={160} count={3} />;
  if (error)
    return (
      <Empty icon="telescope" title="Not in Find more" action={<Button href="/app/find">Back to Find more</Button>}>
        {error.message}
      </Empty>
    );
  const item = data;
  const save = async () => {
    if (item.saved) return navigate(`/app/o/${item.saved}`);
    setBusy(true);
    const id = await saveEntry(item, (captureId) => setData((d) => ({ ...d, saved: captureId })));
    setBusy(false);
    if (id) navigate(`/app/o/${id}`);
  };
  const facts = [
    ["Who", gradesLabel(item.grades?.length ? item.grades : [9, 10, 11, 12])],
    ["Where", item.states?.length ? item.states.map((s) => stateName(s) || s).join(", ") : item.format === "virtual" ? "Online" : "Open nationwide (check the page for details)"],
    ["Cost", costLabel(item.cost)],
    ["Format", item.format === "virtual" ? "Online" : item.format === "hybrid" ? "Online and in person" : item.format === "in_person" ? "In person" : null],
  ].filter(([, v]) => v);
  const date = parseDay(item.deadline?.date);

  return (
    <div class="stack stack--xl">
      <header class="detail-head reveal">
        <a class="back-link" href="/app/find">
          <Icon name="arrow-left" /> Find more
        </a>
        <div class="detail-head__row">
          <div class="stack">
            <p class="kicker">{[KIND_LABELS[item.type] || "Opportunity", item.site].filter(Boolean).join(" · ")}</p>
            <h1 tabIndex={-1}>{item.name}</h1>
            {item.org && item.org !== item.name && <p class="lead">{item.org}</p>}
          </div>
          <div class="row detail-head__actions">
            <Button variant="ghost" href={item.url} iconRight="arrow-up-right">
              Official page
            </Button>
            <Button icon={item.saved ? "bookmark-check" : "bookmark"} loading={busy} onClick={save}>
              {item.saved ? "Open in my list" : "Save to my list"}
            </Button>
          </div>
        </div>
      </header>

      <div class="detail-grid">
        <div class="stack stack--xl">
          {item.match?.reasons?.length > 0 && (
            <section class="glass glass--pad stack stack--sm" aria-labelledby="fit-title">
              <h2 id="fit-title" class="h-sub">
                Why it could fit you
              </h2>
              <ul class="reqs">
                {item.match.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </section>
          )}
          <section class="glass glass--pad stack" aria-labelledby="about-title">
            <h2 id="about-title" class="h-sub">
              About it
            </h2>
            {item.blurb ? (
              <blockquote class="find-quote">
                “{item.blurb}”<cite>From the official site</cite>
              </blockquote>
            ) : (
              <p class="muted small">Read about it on the official page.</p>
            )}
            <dl class="facts">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {item.accepted > 0 && (
              <Notice icon="party">
                {item.accepted} Sparrow students reported getting in. Counts only show once at least 3 students report.
              </Notice>
            )}
            <p class="tiny muted">
              {item.checked
                ? `Sparrow checked the official page on ${dayLabel(item.checked, { year: true })}. Programs change every year, so confirm details there before you apply.`
                : "This site doesn't allow automatic checks, so Sparrow hasn't read it. Confirm details on the official page."}
            </p>
          </section>
        </div>
        <aside class="stack stack--lg">
          <section class="night deadline-card" aria-labelledby="find-deadline">
            <p class="kicker" id="find-deadline" style={{ color: "var(--od-60)" }}>
              Deadline
            </p>
            {date ? (
              <>
                <p class="deadline-card__date">{dayLabel(item.deadline.date, { year: true })}</p>
                <p class="deadline-card__rel">{relativeDay(item.deadline.date)?.text}</p>
                {item.deadline.quote && <blockquote class="deadline-card__quote">From the page: “{item.deadline.quote}”</blockquote>}
                {item.deadline.from && (
                  <ExternalLink href={item.deadline.from} class="on-dark small">
                    Where this date came from
                  </ExternalLink>
                )}
              </>
            ) : (
              <>
                <p class="deadline-card__date deadline-card__date--none">Check the page</p>
                <p class="muted small">Sparrow didn't find this year's date on the official page. Save it, then add the date when it's posted.</p>
              </>
            )}
          </section>
          {item.acceptance && (
            <section class="glass glass--pad stack rate-card" aria-labelledby="find-rate">
              <p class="kicker" id="find-rate">
                Acceptance rate
              </p>
              <p class="rate-card__value">{item.acceptance.text}</p>
              <p class="small">{[selectivity(item.acceptance.percent), item.acceptance.detail, item.acceptance.year ? `as of ${item.acceptance.year}` : null].filter(Boolean).join(" · ")}</p>
              <blockquote class="rate-card__quote">“{item.acceptance.quote}”</blockquote>
              <p class="tiny muted">
                From <ExternalLink href={item.acceptance.from}>the official page</ExternalLink>. The share of all applicants who got in, not your personal chances.
              </p>
            </section>
          )}
          <Button block size="lg" icon={item.saved ? "bookmark-check" : "bookmark"} loading={busy} onClick={save}>
            {item.saved ? "Open in my list" : "Save it with a checklist"}
          </Button>
        </aside>
      </div>

      {item.similar?.length > 0 && (
        <section class="stack stack--lg" aria-labelledby="similar-title">
          <h2 id="similar-title">Similar</h2>
          <ul class="list-reset card-grid">
            {item.similar.map((s) => (
              <li key={s.id}>
                <FindCard item={s} onSaved={(captureId) => setData((d) => ({ ...d, similar: d.similar.map((x) => (x.id === s.id ? { ...x, saved: captureId } : x)) }))} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
