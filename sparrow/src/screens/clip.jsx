// The "Save to Sparrow" bookmark: works in any browser, no extension. Clicking it on a page opens this small window with
// the page's address, title, text and form questions in the URL fragment (the fragment never reaches a server log), and
// this screen saves it like the extension does.
import { useEffect, useState } from "preact/hooks";
import { api, uuid } from "../lib/api.js";
import { dayLabel } from "../lib/format.js";
import { useTitle } from "../lib/hooks.js";
import { session } from "../lib/store.js";
import { AiError } from "../ui/ai.jsx";
import { Bird } from "../ui/demo.jsx";
import { Button, Notice } from "../ui/kit.jsx";

const KEY = "sparrow.clip";

/** Called at startup: keeps a clip from the URL fragment until the person is signed in. */
export function keepClip() {
  if (location.pathname.replace(/\/+$/, "") !== "/app/clip" || !location.hash.length) return;
  try {
    const data = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    if (data && typeof data.url === "string") sessionStorage.setItem(KEY, JSON.stringify(data));
  } catch {}
  history.replaceState(null, "", "/app/clip");
}

export const hasClip = () => {
  try {
    return !!sessionStorage.getItem(KEY);
  } catch {
    return false;
  }
};

/** The bookmarklet's code: collects the page like the extension's content script, then opens this screen. */
export function bookmarklet(origin = location.origin) {
  const code = `(()=>{const c=s=>String(s||'').replace(/\\s+/g,' ').trim();const q=[];const seen=new Set();document.querySelectorAll('textarea,input:not([type]),input[type=text],[contenteditable=true],[role=textbox]').forEach(e=>{if(!(e.offsetWidth||e.offsetHeight))return;const it=e.closest('[role=listitem]');const l=c((it&&it.querySelector('[role=heading]')||{}).innerText||(e.labels&&e.labels[0]&&e.labels[0].innerText)||e.getAttribute('aria-label')||e.placeholder);if(l.length>6&&!seen.has(l)){seen.add(l);q.push({prompt:l.slice(0,700)})}});const m=document.querySelector('main,article,[role=main]');const d={url:location.href,title:c(document.title).slice(0,300),text:((m&&m.innerText.length>600?m:document.body).innerText||'').slice(0,40000),selection:String(getSelection()||'').slice(0,5000),questions:q.slice(0,40)};window.open('${origin}/app/clip#'+encodeURIComponent(JSON.stringify(d)),'sparrow','width=460,height=620')})()`;
  return "javascript:" + encodeURIComponent(code);
}

export function Clip() {
  useTitle("Saving to Sparrow");
  const [state, setState] = useState({ phase: "saving" });
  useEffect(() => {
    let data = null;
    try {
      data = JSON.parse(sessionStorage.getItem(KEY) || "null");
      sessionStorage.removeItem(KEY);
    } catch {}
    if (!data) return setState({ phase: "empty" });
    const ai = session.value?.publik?.state === "claimed" && session.value?.profile?.settings?.aiCapture === true;
    api
      .post("/api/captures", { url: data.url, title: data.title || "", text: data.text || "", selection: data.selection || "", questions: data.questions || [], ...(ai ? { useAi: true, requestId: uuid(), confirmed: true } : {}) })
      .then((r) => setState({ phase: "done", ...r }))
      .catch((error) => setState({ phase: "error", error }));
  }, []);

  const c = state.capture;
  return (
    <section class="clip">
      <Bird class="clip__bird" />
      {state.phase === "saving" && (
        <div class="row" role="status">
          <span class="spinner" aria-hidden="true" />
          <h1 tabIndex={-1} class="clip__title">
            Saving to Sparrow…
          </h1>
        </div>
      )}
      {state.phase === "done" && (
        <div class="stack">
          <p class="kicker">{state.created ? "Saved to Sparrow" : "Updated in Sparrow"}</p>
          <h1 tabIndex={-1} class="clip__title">
            {c.title}
          </h1>
          <p class="muted small">
            {c.deadline ? `Due ${dayLabel(c.deadline, { year: true })}` : "No deadline found yet"} · {c.questions.length} {c.questions.length === 1 ? "question" : "questions"}
            {c.steps.length ? ` · ${c.steps.length} steps` : ""}
          </p>
          {state.ai?.status === "failed" && <AiError error={state.ai.error} />}
          <div class="row">
            <Button href={`/app/o/${c.id}`}>Open it</Button>
            <Button variant="quiet" onClick={() => window.close()}>
              Close
            </Button>
          </div>
        </div>
      )}
      {state.phase === "error" && (
        <div class="stack">
          <h1 tabIndex={-1} class="clip__title">
            Not saved
          </h1>
          <Notice tone="bad">{state.error.message}</Notice>
        </div>
      )}
      {state.phase === "empty" && (
        <div class="stack">
          <h1 tabIndex={-1} class="clip__title">
            Nothing to save
          </h1>
          <p class="muted">Click the Save to Sparrow bookmark on an opportunity's page.</p>
          <Button href="/app">Open Sparrow</Button>
        </div>
      )}
    </section>
  );
}

/** The bookmark to drag onto the bookmarks bar. */
export function BookmarkButton() {
  return (
    <div class="stack">
      <a class="btn btn--primary btn--lg bookmarklet" href={bookmarklet()} onClick={(e) => e.preventDefault()} title="Drag me to your bookmarks bar">
        <Bird class="bookmarklet__bird" /> Save to Sparrow
      </a>
      <p class="muted small">
        Drag this button onto your bookmarks bar (press <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>B</kbd> to show it). Then click it on any opportunity's page to save it. Works in every
        browser, no extension needed.
      </p>
    </div>
  );
}
