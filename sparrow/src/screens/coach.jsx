// "Write with AI" on the Answers page: a short interview about one question, then a draft in the student's own words.
// The draft only goes into the answer when the student presses "Use this draft"; they edit and save it themselves.
import { useEffect, useRef, useState } from "preact/hooks";
import { api, uuid } from "../lib/api.js";
import { useDictation } from "../lib/speech.js";
import { session } from "../lib/store.js";
import { AiConsent, AiError, useWallet } from "../ui/ai.jsx";
import { Icon } from "../ui/icons.jsx";
import { Button } from "../ui/kit.jsx";

export function Coach({ question, hint, draft, onUseDraft }) {
  const demo = !!session.value?.demo;
  const wallet = useWallet(!demo);
  const [items, setItems] = useState([]); // { role, content, draft? }
  const [text, setText] = useState("");
  const [consent, setConsent] = useState(() => sessionStorage.getItem("sparrow.chat.consent") === "1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState("");
  const [locked, setLocked] = useState(null);
  const dictation = useDictation({ onError: setNote });
  const end = useRef(null);
  useEffect(() => end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), [items, busy]);
  useEffect(() => sessionStorage.setItem("sparrow.chat.consent", consent ? "1" : "0"), [consent]);

  if (!demo && !wallet) return <p class="muted small">Checking your publik plan…</p>;
  if (locked || (!demo && wallet.reachable && !wallet.hasPlan && !wallet.usingOwnKey))
    return (
      <div class="coach__locked">
        <p>
          <Icon name="lock" size={16} /> Writing with AI needs a publik plan. You can still write this answer yourself.
        </p>
        <div class="row">
          {(locked?.topUpUrl || wallet?.topUpUrl) && (
            <Button size="sm" href={locked?.topUpUrl || wallet.topUpUrl} icon="external">
              Get a plan on publik
            </Button>
          )}
          <Button size="sm" variant="secondary" href="/app/settings#ai" icon="key">
            Use my own key
          </Button>
        </div>
      </div>
    );

  const send = async (message) => {
    if (busy) return;
    if (!question.trim()) return setError({ message: "Type the question or topic above first." });
    if (!consent) return setError({ message: "Check the box below to send this to AI." });
    dictation.stop();
    const next = message ? [...items, { role: "user", content: message }] : items;
    setItems(next);
    setText("");
    setBusy(true);
    setError(null);
    try {
      const latest = [...next].reverse().find((m) => m.draft)?.draft || draft || null;
      const r = demo
        ? { reply: "This is the demo, so the coach can't reply. With a free account and a publik plan, it asks you a few questions and then drafts this answer from what you say.", draft: null }
        : await api.post("/api/answers/coach", {
            question: question.trim(),
            hint: hint || null,
            messages: next.map((m) => ({ role: m.role, content: m.content.slice(0, 6000) })),
            draft: latest ? latest.slice(0, 12000) : null,
            requestId: uuid(),
            confirmed: true,
          });
      setItems((list) => [...list, { role: "assistant", content: r.reply, draft: r.draft }]);
    } catch (e) {
      if (e.code === "needs_plan") return setLocked({ topUpUrl: e.topUpUrl });
      setItems(items);
      if (message) setText(message);
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="coach">
      {!items.length && (
        <div class="coach__intro">
          <p>Sparrow asks you a few quick questions about this one, then writes a draft from what you say. Nothing is made up; you edit it after.</p>
          <Button icon="sparkles" loading={busy} onClick={() => send(null)}>
            Start
          </Button>
        </div>
      )}
      {items.length > 0 && (
        <div class="coach__log" aria-live="polite">
          {items.map((m, i) => (
            <div key={i} class={`bubble bubble--${m.role}`}>
              {m.content.split(/\n{2,}/).map((p, j) => (
                <p key={j}>{p}</p>
              ))}
              {m.draft && (
                <div class="coach__draft">
                  <p class="suggest__label">Draft</p>
                  <div class="coach__draft-text">
                    {m.draft.split(/\n{2,}/).map((p, j) => (
                      <p key={j}>{p}</p>
                    ))}
                  </div>
                  <Button size="sm" icon="check" onClick={() => onUseDraft(m.draft)}>
                    Use this draft
                  </Button>
                </div>
              )}
            </div>
          ))}
          {busy && (
            <div class="bubble bubble--assistant bubble--busy" role="status">
              <Icon name="loader" class="spin" size={16} /> Thinking…
            </div>
          )}
          <div ref={end} />
        </div>
      )}
      <AiError error={error} />
      {note && <p class="small muted">{note}</p>}
      {items.length > 0 && (
        <div class="composer__row">
          <textarea
            class="textarea composer__input"
            id="coach-input"
            rows={1}
            value={text}
            placeholder={dictation.listening ? "Listening… press the mic to stop" : "Answer, or ask for a draft or changes"}
            aria-label="Your reply to the coach"
            onInput={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing && text.trim()) {
                e.preventDefault();
                send(text.trim());
              }
            }}
          />
          {dictation.supported && (
            <button type="button" class={`icon-btn ${dictation.listening ? "is-live" : ""}`} onClick={() => dictation.start(text, setText)} aria-pressed={dictation.listening} title="Talk">
              <Icon name={dictation.listening ? "x" : "mic"} />
              <span class="visually-hidden">{dictation.listening ? "Stop listening" : "Talk"}</span>
            </button>
          )}
          <Button icon="send" loading={busy} disabled={busy || !text.trim()} onClick={() => send(text.trim())}>
            Send
          </Button>
        </div>
      )}
      {items.length > 0 && !busy && (
        <div class="row">
          <button type="button" class="chip" onClick={() => send("Write the draft now with what I've told you.")}>
            Draft it now
          </button>
          <button type="button" class="chip" onClick={() => send("Make it shorter.")}>
            Shorter
          </button>
          <button type="button" class="chip" onClick={() => send("Make it sound more like me: simpler words, less formal.")}>
            More like me
          </button>
        </div>
      )}
      <AiConsent checked={consent} onChange={setConsent} what="this question, your replies and your saved answers" compact />
    </div>
  );
}
