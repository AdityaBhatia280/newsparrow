// Saved opportunities: the list (with paste-a-link), and one opportunity's page with its deadline,
// checklist and questions, where answers are drafted from the student's own answer bank.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, uuid } from "../lib/api.js";
import { STATUSES, KIND_LABELS, copyText, googleCalendarUrl, lengthLabel, statusLabel, statusTone } from "../lib/capture.js";
import { dayLabel, parseDay, plural, relativeDay, timeAgo } from "../lib/format.js";
import { useApi, useAutosave, useTitle } from "../lib/hooks.js";
import { navigate } from "../lib/router.js";
import { confirmAction, refreshSession, session, toast } from "../lib/store.js";
import { selectivity } from "../../../shared/acceptance.mjs";
import { AiConsent, AiError } from "../ui/ai.jsx";
import { Bird } from "../ui/demo.jsx";
import { Icon } from "../ui/icons.jsx";
import { Button, Chip, Empty, ExternalLink, IconButton, Notice, Segmented, SelectField, Sheet, Skeleton, Tag, TextField } from "../ui/kit.jsx";
import { VideoSheet, isVideoLink } from "./video.jsx";
import { PostsSheet } from "./posts.jsx";
import { bookmarklet } from "./clip.jsx";
import { STORE_LINKS } from "./extension.jsx";

/** A link shared to Sparrow from a phone's Share menu (saved by main.jsx), taken once. */
function takeShared() {
  try {
    const raw = sessionStorage.getItem("sparrow.share");
    sessionStorage.removeItem("sparrow.share");
    if (!raw) return null;
    const { url, text, title } = JSON.parse(raw);
    return url || /https?:\/\/\S+/.exec(`${text || ""} ${title || ""}`)?.[0] || null;
  } catch {
    return null;
  }
}

const aiOn = () => session.value?.profile?.settings?.aiCapture === true;

const FILTERS = [
  { id: "active", label: "Active", test: (c) => c.status === "saved" || c.status === "working" },
  { id: "submitted", label: "Submitted", test: (c) => c.status === "submitted" },
  { id: "done", label: "Done", test: (c) => c.status === "accepted" || c.status === "closed" },
  { id: "all", label: "All", test: () => true },
];

// ---------- the list ----------

export function Opportunities() {
  useTitle("Opportunities");
  const { data, error, loading, reload } = useApi("/api/captures");
  const connections = useApi("/api/extension/connections");
  const [filter, setFilter] = useState("active");
  const items = data?.items || [];
  const shown = items.filter(FILTERS.find((f) => f.id === filter).test);
  const name = session.value?.user?.name;
  const soon = items.filter((c) => {
    const d = relativeDay(c.deadline);
    const days = c.deadline ? Math.round((parseDay(c.deadline) - new Date().setHours(0, 0, 0, 0)) / 86_400_000) : null;
    return d && days !== null && days >= 0 && days <= 14 && (c.status === "saved" || c.status === "working");
  });
  const connected = (connections.data?.connections || []).length > 0;
  const [video, setVideo] = useState({ open: false, url: "" });
  const [posts, setPosts] = useState(false);
  const [shared, setShared] = useState(null);
  useEffect(() => {
    const link = takeShared();
    if (!link) return;
    if (isVideoLink(link)) setVideo({ open: true, url: link });
    else setShared(link);
  }, []);

  return (
    <div class="stack stack--xl">
      <header class="page-head reveal">
        <div class="stack">
          <p class="kicker">{name ? `${name}'s opportunities` : "Your opportunities"}</p>
          <h1 tabIndex={-1}>Everything you've saved</h1>
          <p class="lead">
            {loading
              ? "Loading your list…"
              : items.length
                ? soon.length
                  ? `${plural(soon.length, "deadline")} in the next two weeks.`
                  : "Nothing due in the next two weeks."
                : "Find something worth doing, then double-tap backslash ( \\ ) on its page."}
          </p>
        </div>
      </header>

      {!connections.loading && !connected && <ConnectBanner />}
      {!loading && items.length > 0 && <RemindersIntro />}

      <div class="add-row">
        <AddLink key={shared || "add"} initial={shared || ""} onAdded={reload} onVideo={(url) => setVideo({ open: true, url })} />
        <Button variant="secondary" size="lg" icon="video" onClick={() => setVideo({ open: true, url: "" })}>
          From a video
        </Button>
        <Button variant="secondary" size="lg" icon="inbox" onClick={() => setPosts(true)}>
          From LinkedIn posts
        </Button>
      </div>
      <VideoSheet open={video.open} initialUrl={video.url} onClose={() => setVideo({ open: false, url: "" })} onAdded={reload} />
      <PostsSheet open={posts} onClose={() => setPosts(false)} onAdded={reload} />

      {error && <Notice tone="bad">{error.message}</Notice>}

      {loading ? (
        <Skeleton height={96} count={3} />
      ) : items.length === 0 ? (
        <Empty icon="bookmark" title="Nothing saved yet">
          Open any program, competition or scholarship page and double-tap <kbd>{"\\"}</kbd>. Or paste its link above.
        </Empty>
      ) : (
        <section class="stack" aria-label="Saved opportunities">
          <div class="row row--between">
            <Segmented
              label="Show"
              value={filter}
              onChange={setFilter}
              options={FILTERS.map((f) => ({ id: f.id, label: `${f.label} ${items.filter(f.test).length}` }))}
            />
            <div class="row">
              <a class="btn btn--quiet btn--sm" href="/app/settings#reminders">
                <Icon name="calendar-sync" /> Sync to calendar
              </a>
              <a class="btn btn--quiet btn--sm" href="/api/calendar.ics" download data-native title="Download a one-time copy (.ics)">
                <Icon name="download" /> .ics
              </a>
            </div>
          </div>
          {shown.length ? (
            <ul class="list-reset opp-list stagger" data-count={shown.length}>
              {shown.map((c) => (
                <li key={c.id}>
                  <OppRow item={c} />
                </li>
              ))}
            </ul>
          ) : (
            <p class="muted">Nothing here.</p>
          )}
        </section>
      )}

      <a class="find-promo glass glass--interactive" href="/app/find">
        <Icon name="compass" />
        <span class="stack stack--sm">
          <strong>Need more to apply to? Look here.</strong>
          <span class="small muted">Find more has programs, competitions, scholarships and awards, matched to you.</span>
        </span>
        <Icon name="arrow-right" />
      </a>
    </div>
  );
}

function ConnectBanner() {
  return (
    <section class="night connect-banner reveal" aria-label="Save opportunities from any page">
      <div class="stack">
        <h2>Save opportunities from any page</h2>
        <p class="muted">
          Add Sparrow to Chrome, then double-tap <kbd class="kbd--dark">{"\\"}</kbd> on any program, competition or scholarship page. Sparrow saves it here with its deadline and
          questions.
        </p>
        <div class="row">
          <a class="btn btn--haze btn--lg" href={STORE_LINKS.chrome} target="_blank" rel="noopener noreferrer">
            <Bird class="bookmarklet__bird bookmarklet__bird--blue" /> Add to Chrome
          </a>
          <a class="link-btn on-dark" href="/app/extension">
            Then connect it
          </a>
        </div>
        <p class="tiny muted">
          Another browser?{" "}
          <a class="on-dark bookmarklet" href={bookmarklet()} onClick={(e) => (e.preventDefault(), toast("Drag this onto your bookmarks bar."))} title="Drag me to your bookmarks bar">
            Drag this "Save to Sparrow" bookmark
          </a>{" "}
          onto your bookmarks bar instead.
        </p>
      </div>
      <Bird class="connect-banner__bird" />
    </section>
  );
}

function AddLink({ onAdded, onVideo, initial = "" }) {
  const [url, setUrl] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [aiError, setAiError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (busy || !url.trim()) return;
    let link = url.trim();
    if (!/^https?:\/\//i.test(link)) link = "https://" + link;
    // A TikTok, Instagram or YouTube link goes to "From a video", which finds every program the video names.
    if (isVideoLink(link) && onVideo) {
      setUrl("");
      onVideo(link);
      return;
    }
    setBusy(true);
    setAiError(null);
    try {
      const useAi = aiOn();
      const r = await api.post("/api/captures/link", { url: link, ...(useAi ? { useAi: true, requestId: uuid(), confirmed: true } : {}) });
      setUrl("");
      onAdded?.();
      if (r.ai?.status === "failed") {
        setAiError({ ...r.ai.error, id: r.capture.id });
        toast("Saved the link. AI couldn't read it this time.");
      } else {
        toast(r.created ? "Saved." : "Already saved. Opening it.", "ok");
        navigate(`/app/o/${r.capture.id}`);
      }
    } catch (err) {
      toast(err.message, "bad");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack">
      <form class="add-link" onSubmit={submit}>
        <label class="visually-hidden" for="add-link">
          Paste an opportunity's link
        </label>
        <Icon name="link" />
        <input id="add-link" class="add-link__input" type="text" inputMode="url" autoComplete="off" placeholder="Paste a link to save it" value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
        <Button type="submit" loading={busy} disabled={!url.trim()}>
          Save
        </Button>
      </form>
      {aiError && (
        <div class="stack stack--sm">
          <AiError error={aiError} />
          <a href={`/app/o/${aiError.id}`}>Open what was saved</a>
        </div>
      )}
    </div>
  );
}

function DateBlock({ date }) {
  const d = parseDay(date);
  const rel = relativeDay(date);
  if (!d)
    return (
      <span class="date-block date-block--none" aria-label="No deadline">
        <Icon name="calendar" />
      </span>
    );
  return (
    <span class="date-block" data-tone={rel?.tone || ""} aria-label={`Deadline ${dayLabel(date, { year: true })}`}>
      <span>{d.toLocaleDateString("en-US", { month: "short" })}</span>
      <strong>{d.getDate()}</strong>
    </span>
  );
}

function OppRow({ item: c }) {
  const rel = relativeDay(c.deadline);
  const q = c.questions || { total: 0, ready: 0, drafted: 0 };
  return (
    <article class="opp-row glass glass--interactive">
      <DateBlock date={c.deadline} />
      <div class="opp-row__main">
        <h3>
          <a class="stretched" href={`/app/o/${c.id}`}>
            {c.title}
          </a>
        </h3>
        <p class="muted small">{[c.organization, c.site].filter(Boolean).join(" · ")}</p>
        <ul class="list-reset row opp-row__meta">
          {c.result ? (
            <li>
              <Tag tone={c.result === "accepted" ? "ok" : ""} icon={RESULTS.find((r) => r.id === c.result)?.icon}>
                {resultLabel(c.result)}
              </Tag>
            </li>
          ) : (
            c.status !== "saved" && (
              <li>
                <Tag tone={statusTone(c.status)}>{statusLabel(c.status)}</Tag>
              </li>
            )
          )}
          {c.pageChangedAt && (
            <li>
              <Tag tone="warn" icon="bell">
                Page changed
              </Tag>
            </li>
          )}
          {rel?.tone && c.status !== "accepted" && c.status !== "closed" && (
            <li>
              <Tag tone={rel.tone === "bad" ? "bad" : rel.tone === "warn" ? "warn" : ""} icon="clock">
                {rel.tone === "bad" ? `Closed ${rel.text.toLowerCase()}` : rel.text}
              </Tag>
            </li>
          )}
          {q.total > 0 && (
            <li>
              <Tag icon="message">
                {q.ready}/{q.total} answers ready
              </Tag>
            </li>
          )}
          {c.steps?.next && (
            <li class="opp-row__next small muted">
              Next: <span>{c.steps.next}</span>
            </li>
          )}
        </ul>
      </div>
      <Icon name="chevron-right" class="opp-row__chev" />
    </article>
  );
}

// ---------- one opportunity ----------

export function Opportunity({ id }) {
  const { data, error, loading, setData } = useApi(`/api/captures/${id}`);
  useTitle(data?.title || "Opportunity");
  const [draftFor, setDraftFor] = useState(null); // null = closed, [] = all empty questions, [id] = one
  if (loading) return <Skeleton height={140} count={3} />;
  if (error)
    return (
      <Empty icon="bookmark" title="Not found" action={<Button href="/app">Back to your list</Button>}>
        {error.message}
      </Empty>
    );
  const c = data;
  const set = (next) => setData((d) => ({ ...d, ...next }));
  const patch = async (body) => {
    try {
      set(await api.patch(`/api/captures/${c.id}`, body));
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  const remove = async () => {
    if (!(await confirmAction({ title: "Delete this opportunity?", body: "Its checklist, questions and drafts are deleted too. Answers you saved to your answer bank stay.", confirmLabel: "Delete", tone: "danger" }))) return;
    await api.del(`/api/captures/${c.id}`);
    toast("Deleted.");
    navigate("/app");
  };

  return (
    <div class="stack stack--xl">
      <header class="detail-head reveal">
        <a class="back-link" href="/app">
          <Icon name="arrow-left" /> All opportunities
        </a>
        <div class="detail-head__row">
          <div class="stack">
            <p class="kicker">{[KIND_LABELS[c.kind] || "Opportunity", c.site].filter(Boolean).join(" · ")}</p>
            <h1 tabIndex={-1}>{c.title}</h1>
            {c.organization && <p class="lead">{c.organization}</p>}
          </div>
          <div class="row detail-head__actions">
            <Button variant="ghost" href={c.url} iconRight="arrow-up-right">
              Open page
            </Button>
            <label class="pill-select" data-active={c.status !== "saved" ? "true" : "false"}>
              <span class="visually-hidden">Status</span>
              <select value={c.status} onChange={(e) => patch({ status: e.currentTarget.value })}>
                {STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" />
            </label>
            <IconButton icon="trash" label="Delete this opportunity" onClick={remove} />
          </div>
        </div>
      </header>

      <PageChanged capture={c} setData={setData} />
      <ReadNotice capture={c} onRead={(next) => setData(next)} />

      <div class="detail-grid">
        <div class="stack stack--xl">
          <Questions capture={c} setData={setData} onDraft={setDraftFor} />
          <Checklist capture={c} setData={setData} />
          <Recommenders capture={c} setData={setData} />
        </div>
        <aside class="stack stack--lg">
          <DeadlineCard capture={c} onPatch={patch} />
          <RateCard capture={c} setData={setData} />
          <Outcome capture={c} onPatch={patch} />
          <Details capture={c} />
          <ShareCard capture={c} setData={setData} />
          <Notes capture={c} />
        </aside>
      </div>

      <DraftSheet capture={c} questionIds={draftFor} onClose={() => setDraftFor(null)} onDone={(next) => (setData(next), setDraftFor(null))} />
    </div>
  );
}

function ReadNotice({ capture: c, onRead }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (c.aiStatus === "done") return null;
  if (session.value?.publik?.state !== "claimed")
    return (
      <Notice icon="sparkles">
        AI reading is off because publik isn't connected. Fill in the deadline and questions yourself, or <a href="/app/settings#ai">connect publik</a>.
      </Notice>
    );
  const read = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/api/captures/${c.id}/read`, { requestId: uuid(), confirmed: true });
      onRead(r.capture);
      if (r.ai.status === "failed") setError(r.ai.error);
      else toast("Sparrow read the page.", "ok");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack stack--sm">
      <Notice icon="sparkles">
        <div class="row row--between" style={{ width: "100%" }}>
          <span>{c.aiStatus === "failed" ? "Sparrow couldn't read this page last time." : "Sparrow hasn't read this page yet."}</span>
          <Button size="sm" variant="secondary" loading={busy} onClick={read}>
            Read it with AI
          </Button>
        </div>
      </Notice>
      <AiError error={error} />
    </div>
  );
}

// ---------- questions ----------

function Questions({ capture: c, setData, onDraft }) {
  const [adding, setAdding] = useState(false);
  const [prompt, setPrompt] = useState("");
  const ready = c.questions.filter((q) => q.status === "ready").length;
  const empty = c.questions.filter((q) => !q.draft.trim()).length;
  const replace = (q) => setData((d) => ({ ...d, questions: d.questions.map((x) => (x.id === q.id ? { ...x, ...q } : x)) }));
  const add = async (e) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    try {
      const q = await api.post(`/api/captures/${c.id}/questions`, { prompt: prompt.trim() });
      setData((d) => ({ ...d, questions: [...d.questions, q] }));
      setPrompt("");
      setAdding(false);
    } catch (err) {
      toast(err.message, "bad");
    }
  };
  return (
    <section class="stack stack--lg" aria-labelledby="questions-title">
      <div class="section-head">
        <div class="stack stack--sm">
          <h2 id="questions-title">Questions</h2>
          <p class="muted small">{c.questions.length ? `${ready} of ${c.questions.length} answers ready` : "What the application asks you to write."}</p>
        </div>
        <div class="row">
          <Button variant="ghost" size="sm" icon="plus" onClick={() => setAdding(!adding)}>
            Add question
          </Button>
          {c.questions.length > 0 && (
            <Button size="sm" icon="sparkles" disabled={!empty} onClick={() => onDraft([])}>
              Draft {empty ? plural(empty, "answer") : "answers"}
            </Button>
          )}
        </div>
      </div>
      {adding && (
        <form class="glass glass--pad stack" onSubmit={add}>
          <label class="field__label" for="new-q">
            Question, as the application asks it
          </label>
          <textarea id="new-q" class="textarea" rows={2} value={prompt} onInput={(e) => setPrompt(e.currentTarget.value)} maxLength={700} placeholder="Why do you want to join this program? (250 words)" />
          <div class="row row--end">
            <Button variant="quiet" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!prompt.trim()}>
              Add
            </Button>
          </div>
        </form>
      )}
      {c.questions.length === 0 && !adding ? (
        <div class="empty empty--small">
          <p>No questions were found on this page. If the application asks for essays or short answers, add them here and Sparrow can draft them.</p>
        </div>
      ) : (
        <ol class="list-reset stack">
          {c.questions.map((q, i) => (
            <li key={q.id}>
              <QuestionCard q={q} n={i + 1} onChange={replace} onRemove={() => setData((d) => ({ ...d, questions: d.questions.filter((x) => x.id !== q.id) }))} onDraft={() => onDraft([q.id])} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function QuestionCard({ q, n, onChange, onRemove, onDraft }) {
  const [draft, setDraft] = useState(q.draft);
  const [saving, setSaving] = useState(false);
  const last = useRef(q.draft);
  useEffect(() => {
    // A new AI draft arrived from the server.
    if (q.draft !== last.current) {
      last.current = q.draft;
      setDraft(q.draft);
    }
  }, [q.draft]);
  useAutosave(draft, async (value) => {
    if (value === last.current) return;
    setSaving(true);
    try {
      const next = await api.patch(`/api/questions/${q.id}`, { draft: value });
      last.current = next.draft;
      onChange(next);
    } catch (e) {
      toast(e.message, "bad");
    } finally {
      setSaving(false);
    }
  });
  const length = lengthLabel(draft, q.limit || q.prompt);
  const ready = q.status === "ready";
  const toggleReady = async () => {
    try {
      onChange(await api.patch(`/api/questions/${q.id}`, { draft, status: ready ? "draft" : "ready" }));
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  const copy = async () => ((await copyText(draft)) ? toast("Copied. Paste it into the application.", "ok") : toast("Couldn't copy. Select the text and copy it.", "bad"));
  const toBank = async () => {
    try {
      const r = await api.post(`/api/questions/${q.id}/to-bank`, {});
      onChange({ answerId: r.answer.id, answerTitle: r.answer.title });
      toast("Saved to your answer bank.", "ok");
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  const remove = async () => {
    if (!(await confirmAction({ title: "Remove this question?", body: "Its draft is removed too.", confirmLabel: "Remove", tone: "danger" }))) return;
    await api.del(`/api/questions/${q.id}`).catch(() => {});
    onRemove();
  };
  return (
    <article class="question glass" data-ready={String(ready)}>
      <div class="question__head">
        <span class="question__n">{n}</span>
        <p class="question__prompt">{q.prompt}</p>
        {ready && (
          <Tag tone="ok" icon="check">
            Ready
          </Tag>
        )}
      </div>
      <label class="visually-hidden" for={`draft-${q.id}`}>
        Your answer to question {n}
      </label>
      <textarea id={`draft-${q.id}`} class="textarea question__draft" rows={draft ? 6 : 3} value={draft} onInput={(e) => setDraft(e.currentTarget.value)} placeholder="Write your answer, or let Sparrow draft one from your answer bank." />
      <div class="question__foot">
        <span class={length.over ? "counter" : "counter"} data-over={String(length.over)}>
          {length.text}
          {saving && " · saving"}
          {q.answerTitle && !saving && ` · from “${q.answerTitle}”`}
        </span>
        <div class="row">
          <IconButton icon="trash" label="Remove question" class="icon-btn--plain" onClick={remove} />
          {draft.trim() && !q.answerId && (
            <Button variant="quiet" size="sm" icon="bookmark" onClick={toBank}>
              Save to bank
            </Button>
          )}
          <Button variant="quiet" size="sm" icon="sparkles" onClick={onDraft}>
            {draft.trim() ? "Redraft" : "Draft"}
          </Button>
          <Button variant="secondary" size="sm" icon="copy" disabled={!draft.trim()} onClick={copy}>
            Copy
          </Button>
          <Button variant={ready ? "ghost" : "primary"} size="sm" icon={ready ? undefined : "check"} disabled={!draft.trim()} onClick={toggleReady}>
            {ready ? "Not ready" : "Ready"}
          </Button>
        </div>
      </div>
    </article>
  );
}

function DraftSheet({ capture: c, questionIds, onClose, onDone }) {
  const open = questionIds !== null;
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const bank = useApi(open ? "/api/answers" : null);
  useEffect(() => {
    if (open) {
      // Consent is asked for every AI request.
      setConsent(false);
      setError(null);
      setBusy(false);
    }
  }, [open]);
  const targets = !open ? [] : questionIds.length ? c.questions.filter((q) => questionIds.includes(q.id)) : c.questions.filter((q) => !q.draft.trim());
  const answers = (bank.data?.items || []).filter((a) => a.body.trim());
  const replacing = targets.some((q) => q.draft.trim());
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.post(`/api/captures/${c.id}/draft`, { requestId: uuid(), confirmed: true, ...(questionIds?.length ? { questionIds } : {}) });
      toast(targets.length === 1 ? "Draft ready. Edit it to make it yours." : "Drafts ready. Edit them to make them yours.", "ok");
      onDone(next);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={targets.length === 1 ? "Draft this answer" : `Draft ${plural(targets.length, "answer")}`}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button icon="sparkles" loading={busy} disabled={!consent || !answers.length || !targets.length} onClick={run}>
            Draft {targets.length === 1 ? "it" : "them"}
          </Button>
        </>
      }
    >
      <p>Sparrow writes from your answer bank only. It won't make up experiences. Where your answers don't cover something, it leaves a note in [brackets] for you to fill in.</p>
      {replacing && <Notice tone="warn">This replaces the text that's already in {targets.length === 1 ? "this answer" : "these answers"}.</Notice>}
      {bank.loading ? (
        <Skeleton height={40} />
      ) : answers.length ? (
        <p class="muted small">
          Using {plural(answers.length, "answer")} from your bank. <a href="/app/answers">Add more</a> for better drafts.
        </p>
      ) : (
        <Notice tone="warn">
          Your answer bank is empty. <a href="/app/answers">Add a few answers</a> first; Sparrow drafts only from your own words.
        </Notice>
      )}
      <AiConsent checked={consent} onChange={setConsent} what="these questions, the opportunity's name and your saved answers" />
      <AiError error={error} />
    </Sheet>
  );
}

// ---------- checklist ----------

function Checklist({ capture: c, setData }) {
  const [title, setTitle] = useState("");
  const steps = c.steps;
  const done = steps.filter((s) => s.done).length;
  const update = (step) => setData((d) => ({ ...d, steps: d.steps.map((s) => (s.id === step.id ? step : s)) }));
  const toggle = async (s) => {
    update({ ...s, done: !s.done });
    try {
      update(await api.patch(`/api/steps/${s.id}`, { done: !s.done }));
    } catch (e) {
      update(s);
      toast(e.message, "bad");
    }
  };
  const add = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      const s = await api.post(`/api/captures/${c.id}/steps`, { title: title.trim() });
      setData((d) => ({ ...d, steps: [...d.steps, s] }));
      setTitle("");
    } catch (err) {
      toast(err.message, "bad");
    }
  };
  const remove = async (s) => {
    setData((d) => ({ ...d, steps: d.steps.filter((x) => x.id !== s.id) }));
    await api.del(`/api/steps/${s.id}`).catch(() => {});
  };
  return (
    <section class="stack stack--lg" aria-labelledby="steps-title">
      <div class="section-head">
        <div class="stack stack--sm">
          <h2 id="steps-title">Checklist</h2>
          <p class="muted small">{steps.length ? `${done} of ${steps.length} done` : "The steps to apply."}</p>
        </div>
        {steps.length > 0 && (
          <div class="progress" style={{ width: "140px" }} aria-hidden="true">
            <span style={{ width: `${(done / steps.length) * 100}%` }} />
          </div>
        )}
      </div>
      <div class="glass checklist">
        <ul class="list-reset">
          {steps.map((s) => (
            <li key={s.id} class="step" data-done={String(s.done)}>
              <label class="step__check">
                <input type="checkbox" checked={s.done} onChange={() => toggle(s)} />
                <span class="step__box" aria-hidden="true">
                  <Icon name="check" />
                </span>
                <span class="step__title">{s.title}</span>
              </label>
              {s.due && <Tag icon="calendar">{dayLabel(s.due)}</Tag>}
              <IconButton icon="x" label={`Remove “${s.title}”`} class="icon-btn--plain step__remove" onClick={() => remove(s)} />
            </li>
          ))}
        </ul>
        <form class="step-add" onSubmit={add}>
          <Icon name="plus" />
          <label class="visually-hidden" for="new-step">
            Add a step
          </label>
          <input id="new-step" class="step-add__input" value={title} onInput={(e) => setTitle(e.currentTarget.value)} placeholder="Add a step" maxLength={160} />
          {title.trim() && (
            <Button type="submit" size="sm">
              Add
            </Button>
          )}
        </form>
      </div>
    </section>
  );
}

// ---------- side column ----------

/** "in 12 days", "Today", "Tomorrow", "Passed 3 days ago". */
function countdown(date) {
  const d = parseDay(date);
  if (!d) return "";
  const days = Math.round((d - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days < 0) return days === -1 ? "Passed yesterday" : `Passed ${-days} days ago`;
  return days < 60 ? `In ${days} days` : `In ${Math.round(days / 7)} weeks`;
}

function DeadlineCard({ capture: c, onPatch }) {
  const [editing, setEditing] = useState(false);
  const gcal = useMemo(() => googleCalendarUrl({ title: c.title, date: c.deadline, url: c.url }), [c.title, c.deadline, c.url]);
  return (
    <section class="night deadline-card" aria-labelledby="deadline-title">
      <p class="kicker" id="deadline-title" style={{ color: "var(--od-60)" }}>
        Deadline
      </p>
      {editing ? (
        <form
          class="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("deadline");
            onPatch({ deadline: v || null });
            setEditing(false);
          }}
        >
          <input class="input" type="date" name="deadline" defaultValue={c.deadline || ""} aria-label="Deadline" />
          <div class="row">
            <Button type="submit" variant="haze" size="sm">
              Save
            </Button>
            <Button variant="quiet" size="sm" class="on-dark" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : c.deadline ? (
        <>
          <p class="deadline-card__date">{dayLabel(c.deadline, { year: true })}</p>
          <p class="deadline-card__rel">{countdown(c.deadline)}</p>
          {c.deadlineQuote && <blockquote class="deadline-card__quote">From the page: “{c.deadlineQuote}”</blockquote>}
          <div class="row">
            {gcal && (
              <Button variant="haze" size="sm" href={gcal} icon="calendar">
                Add to Google Calendar
              </Button>
            )}
            <button type="button" class="link-btn on-dark" onClick={() => setEditing(true)}>
              Change
            </button>
          </div>
        </>
      ) : (
        <>
          <p class="deadline-card__date deadline-card__date--none">No date yet</p>
          <p class="muted small">Check the official page, then add it here so it shows up in your list and calendar.</p>
          <Button variant="haze" size="sm" icon="calendar" onClick={() => setEditing(true)}>
            Add the deadline
          </Button>
        </>
      )}
    </section>
  );
}

function Details({ capture: c }) {
  const rows = [
    ["Eligibility", c.eligibility],
    ["Cost", c.cost],
    ["Where", c.location],
  ].filter(([, v]) => v);
  if (!c.summary && !rows.length && !c.requirements.length) return null;
  return (
    <section class="glass glass--pad stack" aria-labelledby="details-title">
      <h2 id="details-title" class="h-sub">
        About it
      </h2>
      {c.summary && <p class="small">{c.summary}</p>}
      {rows.length > 0 && (
        <dl class="facts">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {c.requirements.length > 0 && (
        <div class="stack stack--sm">
          <p class="kicker">You'll need</p>
          <ul class="reqs">
            {c.requirements.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      <p class="tiny muted">
        Read from <ExternalLink href={c.url}>the official page</ExternalLink>
        {c.updatedAt ? ` · ${timeAgo(c.updatedAt)}` : ""}. Check details there before you apply.
      </p>
    </section>
  );
}

function Notes({ capture: c }) {
  const [note, setNote] = useState(c.note || "");
  useAutosave(note, (value) => api.patch(`/api/captures/${c.id}`, { note: value }).catch((e) => toast(e.message, "bad")));
  return (
    <section class="stack stack--sm">
      <label class="field__label" for="notes">
        Notes
      </label>
      <textarea id="notes" class="textarea" rows={4} value={note} onInput={(e) => setNote(e.currentTarget.value)} maxLength={4000} placeholder="Who to ask for a recommendation, what to mention, anything else." />
    </section>
  );
}

// ---------- acceptance rate ----------

const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www./, "");
  } catch {
    return "";
  }
};

/**
 * The program's published acceptance rate, with the sentence it came from, or "Not published". Looked up in the
 * background once the student turns lookups on. Never a personal chance.
 */
function RateCard({ capture: c, setData }) {
  const a = c.acceptance || { status: "unknown" };
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState(null);
  const started = useRef(null);
  const setAcceptance = (acceptance) => setData((d) => ({ ...d, acceptance }));

  const run = async (again = false) => {
    setLooking(true);
    setError(null);
    try {
      const r = await api.post(`/api/captures/${c.id}/rate`, { requestId: uuid(), confirmed: true, again });
      setAcceptance(r.acceptance);
    } catch (e) {
      setError(e);
    } finally {
      setLooking(false);
    }
  };
  const turnOn = async () => {
    setLooking(true);
    try {
      await api.patch("/api/profile", { settings: { rateLookups: true } });
      await refreshSession();
      setAcceptance({ ...a, lookups: true });
      toast("Sparrow will look up acceptance rates for programs you save.", "ok");
      await run();
    } catch (e) {
      setError(e);
      setLooking(false);
    }
  };

  // Lookups on and nothing known yet: look it up in the background, once per visit.
  useEffect(() => {
    if (started.current === c.id || !a.lookups || a.status !== "unknown" || a.looking) return;
    started.current = c.id;
    run();
  }, [c.id, a.lookups, a.status, a.looking]);
  // Already being looked up (from the extension or another tab): check back until it's done.
  useEffect(() => {
    if (!a.looking) return;
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      const next = await api.get(`/api/captures/${c.id}`).catch(() => null);
      if (next?.acceptance && (!next.acceptance.looking || tries > 20)) {
        setAcceptance(next.acceptance);
        clearInterval(timer);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [c.id, a.looking]);

  const busy = looking || a.looking;
  const sourceHost = hostOf(a.sourceUrl);
  const elsewhere = a.status === "found" && sourceHost && sourceHost !== hostOf(c.url);
  const label = selectivity(a.percent);
  return (
    <section class="glass glass--pad stack rate-card" aria-labelledby="rate-title" aria-busy={busy ? "true" : "false"}>
      <p class="kicker" id="rate-title">
        Acceptance rate
      </p>
      {busy && a.status === "unknown" ? (
        <div class="stack stack--sm" role="status">
          <p class="rate-card__value rate-card__value--soft">Looking it up…</p>
          <div class="rate-card__scan" aria-hidden="true" />
          <p class="small muted">Searching for a rate the program publishes. Usually under a minute; you can leave this page.</p>
        </div>
      ) : a.status === "found" ? (
        <>
          <p class="rate-card__value">{a.text}</p>
          <p class="small">
            {[label, a.detail, a.year ? `as of ${a.year}` : null].filter(Boolean).join(" · ")}
          </p>
          <blockquote class="rate-card__quote">“{a.quote}”</blockquote>
          <p class="tiny muted">
            From <ExternalLink href={a.sourceUrl}>{sourceHost || "the source"}</ExternalLink>
            {a.checkedAt ? ` · checked ${timeAgo(a.checkedAt)}` : ""}
            {elsewhere ? ". Not the program's own site, so check it there too." : "."}
          </p>
        </>
      ) : a.status === "not_published" ? (
        <>
          <p class="rate-card__value rate-card__value--soft">Not published</p>
          <p class="small muted">Sparrow couldn't find an acceptance rate that this program publishes. Many don't share one.</p>
          {a.lookups && (
            <button type="button" class="link-btn" disabled={busy} onClick={() => run(true)}>
              {busy ? "Looking again…" : "Look again"}
            </button>
          )}
        </>
      ) : a.lookups ? (
        <>
          <p class="rate-card__value rate-card__value--soft">Not looked up yet</p>
          <Button size="sm" variant="secondary" icon="search" loading={busy} onClick={() => run()}>
            Look it up
          </Button>
        </>
      ) : (
        <>
          <p class="small">Sparrow can look up whether this program publishes an acceptance rate, and show the sentence it comes from.</p>
          <Button size="sm" variant="secondary" icon="search" loading={busy} onClick={turnOn}>
            Look up acceptance rates
          </Button>
          <p class="tiny muted">For each program you save: one publik web search and a short read, from your AI allowance. Turn it off any time in Settings.</p>
        </>
      )}
      <AiError error={error} />
      {a.reportedAccepted > 0 && (
        <p class="small rate-card__reported">
          <Icon name="party" /> {plural(a.reportedAccepted, "Sparrow student")} reported getting in.
        </p>
      )}
      {a.status === "found" && <p class="tiny muted">The share of all applicants who got in, not your personal chances.</p>}
    </section>
  );
}

// ---------- did you hear back? ----------

const RESULTS = [
  { id: "accepted", label: "Got in", icon: "party" },
  { id: "waitlisted", label: "Waitlisted", icon: "clock" },
  { id: "not_accepted", label: "Not this time", icon: "x" },
  { id: "withdrew", label: "I withdrew", icon: "arrow-left" },
];
const resultLabel = (id) => RESULTS.find((r) => r.id === id)?.label || "";

function Outcome({ capture: c, onPatch }) {
  const [adding, setAdding] = useState(false);
  const passed = c.deadline && parseDay(c.deadline) < new Date().setHours(0, 0, 0, 0);
  if (!c.result && c.status !== "submitted" && c.status !== "accepted" && !passed) return null;
  const addToActivities = async () => {
    setAdding(true);
    try {
      const r = await api.post(`/api/captures/${c.id}/activity`, {});
      toast(r.created ? "Added to your activities. Fill in what you did there." : "It's already in your activities.", "ok");
      navigate("/app/activities");
    } catch (e) {
      toast(e.message, "bad");
      setAdding(false);
    }
  };
  return (
    <section class="glass glass--pad stack outcome" aria-labelledby="outcome-title">
      <h2 id="outcome-title" class="h-sub">
        {c.result ? "Your result" : "Did you hear back?"}
      </h2>
      {c.result === "accepted" && <p class="outcome__cheer">Congratulations! 🎉</p>}
      <div class="chips" role="group" aria-label="Result">
        {RESULTS.map((r) => (
          <Chip key={r.id} size="sm" icon={r.icon} selected={c.result === r.id} onClick={() => onPatch({ result: c.result === r.id ? null : r.id })}>
            {r.label}
          </Chip>
        ))}
      </div>
      {c.result === "accepted" && (
        <Button size="sm" variant="secondary" icon="list-ordered" loading={adding} onClick={addToActivities}>
          Add to my activities
        </Button>
      )}
      <p class="tiny muted">Results are counted together, never by name, so other students can see which programs Sparrow students get into.</p>
    </section>
  );
}

// ---------- recommenders ----------

const ROLES = [
  { id: "teacher", label: "Teacher" },
  { id: "counselor", label: "Counselor" },
  { id: "coach", label: "Coach" },
  { id: "mentor", label: "Mentor" },
  { id: "employer", label: "Employer" },
  { id: "other", label: "Someone else" },
];
const REC_STATUS = [
  { id: "to_ask", label: "To ask" },
  { id: "asked", label: "Asked" },
  { id: "confirmed", label: "Said yes" },
  { id: "submitted", label: "Letter sent" },
];

/** A short request the student sends from their own email. Sparrow never contacts recommenders. */
function askMail(c, r) {
  const first = (session.value?.user?.name || "").split(" ")[0];
  const due = r.due || c.deadline;
  const body = [
    `Hi ${r.name},`,
    "",
    `I'm applying to ${c.title}${c.organization ? ` (${c.organization})` : ""} and would be grateful if you could write me a recommendation.`,
    due ? `It's due ${dayLabel(due, { year: true })}.` : "",
    `Here's the program's page: ${c.url}`,
    "",
    "I'm happy to send anything that would help, like my resume or a few notes on what I've worked on.",
    "",
    "Thank you!",
    first,
  ]
    .filter((l, i, all) => l !== "" || all[i - 1] !== "")
    .join("\n");
  return `mailto:${encodeURIComponent(r.email || "")}?subject=${encodeURIComponent(`Recommendation for ${c.title}`)}&body=${encodeURIComponent(body)}`;
}

function Recommenders({ capture: c, setData }) {
  const list = c.recommenders || [];
  const [form, setForm] = useState(null);
  const update = (r) => setData((d) => ({ ...d, recommenders: d.recommenders.map((x) => (x.id === r.id ? r : x)) }));
  const save = async (e) => {
    e.preventDefault();
    try {
      const body = { name: form.name.trim(), role: form.role, email: form.email.trim() || null, due: form.due || null };
      if (form.id) update(await api.patch(`/api/recommenders/${form.id}`, body));
      else {
        const r = await api.post(`/api/captures/${c.id}/recommenders`, body);
        setData((d) => ({ ...d, recommenders: [...(d.recommenders || []), r] }));
      }
      setForm(null);
    } catch (err) {
      toast(err.message, "bad");
    }
  };
  const setStatus = async (r, status) => {
    try {
      update(await api.patch(`/api/recommenders/${r.id}`, { status }));
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  const remove = async (r) => {
    try {
      await api.del(`/api/recommenders/${r.id}`);
      setData((d) => ({ ...d, recommenders: d.recommenders.filter((x) => x.id !== r.id) }));
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  return (
    <section class="stack stack--lg" aria-labelledby="recs-title">
      <div class="section-head">
        <div class="stack stack--sm">
          <h2 id="recs-title">Recommendations</h2>
          <p class="muted small">{list.length ? `${list.filter((r) => r.status === "submitted").length} of ${list.length} letters sent` : "Who's writing you a letter, if the application asks for one."}</p>
        </div>
        {list.length < 6 && !form && (
          <Button variant="ghost" size="sm" icon="user-plus" onClick={() => setForm({ name: "", role: "teacher", email: "", due: c.deadline || "" })}>
            Add someone
          </Button>
        )}
      </div>
      {form && (
        <form class="glass glass--pad stack" onSubmit={save}>
          <div class="rec-form">
            <TextField label="Name" value={form.name} onInput={(name) => setForm({ ...form, name })} max={80} required />
            <SelectField label="Who they are" value={form.role} onChange={(role) => setForm({ ...form, role: role || "other" })} options={ROLES} />
            <TextField label="Email (optional)" type="email" value={form.email} onInput={(email) => setForm({ ...form, email })} max={200} />
            <TextField label="Letter due" type="date" value={form.due} onInput={(due) => setForm({ ...form, due })} />
          </div>
          <p class="tiny muted">Sparrow never emails them. You'll get a ready-to-send note to send yourself, and a reminder before the letter's due.</p>
          <div class="row row--end">
            <Button variant="quiet" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!form.name.trim()}>
              Save
            </Button>
          </div>
        </form>
      )}
      {list.length > 0 && (
        <ul class="list-reset stack">
          {list.map((r) => (
            <li key={r.id} class="rec glass">
              <div class="rec__who">
                <strong>{r.name}</strong>
                <span class="small muted">
                  {[ROLES.find((x) => x.id === r.role)?.label, r.due && `due ${dayLabel(r.due)}`, r.askedOn && `asked ${dayLabel(r.askedOn)}`].filter(Boolean).join(" · ")}
                </span>
              </div>
              <label class="pill-select" data-active={r.status !== "to_ask" ? "true" : "false"}>
                <span class="visually-hidden">Status for {r.name}</span>
                <select value={r.status} onChange={(e) => setStatus(r, e.currentTarget.value)}>
                  {REC_STATUS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" />
              </label>
              <div class="row rec__tools">
                {r.status === "to_ask" && (
                  <a class="btn btn--quiet btn--sm" href={askMail(c, r)} data-native onClick={() => setTimeout(() => setStatus(r, "asked"), 400)}>
                    <Icon name="mail" /> Write the ask
                  </a>
                )}
                <IconButton icon="pencil" label={`Edit ${r.name}`} class="icon-btn--plain" onClick={() => setForm({ id: r.id, name: r.name, role: r.role, email: r.email || "", due: r.due || "" })} />
                <IconButton icon="trash" label={`Remove ${r.name}`} class="icon-btn--plain" onClick={() => remove(r)} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- send to a friend ----------

function ShareCard({ capture: c, setData }) {
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try {
      const next = c.share ? c : await api.post(`/api/captures/${c.id}/share`, {});
      setData(next);
      const url = next.share.url;
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: c.title, text: `Thought you'd like this: ${c.title}`, url }).catch(() => {});
      } else if (await copyText(url)) toast("Link copied. Send it to a friend.", "ok");
      else toast(url, "info", 8000);
    } catch (e) {
      toast(e.message, "bad");
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    try {
      setData(await api.del(`/api/captures/${c.id}/share`));
      toast("That link no longer works.");
    } catch (e) {
      toast(e.message, "bad");
    }
  };
  return (
    <section class="glass glass--pad stack stack--sm" aria-labelledby="share-title">
      <h2 id="share-title" class="h-sub">
        Send to a friend
      </h2>
      <p class="small muted">A link to this program's details. Your notes, answers and checklist stay private.</p>
      <div class="row">
        <Button size="sm" variant="secondary" icon={c.share ? "copy" : "share"} loading={busy} onClick={share}>
          {c.share ? "Copy the link" : "Get a link"}
        </Button>
        {c.share && (
          <button type="button" class="link-btn small" onClick={stop}>
            Stop sharing
          </button>
        )}
      </div>
      {c.share && (c.share.opens > 0 || c.share.saves > 0) && (
        <p class="tiny muted">
          Opened {plural(c.share.opens, "time")} · saved by {plural(c.share.saves, "friend")}
        </p>
      )}
    </section>
  );
}

// ---------- the official page changed ----------

function PageChanged({ capture: c, setData }) {
  if (!c.pageChange) return null;
  const { added, removed, changedAt } = c.pageChange;
  const seen = async () => {
    setData((d) => ({ ...d, pageChange: null, pageChangedAt: null }));
    await api.post(`/api/captures/${c.id}/seen-change`, {}).catch(() => {});
  };
  return (
    <Notice tone="warn" icon="bell">
      <div class="stack stack--sm" style={{ width: "100%" }}>
        <strong>The official page changed {changedAt ? timeAgo(changedAt) : "recently"}.</strong>
        {added.length > 0 && <span class="small">New dates on the page: {added.slice(0, 4).map((d) => dayLabel(d, { year: true })).join(", ")}.</span>}
        {removed.length > 0 && <span class="small">No longer on the page: {removed.slice(0, 4).map((d) => dayLabel(d, { year: true })).join(", ")}.</span>}
        <span class="small">Check the deadline and steps before you apply.</span>
        <div class="row">
          <Button size="sm" variant="secondary" href={c.url} iconRight="arrow-up-right">
            Open the page
          </Button>
          <button type="button" class="link-btn small" onClick={seen}>
            Got it
          </button>
        </div>
      </div>
    </Notice>
  );
}

// ---------- reminders, introduced once ----------

function RemindersIntro() {
  const settings = session.value?.profile?.settings || {};
  const [hidden, setHidden] = useState(settings.remindersIntro === true);
  if (hidden) return null;
  const dismiss = async () => {
    setHidden(true);
    await api.patch("/api/profile", { settings: { remindersIntro: true } }).catch(() => {});
  };
  return (
    <Notice icon="bell">
      <div class="row row--between" style={{ width: "100%" }}>
        <span>
          {settings.emailReminders === false
            ? "Want a nudge before deadlines? Turn on email reminders, or sync your list to your calendar."
            : `Sparrow emails you before each deadline, and a summary on Sundays. You can also sync everything to Google or Apple Calendar.`}
        </span>
        <span class="row">
          <a class="btn btn--secondary btn--sm" href="/app/settings#reminders" onClick={dismiss}>
            Set up
          </a>
          <button type="button" class="link-btn small" onClick={dismiss}>
            Got it
          </button>
        </span>
      </div>
    </Notice>
  );
}
