// The answer bank: answer the questions applications keep asking once, in your own words.
// Sparrow drafts every new application's answers from these.
import { useState } from "preact/hooks";
import { ANSWER_CATEGORIES, STARTER_PROMPTS } from "../../../shared/answers.mjs";
import { api } from "../lib/api.js";
import { wordCount } from "../lib/capture.js";
import { normalize, plural, timeAgo } from "../lib/format.js";
import { useApi, useTitle } from "../lib/hooks.js";
import { confirmAction, toast } from "../lib/store.js";
import { Icon } from "../ui/icons.jsx";
import { ResumeSheet } from "./resume.jsx";
import { Coach } from "./coach.jsx";
import { Button, Empty, Notice, Segmented, SelectField, Sheet, Skeleton, Tag, TextField } from "../ui/kit.jsx";

const categoryLabel = (id) => ANSWER_CATEGORIES.find((c) => c.id === id)?.label || "Other";

export function Answers() {
  useTitle("Answer bank");
  const { data, error, loading, setData, reload } = useApi("/api/answers");
  const [resume, setResume] = useState(false);
  const [editing, setEditing] = useState(null); // null, or an answer (new ones have no id)
  const items = data?.items || [];
  const answered = new Set(items.map((a) => normalize(a.title)));
  const starters = STARTER_PROMPTS.filter((p) => !answered.has(normalize(p.title)));
  const groups = ANSWER_CATEGORIES.map((c) => ({ ...c, items: items.filter((a) => a.category === c.id) })).filter((g) => g.items.length);

  const saved = (a, isNew) => {
    setData((d) => ({ items: isNew ? [a, ...(d?.items || [])] : (d?.items || []).map((x) => (x.id === a.id ? a : x)) }));
    setEditing(null);
  };
  const removed = (id) => {
    setData((d) => ({ items: (d?.items || []).filter((x) => x.id !== id) }));
    setEditing(null);
  };

  return (
    <div class="stack stack--xl">
      <header class="page-head reveal">
        <div class="stack">
          <p class="kicker">Answer bank</p>
          <h1 tabIndex={-1}>Your answers, in your words</h1>
          <p class="lead">Most applications ask the same few questions. Answer them once here, and Sparrow drafts each new application from them.</p>
        </div>
        <div class="row">
          <Button variant="secondary" icon="file-text" onClick={() => setResume(true)}>
            Import resume
          </Button>
          <Button icon="plus" onClick={() => setEditing({ category: "other", title: "", body: "" })}>
            New answer
          </Button>
        </div>
      </header>

      {error && <Notice tone="bad">{error.message}</Notice>}

      {starters.length > 0 && !loading && (
        <section class="stack" aria-labelledby="starters-title">
          <div class="stack stack--sm">
            <h2 id="starters-title" class="h-sub">
              {items.length ? "Questions you haven't answered yet" : "Start with the common ones"}
            </h2>
            <p class="muted small">{plural(starters.length, "question")} that come up in most applications.</p>
          </div>
          <ul class="list-reset starter-grid stagger">
            {starters.map((p) => (
              <li key={p.title}>
                <button type="button" class="starter glass glass--interactive" onClick={() => setEditing({ category: p.category, title: p.title, body: "", hint: p.hint, mode: "ai" })}>
                  <span class="starter__cat">{categoryLabel(p.category)}</span>
                  <strong>{p.title}</strong>
                  <span class="muted small">{p.hint}</span>
                  <span class="starter__go">
                    Answer with AI or yourself <Icon name="arrow-right" size={15} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {loading ? (
        <Skeleton height={110} count={3} />
      ) : items.length === 0 ? (
        <Empty icon="message" title="No answers yet">
          Pick one of the common questions above. A few honest paragraphs are plenty; you can always edit them later.
        </Empty>
      ) : (
        groups.map((g) => (
          <section key={g.id} class="stack" aria-labelledby={`cat-${g.id}`}>
            <h2 id={`cat-${g.id}`} class="h-sub">
              {g.label}
            </h2>
            <ul class="list-reset answer-grid stagger">
              {g.items.map((a) => (
                <li key={a.id}>
                  <article class="answer glass glass--interactive">
                    <h3>
                      <button type="button" class="stretched answer__open" onClick={() => setEditing(a)}>
                        {a.title}
                      </button>
                    </h3>
                    <p class="answer__body">{a.body || <span class="muted">No text yet.</span>}</p>
                    <div class="row answer__meta">
                      <span class="counter">{plural(wordCount(a.body), "word")}</span>
                      {a.uses > 0 && <Tag icon="sparkles">Used in {plural(a.uses, "draft")}</Tag>}
                      <span class="tiny muted">{timeAgo(a.updatedAt)}</span>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <ResumeSheet open={resume} onClose={() => setResume(false)} onAdded={reload} />
      <AnswerSheet answer={editing} onClose={() => setEditing(null)} onSaved={saved} onRemoved={removed} />
    </div>
  );
}

function AnswerSheet({ answer, onClose, onSaved, onRemoved }) {
  const open = !!answer;
  return (
    <Sheet open={open} onClose={onClose} title={answer?.id ? "Edit answer" : "New answer"} wide>
      {open && <AnswerForm key={answer.id || answer.title || "new"} answer={answer} onClose={onClose} onSaved={onSaved} onRemoved={onRemoved} />}
    </Sheet>
  );
}

function AnswerForm({ answer, onClose, onSaved, onRemoved }) {
  const [category, setCategory] = useState(answer.category || "other");
  const [title, setTitle] = useState(answer.title || "");
  const [body, setBody] = useState(answer.body || "");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(answer.mode || "self");
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const next = answer.id
        ? await api.patch(`/api/answers/${answer.id}`, { category, title, body })
        : await api.post("/api/answers", { category, title, body });
      toast(answer.id ? "Saved." : "Added to your answer bank.", "ok");
      onSaved(next, !answer.id);
    } catch (err) {
      toast(err.message, "bad");
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirmAction({ title: "Delete this answer?", body: "Drafts you already made from it stay as they are.", confirmLabel: "Delete", tone: "danger" }))) return;
    await api.del(`/api/answers/${answer.id}`).catch(() => {});
    onRemoved(answer.id);
  };
  return (
    <form class="stack stack--lg" onSubmit={save}>
      {answer.hint && <p class="muted">{answer.hint}</p>}
      <div class="answer-form__row">
        <TextField label="Question or topic" value={title} onInput={setTitle} max={200} required placeholder="Why are you interested in computer science?" />
        <SelectField label="Kind" value={category} onChange={(v) => setCategory(v || "other")} options={ANSWER_CATEGORIES} />
      </div>
      <Segmented
        label="How to write it"
        value={mode}
        onChange={setMode}
        options={[
          { id: "self", label: "Write it myself" },
          { id: "ai", label: "Write with AI" },
        ]}
      />
      {mode === "ai" && (
        <Coach
          question={title}
          hint={answer.hint}
          draft={body}
          onUseDraft={(text) => {
            setBody(text);
            setMode("self");
            toast("Draft added below. Edit it, then save.", "ok");
          }}
        />
      )}
      <div class="field" hidden={mode === "ai"}>
        <div class="field__row">
          <label class="field__label" for="answer-body">
            Your answer
          </label>
          <span class="counter">{plural(wordCount(body), "word")}</span>
        </div>
        <textarea id="answer-body" class="textarea" rows={12} value={body} onInput={(e) => setBody(e.currentTarget.value)} maxLength={12000} placeholder="Write it the way you'd say it. Specific moments and details make the best drafts later." />
      </div>
      <div class="row row--between">
        {answer.id ? (
          <Button variant="quiet" icon="trash" onClick={remove}>
            Delete
          </Button>
        ) : (
          <span />
        )}
        <div class="row">
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!title.trim()}>
            Save
          </Button>
        </div>
      </div>
    </form>
  );
}
