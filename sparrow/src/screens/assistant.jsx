// "Ask Sparrow": chat with Sparrow's AI. Type or talk, attach files (read on this device; only their text is sent),
// paste links or a shared Google Sheet. Sparrow suggests opportunities and answer-bank entries; nothing is saved
// until the student presses Save on it.
import { useEffect, useRef, useState } from "preact/hooks";
import { api, uuid } from "../lib/api.js";
import { useTitle } from "../lib/hooks.js";
import { readResume } from "../lib/resume.js";
import { session } from "../lib/store.js";
import { AiConsent, AiError, useWallet } from "../ui/ai.jsx";
import { Icon } from "../ui/icons.jsx";
import { Button } from "../ui/kit.jsx";

const STORE = "sparrow.chat";
const MAX_FILES = 4;
const LAST_MESSAGE = 30_000;
const STARTERS = [
  "Here's my resume. Pull out my activities and awards for my answer bank.",
  "Find summer research programs that fit my interests.",
  "Go through this page and save the opportunities on it: ",
  "What should I work on first from what I've saved?",
];

const Recognition = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

function load() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) || "null");
    if (saved?.email === session.value?.user?.email && Array.isArray(saved.items)) return saved.items;
  } catch {}
  return [];
}

// The conversation and the request in flight live here, outside the screen, so going to another page while Sparrow
// is thinking doesn't lose the reply: it lands here and shows when the student comes back. A reload or closed tab
// does lose it (nothing is kept on the server), so a conversation that ends on an unanswered message says so.
let thread = null; // { email, items, busy, failed: { error, text, files } | null, lost }
const watchers = new Set();
const warnOnLeave = (e) => (e.preventDefault(), (e.returnValue = ""));

function getThread() {
  const email = session.value?.user?.email;
  if (!thread || thread.email !== email) {
    const items = load();
    thread = { email, items, busy: false, failed: null, lost: items.at(-1)?.role === "user" };
  }
  return thread;
}

function setThread(change) {
  const was = thread.busy;
  thread = { ...thread, ...change };
  try {
    sessionStorage.setItem(STORE, JSON.stringify({ email: thread.email, items: thread.items.slice(-40) }));
  } catch {}
  if (thread.busy !== was) (thread.busy ? addEventListener : removeEventListener)("beforeunload", warnOnLeave);
  for (const fn of watchers) fn(thread);
}

async function readFile(file) {
  const name = file.name.toLowerCase();
  if (/\.(csv|tsv|txt|md|json)$/.test(name) || file.type.startsWith("text/")) {
    if (file.size > 2 * 1024 * 1024) throw new Error("That file is over 2 MB.");
    const text = (await file.text()).trim();
    if (!text) throw new Error("That file is empty.");
    return text.slice(0, 40_000);
  }
  return readResume(file); // PDF or Word, read in this browser
}

/** Ask Sparrow is only open with a publik plan (or the person's own publik key); everyone else sees why, and how to get one. */
export function Assistant() {
  useTitle("Ask Sparrow");
  const demo = !!session.value?.demo;
  const wallet = useWallet(!demo);
  const [needsPlan, setNeedsPlan] = useState(null); // a refusal from the server: { topUpUrl }
  if (demo) return <Chat />;
  if (!wallet)
    return (
      <section class="assistant">
        <p class="bubble bubble--assistant bubble--busy" role="status">
          <Icon name="loader" class="spin" size={16} /> Checking your publik plan…
        </p>
      </section>
    );
  if (needsPlan || (wallet.reachable && !wallet.hasPlan && !wallet.usingOwnKey)) return <NeedsPlan topUpUrl={needsPlan?.topUpUrl || wallet.topUpUrl} />;
  return <Chat onNeedsPlan={setNeedsPlan} />;
}

function NeedsPlan({ topUpUrl }) {
  return (
    <section class="assistant">
      <div class="assistant__locked glass">
        <span class="assistant__lock" aria-hidden="true">
          <Icon name="lock" />
        </span>
        <p class="kicker">Ask Sparrow</p>
        <h1 tabIndex={-1}>
          Ask Sparrow needs a <span class="hl">publik plan</span>
        </h1>
        <p class="lead">
          Ask Sparrow's AI runs on your publik account, and your publik account doesn't have a plan yet. Get a plan on publik, or add your own publik key, and this page opens.
        </p>
        <p class="small">Everything else in Sparrow works without a plan: saving opportunities, planning them and your answer bank.</p>
        <div class="assistant__actions">
          {topUpUrl && (
            <Button href={topUpUrl} icon="external">
              Get a plan on publik
            </Button>
          )}
          <Button href="/app/settings#ai" variant="secondary" icon="key">
            Use my own key
          </Button>
        </div>
      </div>
    </section>
  );
}

function Chat({ onNeedsPlan }) {
  const [t, setT] = useState(getThread);
  const { items, busy, failed, lost } = t; // items: { role, content, files?, result? }
  const setItems = (change) => setThread({ items: typeof change === "function" ? change(thread.items) : change, lost: false });
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState([]); // { name, text }
  const [fileError, setFileError] = useState("");
  const [consent, setConsent] = useState(() => sessionStorage.getItem(STORE + ".consent") === "1");
  const [error, setError] = useState(null);
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(() => localStorage.getItem(STORE + ".speak") === "1");
  const recognizer = useRef(null);
  const end = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    watchers.add(setT);
    setT(thread);
    return () => watchers.delete(setT);
  }, []);
  // A request that failed while the student was on another page: give back their message, files and the error.
  useEffect(() => {
    if (!failed) return;
    setDraft(failed.text);
    setFiles(failed.files);
    setError(failed.error);
    setThread({ failed: null });
  }, [failed]);
  useEffect(() => end.current?.scrollIntoView({ block: "end", behavior: "smooth" }), [items, busy]);
  useEffect(() => sessionStorage.setItem(STORE + ".consent", consent ? "1" : "0"), [consent]);
  useEffect(() => localStorage.setItem(STORE + ".speak", speak ? "1" : "0"), [speak]);
  useEffect(() => () => (recognizer.current?.abort(), window.speechSynthesis?.cancel()), []);

  const attach = async (list) => {
    setFileError("");
    for (const file of [...list].slice(0, MAX_FILES - files.length)) {
      try {
        const text = await readFile(file);
        setFiles((f) => [...f, { name: file.name, text }]);
      } catch (e) {
        setFileError(`${file.name}: ${e.message}`);
      }
    }
  };

  const talk = () => {
    if (!Recognition) return;
    if (listening) return recognizer.current?.stop();
    const r = new Recognition();
    r.lang = navigator.language || "en-US";
    r.interimResults = true;
    r.continuous = true;
    const start = draft ? draft.replace(/\s*$/, " ") : "";
    r.onresult = (e) => {
      let text = "";
      for (const result of e.results) text += result[0].transcript;
      setDraft(start + text.trim());
    };
    r.onend = () => setListening(false);
    r.onerror = (e) => {
      setListening(false);
      if (e.error === "not-allowed") setFileError("Allow the microphone for sparrow.college in your browser to talk to Sparrow.");
    };
    recognizer.current = r;
    window.speechSynthesis?.cancel();
    r.start();
    setListening(true);
  };

  const say = (text) => {
    if (!speak || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text.slice(0, 1200)));
  };

  const send = async (text = draft) => {
    text = text.trim();
    if ((!text && !files.length) || busy) return;
    if (!consent) return setError({ message: "Check the box below to send your message to AI." });
    if (text.length > LAST_MESSAGE)
      return setError({ message: `That's ${text.length.toLocaleString()} characters; one message can be up to ${LAST_MESSAGE.toLocaleString()}. Send it in two parts, or save it as a .txt file and attach it.` });
    recognizer.current?.stop();
    const content = text || "Here are my files.";
    const base = thread.items;
    const next = [...base, { role: "user", content, files: files.map((f) => f.name) }];
    setThread({ items: next, busy: true, failed: null, lost: false });
    setError(null);
    const sentFiles = files;
    setDraft("");
    setFiles([]);
    if (input.current) input.current.style.height = ""; // back to one line after a long paste
    try {
      const r = await api.post("/api/assistant", {
        // A long paste (a list of programs, or research done elsewhere) goes whole in the newest message; older ones are shortened.
        messages: next.slice(-20).map((m, i, all) => ({ role: m.role, content: m.content.slice(0, i === all.length - 1 ? LAST_MESSAGE : 6000) })),
        files: sentFiles,
        requestId: uuid(),
        confirmed: true,
      });
      setThread({ items: [...thread.items, { role: "assistant", content: r.reply, result: r }], busy: false });
      if (watchers.size) say(r.reply);
    } catch (e) {
      // Keep the message and files, so nothing is lost (handed back by the effect above, now or on return).
      setThread({ items: base, busy: false, failed: { error: e, text, files: sentFiles } });
      if (e.code === "needs_plan" && onNeedsPlan) onNeedsPlan({ topUpUrl: e.topUpUrl });
    } finally {
      input.current?.focus();
    }
  };

  // The last message never got its reply (the page was reloaded or closed while Sparrow was thinking).
  const retryLost = () => {
    const last = items.at(-1);
    setThread({ items: items.slice(0, -1), lost: false });
    setDraft(last.content);
    input.current?.focus();
  };

  const update = (index, change) => setItems((list) => list.map((m, i) => (i === index ? { ...m, result: change(m.result) } : m)));

  return (
    <section class="assistant">
      <header class="assistant__head">
        <div>
          <p class="kicker">Ask Sparrow</p>
          <h1 tabIndex={-1}>
            Talk it <span class="hl">through</span>
          </h1>
        </div>
        <div class="assistant__tools">
          {"speechSynthesis" in window && (
            <button type="button" class="chip" aria-pressed={speak} onClick={() => setSpeak(!speak)}>
              <Icon name="music" size={15} /> Read replies aloud
            </button>
          )}
          {items.length > 0 && (
            <button type="button" class="chip" disabled={busy} onClick={() => (setItems([]), setError(null))}>
              <Icon name="refresh" size={15} /> New chat
            </button>
          )}
        </div>
      </header>

      <div class="assistant__log" aria-live="polite">
        {!items.length && (
          <div class="assistant__empty glass">
            <p class="lead">
              Tell Sparrow about yourself, drop in your resume, paste links or a shared Google Sheet, or ask it to find opportunities. It suggests what to save, and you choose.
            </p>
            <div class="assistant__starters">
              {STARTERS.map((s) => (
                <button key={s} type="button" class="chip" onClick={() => (setDraft(s), input.current?.focus())}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {items.map((m, i) => (
          <Bubble key={i} message={m} onChange={(change) => update(i, change)} onSearch={i === items.length - 1 && !busy ? (q) => send(`Search the web for: ${q}`) : null} />
        ))}
        {busy && (
          <div class="bubble bubble--assistant bubble--busy" role="status">
            <Icon name="loader" class="spin" size={16} /> Sparrow is thinking… You can go to other pages; the reply will be here when you come back.
          </div>
        )}
        {lost && !busy && (
          <div class="bubble bubble--assistant" role="status">
            <p>Sparrow's reply to this didn't arrive: the page was reloaded or closed before it finished. It may still have used part of your publik allowance.</p>
            <Button variant="secondary" icon="refresh" onClick={retryLost}>
              Put it back in the box
            </Button>
          </div>
        )}
        <div ref={end} />
      </div>

      <form
        class="composer glass"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          attach(e.dataTransfer.files);
        }}
      >
        <AiError error={error} />
        {fileError && <p class="composer__note small">{fileError}</p>}
        {files.length > 0 && (
          <ul class="composer__files">
            {files.map((f) => (
              <li key={f.name} class="chip">
                <Icon name="file-text" size={14} /> {f.name}
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((list) => list.filter((x) => x !== f))}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div class="composer__row">
          <label class="icon-btn" title="Attach a PDF, Word, text or CSV file">
            <Icon name="upload" />
            <span class="visually-hidden">Attach files</span>
            <input
              type="file"
              id="assistant-file"
              class="visually-hidden"
              multiple
              accept=".pdf,.docx,.txt,.md,.csv,.tsv,.json,text/*,application/pdf"
              onChange={(e) => (attach(e.currentTarget.files), (e.currentTarget.value = ""))}
            />
          </label>
          <textarea
            ref={input}
            id="assistant-input"
            class="textarea composer__input"
            rows={1}
            placeholder={listening ? "Listening… talk, then press the mic to stop" : "Message Sparrow, or paste a link"}
            value={draft}
            onInput={(e) => {
              setDraft(e.currentTarget.value);
              e.currentTarget.style.height = "auto";
              e.currentTarget.style.height = Math.min(220, e.currentTarget.scrollHeight + 2) + "px";
              e.currentTarget.style.overflowY = e.currentTarget.scrollHeight > 220 ? "auto" : "hidden";
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            aria-label="Message Sparrow"
          />
          {Recognition && (
            <button type="button" class={`icon-btn ${listening ? "is-live" : ""}`} onClick={talk} aria-pressed={listening} title={listening ? "Stop listening" : "Talk"}>
              <Icon name={listening ? "x" : "mic"} />
              <span class="visually-hidden">{listening ? "Stop listening" : "Talk to Sparrow"}</span>
            </button>
          )}
          <Button type="submit" icon="send" loading={busy} disabled={busy || (!draft.trim() && !files.length)}>
            Send
          </Button>
        </div>
        <AiConsent checked={consent} onChange={setConsent} what="your messages, attached file text and the pages you link" compact />
        {Recognition && <p class="composer__note small">Talking uses your browser's speech recognition, which may send audio to your browser's maker to turn it into text.</p>}
      </form>
    </section>
  );
}

function Bubble({ message, onChange, onSearch }) {
  const r = message.result;
  const set = (list) => (i, change) => onChange((res) => ({ ...res, [list]: res[list].map((x, j) => (j === i ? { ...x, ...change } : x)) }));
  return (
    <div class={`bubble bubble--${message.role}`}>
      {message.content.split(/\n{2,}/).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      {message.files?.length > 0 && (
        <p class="bubble__files small">
          <Icon name="file-text" size={14} /> {message.files.join(", ")}
        </p>
      )}
      {r?.searched && <p class="bubble__meta small">Searched the web for “{r.searched}” and read the top results.</p>}
      {r?.searchNext && (
        <div class="bubble__meta small">
          <span>Sparrow ran out of time to search for “{r.searchNext}” in this reply.</span>
          {onSearch && (
            <Button size="sm" variant="quiet" icon="search" onClick={() => onSearch(r.searchNext)}>
              Search now
            </Button>
          )}
        </div>
      )}
      {r?.pages?.filter((p) => !p.ok).map((p) => (
        <p key={p.url} class="bubble__meta small">
          <Icon name="info" size={14} /> {p.note}
        </p>
      ))}
      {r?.opportunities?.length > 0 && (
        <BatchList
          label="Opportunities to save"
          items={r.opportunities}
          update={set("opportunities")}
          pending={(o) => !o.saved}
          doOne={saveLink}
          one="Save"
          all="Save all"
          icon="bookmark"
          render={(o) => (
            <>
              <a href={o.url} target="_blank" rel="noopener noreferrer" class="suggest__title">
                {o.title} <Icon name="external" size={13} />
              </a>
              {o.why && <span class="small">{o.why}</span>}
            </>
          )}
        />
      )}
      {r?.named?.length > 0 && (
        <BatchList
          label={`From what you pasted (${r.named.length})`}
          intro="Add finds each one's official site by its name, saves it, then reads the page for its deadline, steps and questions, using part of your publik allowance. What you pasted is kept as a note, not as its deadline."
          items={r.named}
          update={set("named")}
          pending={(n) => !n.saved}
          doOne={addNamed}
          one="Add"
          all="Add all"
          icon="plus"
          render={(n) => (
            <>
              <span class="suggest__title">{n.name}</span>
              {n.organization && <span class="small">{n.organization}</span>}
            </>
          )}
        />
      )}
      {r?.updates?.length > 0 && (
        <BatchList
          label="For opportunities you saved"
          intro="What you wrote about each one, word for word, for its notes. It stays a note: Sparrow doesn't change a deadline or other details from it."
          items={r.updates}
          update={set("updates")}
          pending={(u) => !u.applied}
          doOne={addNote}
          one="Add to notes"
          all="Add all to notes"
          icon="file-text"
          doneLabel="Added"
          render={(u) => (
            <>
              <a class="suggest__title" href={`/app/o/${u.id}`}>
                {u.title}
              </a>
              <span class="small suggest__quote">{u.text.length > 280 ? u.text.slice(0, 280) + "…" : u.text}</span>
            </>
          )}
        />
      )}
      {r?.answers?.length > 0 && (
        <div class="suggest">
          <p class="suggest__label">For your answer bank</p>
          {r.answers.map((a, i) => (
            <SaveAnswer key={i} item={a} onSaved={() => onChange((res) => ({ ...res, answers: res.answers.map((x, j) => (j === i ? { ...x, saved: true } : x)) }))} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- saving suggestions, one at a time or all ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Stop the rest on errors that will repeat: no credit, a request already sent, publik sign-in, or a limit Sparrow
// couldn't wait out (today's limit, or publik itself busy).
const STOP = (e) => [402, 409, 428, 429].includes(e?.status);
// Sparrow's own per-minute limit refused the request before it reached publik: wait for the minute, then send it.
const MINUTE_LIMIT = (e) => e?.status === 429 && e.code === "ai_minute_limit";

async function untilAllowed(send, hooks) {
  for (let tries = 0; ; tries++) {
    try {
      return await send();
    } catch (e) {
      if (!MINUTE_LIMIT(e) || tries >= 4 || hooks.stopped()) throw e;
      await hooks.wait(Math.max(1, Math.min(60, parseInt(e.retryAfter, 10) || 30)));
      if (hooks.stopped()) throw e;
    }
  }
}

/** A page's link: saved and read like a pasted link (one AI read). */
async function saveLink(item, hooks) {
  const r = await untilAllowed(() => api.post("/api/captures/link", { url: item.url, useAi: true, requestId: uuid(), confirmed: true }), hooks);
  return { saved: true, id: r.capture?.id, note: r.ai?.status === "failed" ? `Saved. Sparrow couldn't read its page: ${r.ai.error?.message}` : null };
}

// An opportunity the student pasted without a link: Sparrow finds its official site by name and saves it (one request),
// then reads the page (a second one), so neither runs into the server's time limit.
async function addNamed(item, hooks) {
  const r = await untilAllowed(
    () =>
      api.post("/api/captures/posts/add", {
        name: item.name,
        organization: item.organization || null,
        quote: item.quote || null,
        read: false,
        from: "chat",
        requestId: uuid(),
        confirmed: true,
      }),
    hooks,
  );
  if (!r.added) return { skipped: r.reason };
  const done = { saved: true, id: r.item.id, skipped: null, note: null };
  if (!r.created) return { ...done, note: "Already in your opportunities." };
  try {
    await untilAllowed(async () => {
      const read = await api.post(`/api/captures/${r.item.id}/read`, { requestId: uuid(), confirmed: true });
      if (read.ai?.status === "failed") throw Object.assign(new Error(read.ai.error?.message || "Sparrow couldn't read it."), read.ai.error);
    }, hooks);
  } catch (e) {
    if (STOP(e)) throw Object.assign(e, { partial: done }); // saved, but the rest has to stop
    done.note = `Saved. Sparrow couldn't read its page yet: ${e.message} Open it to read it again.`;
  }
  return done;
}

/** What the student wrote about a saved opportunity, added to its notes (no AI). */
async function addNote(item) {
  await api.post(`/api/captures/${item.id}/note`, { text: item.text, from: "chat" });
  return { applied: true };
}

/**
 * A list of suggestions, each with its own button, and one for all of them. Add all goes one at a time, shows where it
 * is, waits out Sparrow's per-minute AI limit instead of stopping, and can be stopped.
 */
function BatchList({ label, intro, items, update, pending, doOne, one, all, icon, render, doneLabel = "Saved" }) {
  const [run, setRun] = useState(null); // { current, done, total, waiting, batch }
  const [errors, setErrors] = useState({}); // index → message
  const [error, setError] = useState(null); // one that stopped the run
  const stop = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => (alive.current = false), []);
  const patch = (c) => alive.current && setRun((s) => (s ? { ...s, ...c } : s));
  const hooks = {
    stopped: () => stop.current,
    wait: async (secs) => {
      for (let left = secs; left > 0 && !stop.current; left--) {
        patch({ waiting: left });
        await sleep(1000);
      }
      patch({ waiting: 0 });
    },
  };

  const start = async (indexes, batch) => {
    stop.current = false;
    setError(null);
    setRun({ current: null, done: 0, total: indexes.length, waiting: 0, batch });
    for (const [n, i] of indexes.entries()) {
      if (stop.current) break;
      patch({ current: i, done: n });
      setErrors((e) => ({ ...e, [i]: null }));
      try {
        update(i, await doOne(items[i], hooks));
      } catch (e) {
        if (e.partial) update(i, e.partial);
        if (STOP(e) || e.status === 0) {
          if (alive.current) setError(e);
          break;
        }
        if (alive.current) setErrors((x) => ({ ...x, [i]: e.message }));
      }
    }
    if (alive.current) setRun(null);
  };

  const left = items.map((x, i) => (pending(x) && !x.skipped ? i : -1)).filter((i) => i >= 0);
  const busy = !!run;
  return (
    <div class="suggest">
      <p class="suggest__label">{label}</p>
      {intro && <p class="small">{intro}</p>}
      {items.map((item, i) => {
        const waitingHere = run?.current === i && run.waiting > 0;
        return (
          <div class="suggest__item" key={i}>
            <div class="suggest__text">
              {render(item)}
              {item.skipped && <span class="small suggest__error">{item.skipped}</span>}
              {item.note && <span class="small">{item.note}</span>}
              {errors[i] && <span class="small suggest__error">{errors[i]}</span>}
              {waitingHere && <span class="small">Waiting {run.waiting} s for Sparrow's per-minute AI limit…</span>}
            </div>
            {!pending(item) ? (
              item.id && doneLabel === "Saved" ? (
                <a class="btn btn--quiet btn--sm" href={`/app/o/${item.id}`}>
                  <Icon name="bookmark-check" size={15} /> Open
                </a>
              ) : (
                <span class="tag">{doneLabel}</span>
              )
            ) : (
              <Button size="sm" variant="quiet" icon={icon} loading={run?.current === i} disabled={busy && run?.current !== i} onClick={() => start([i], false)}>
                {item.skipped || errors[i] ? "Try again" : one}
              </Button>
            )}
          </div>
        );
      })}
      <AiError error={error} />
      {run?.batch ? (
        <div class="suggest__run" role="status">
          <span class="small">
            {run.waiting > 0 ? `Done ${run.done} of ${run.total}. Waiting ${run.waiting} s for Sparrow's per-minute AI limit, then carrying on…` : `Working on ${run.done + 1} of ${run.total}…`}
          </span>
          <Button size="sm" variant="secondary" icon="x" onClick={() => (stop.current = true)}>
            Stop
          </Button>
        </div>
      ) : (
        left.length > 1 && (
          <Button size="sm" variant="secondary" icon={icon} disabled={busy} onClick={() => start(left, true)}>
            {all} ({left.length})
          </Button>
        )
      )}
    </div>
  );
}

function SaveAnswer({ item, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  return (
    <div class="suggest__item">
      <div class="suggest__text">
        <span class="suggest__title">{item.title}</span>
        <span class="small">{item.body}</span>
        {error && <span class="small suggest__error">{error.message}</span>}
      </div>
      {item.saved ? (
        <span class="tag">Saved</span>
      ) : (
        <Button
          size="sm"
          variant="quiet"
          icon="plus"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await api.post("/api/answers", { category: item.category, title: item.title, body: item.body });
              onSaved();
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          Add
        </Button>
      )}
    </div>
  );
}
