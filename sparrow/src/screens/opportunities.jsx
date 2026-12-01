// Saved opportunities: the list (with paste-a-link), and one opportunity's page with its deadline,
// checklist and questions, where answers are drafted from the student's own answer bank.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, uuid } from "../lib/api.js";
import { STATUSES, KIND_LABELS, copyText, googleCalendarUrl, lengthLabel, statusLabel, statusTone } from "../lib/capture.js";
import { dayLabel, parseDay, plural, relativeDay, timeAgo } from "../lib/format.js";
import { useApi, useAutosave, useTitle } from "../lib/hooks.js";
import { navigate } from "../lib/router.js";
import { confirmAction, session, toast } from "../lib/store.js";
import { AiConsent, AiError } from "../ui/ai.jsx";
import { Bird } from "../ui/demo.jsx";
import { Icon } from "../ui/icons.jsx";
import { Button, Empty, ExternalLink, IconButton, Notice, Segmented, Sheet, Skeleton, Tag } from "../ui/kit.jsx";
import { VideoSheet, isVideoLink } from "./video.jsx";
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
                : "Find something worth doing, then press Ctrl + Shift on its page."}
          </p>
        </div>
      </header>

      {!connections.loading && !connected && <ConnectBanner />}

      <div class="add-row">
        <AddLink key={shared || "add"} initial={shared || ""} onAdded={reload} onVideo={(url) => setVideo({ open: true, url })} />
        <Button variant="secondary" size="lg" icon="video" onClick={() => setVideo({ open: true, url: "" })}>
          From a video
        </Button>
      </div>
      <VideoSheet open={video.open} initialUrl={video.url} onClose={() => setVideo({ open: false, url: "" })} onAdded={reload} />

      {error && <Notice tone="bad">{error.message}</Notice>}

      {loading ? (
        <Skeleton height={96} count={3} />
      ) : items.length === 0 ? (
        <Empty icon="bookmark" title="Nothing saved yet">
          Open any program, competition or scholarship page and press <kbd>Ctrl</kbd> + <kbd>Shift</kbd>. Or paste its link above.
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
            <a class="btn btn--quiet btn--sm" href="/api/calendar.ics" download data-native>
              <Icon name="calendar" /> Export deadlines
            </a>
          </div>
          {shown.length ? (
            <ul class="list-reset opp-list stagger">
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
    </div>
  );
}

function ConnectBanner() {
  return (
    <section class="night connect-banner reveal" aria-label="Save opportunities from any page">
      <div class="stack">
        <h2>Save opportunities from any page</h2>
        <p class="muted">
          Add Sparrow to Chrome, then press <kbd class="kbd--dark">Ctrl</kbd> + <kbd class="kbd--dark">Shift</kbd> on any program, competition or scholarship page. Sparrow saves it here with its deadline and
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
          {c.status !== "saved" && (
            <li>
              <Tag tone={statusTone(c.status)}>{statusLabel(c.status)}</Tag>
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

      <ReadNotice capture={c} onRead={(next) => setData(next)} />

      <div class="detail-grid">
        <div class="stack stack--xl">
          <Questions capture={c} setData={setData} onDraft={setDraftFor} />
          <Checklist capture={c} setData={setData} />
        </div>
        <aside class="stack stack--lg">
          <DeadlineCard capture={c} onPatch={patch} />
          <Details capture={c} />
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
