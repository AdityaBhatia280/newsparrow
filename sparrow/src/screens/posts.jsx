// "From posts": the student copies the posts they liked on LinkedIn (their Reactions page, Ctrl+A then Ctrl+C) and
// pastes them here. Sparrow's AI lists the opportunities in them a part at a time, the student ticks the ones they
// want, and each is added: its link (a short link is opened to see where it leads), or its official site found by
// name, then its page is read like a pasted link. Sparrow never opens LinkedIn itself.
import { useEffect, useRef, useState } from "preact/hooks";
import { api, uuid } from "../lib/api.js";
import { plural } from "../lib/format.js";
import { MAX_PICK, MAX_TEXT, cleanPostsText, htmlToPostsText, linkCount, splitParts } from "../lib/posts.js";
import { session } from "../lib/store.js";
import { DEMO_POSTS, isDemo } from "../lib/demo.js";
import { AiConsent, AiError } from "../ui/ai.jsx";
import { Icon } from "../ui/icons.jsx";
import { Button, Check, Notice, Sheet } from "../ui/kit.jsx";

const SHORT = /^(lnkd\.in|bit\.ly|tinyurl\.com|t\.co|buff\.ly|ow\.ly|rebrand\.ly|shorturl\.at|tiny\.cc|rb\.gy|cutt\.ly|is\.gd|bl\.ink)$/i;
const STOP = (e) => e?.status === 402 || e?.status === 429 || e?.status === 428 || e?.status === 409;
// Who the post says an opportunity is for. Ones only for college or graduate students start unticked.
const LEVEL = { high_school: "for high school students", college: "for college students", graduate: "for graduate students", open: "open to anyone" };
const OLDER = (it) => it.level === "college" || it.level === "graduate";

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export function PostsSheet({ open, onClose, onAdded }) {
  const [text, setText] = useState("");
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState("paste"); // paste | finding | review | adding | done
  const [part, setPart] = useState({ at: 0, of: 0 });
  const [items, setItems] = useState([]); // { key, name, organization, url, quote, existingId, picked, state, reason, id }
  const [read, setRead] = useState(true);
  const [error, setError] = useState(null);
  const [unread, setUnread] = useState(0); // parts not read because AI stopped
  const stopped = useRef(false);
  const [pct, setPct] = useState(0); // how far through reading the pasted posts, 0–100
  const progressRef = useRef(null);
  // The demo reads only its sample posts, in the browser, without AI.
  const demo = isDemo();
  const connected = demo || session.value?.publik?.state === "claimed";

  useEffect(() => {
    if (!open) {
      stopped.current = true;
      return;
    }
    stopped.current = false;
    setText("");
    setConsent(false);
    setPhase("paste");
    setPart({ at: 0, of: 0 });
    setItems([]);
    setRead(true);
    setError(null);
    setUnread(0);
  }, [open]);

  // A copy from a web page carries each link's real address in its HTML: keep it.
  const onPaste = (e) => {
    const html = e.clipboardData?.getData("text/html");
    if (!html) return;
    e.preventDefault();
    const pasted = htmlToPostsText(html);
    setText((t) => (t.trim() ? t + "\n" + pasted : pasted).slice(0, MAX_TEXT));
  };

  const cleaned = cleanPostsText(text);
  const parts = splitParts(cleaned);
  const links = linkCount(cleaned);

  const find = async () => {
    setError(null);
    setPct(0);
    setPhase("finding");
    const found = [];
    const seen = new Set();
    let i = 0;
    for (; i < parts.length && !stopped.current; i++) {
      setPart({ at: i + 1, of: parts.length });
      try {
        const r = await api.post("/api/captures/posts", { text: parts[i], requestId: uuid(), confirmed: true });
        for (const it of r.items) {
          const key = it.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          if (seen.has(key)) continue;
          seen.add(key);
          found.push({ ...it, key, picked: !it.existingId && !OLDER(it), state: "waiting" });
        }
      } catch (e) {
        setError(e);
        if (STOP(e)) break;
      }
      setPct(Math.round(((i + 1) / parts.length) * 100));
    }
    if (stopped.current) return;
    setUnread(parts.length - i);
    // At most MAX_PICK ticked at once; the rest stay in the list for next time.
    let n = 0;
    for (const it of found) if (it.picked && ++n > MAX_PICK) it.picked = false;
    setItems(found);
    setPhase("review");
  };

  const picked = items.filter((it) => it.picked);
  const toggle = (key, on) => setItems((list) => (on && picked.length >= MAX_PICK ? list : list.map((it) => (it.key === key ? { ...it, picked: on } : it))));
  const update = (key, patch) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...patch } : it)));

  // Adds the ticked ones in turn. Stops (keeping the rest ticked) when AI runs out or is busy; Continue picks up there.
  const add = async () => {
    setError(null);
    setPhase("adding");
    let any = false;
    for (const it of items) {
      if (stopped.current) return;
      if (!it.picked || it.state === "added" || it.state === "skipped") continue;
      update(it.key, { state: "adding" });
      try {
        const r = await api.post("/api/captures/posts/add", {
          name: it.name,
          organization: it.organization || null,
          url: it.url || null,
          quote: it.quote || null,
          read,
          requestId: uuid(),
          confirmed: true,
        });
        if (!r.added) update(it.key, { state: "skipped", reason: r.reason });
        else {
          any = true;
          update(it.key, { state: "added", id: r.item.id, site: r.item.site, created: r.created, readFailed: r.ai?.status === "failed", found: r.found });
          if (r.ai?.status === "failed" && STOP(r.ai.error)) {
            setError(r.ai.error);
            break;
          }
        }
      } catch (e) {
        update(it.key, { state: "waiting" });
        setError(e);
        if (STOP(e)) break;
        update(it.key, { state: "skipped", reason: e.message });
      }
    }
    if (any) onAdded?.();
    setPhase("done");
  };

  const busy = phase === "finding" || phase === "adding";
  const left = items.filter((it) => it.picked && it.state === "waiting").length;
  const added = items.filter((it) => it.state === "added").length;

  // While a part is being read, the bar creeps toward the end of that part's share (never past it), so it moves
  // during each AI request and jumps to the exact figure when the part comes back.
  useEffect(() => {
    if (phase !== "finding" || !part.of) return;
    const ceiling = ((part.at - 0.1) / part.of) * 100;
    const t = setInterval(() => setPct((p) => (p >= ceiling ? p : Math.min(ceiling, p + Math.max(0.3, (ceiling - p) * 0.06)))), 250);
    return () => clearInterval(t);
  }, [phase, part.at, part.of]);
  // Press Find and the sheet scrolls up to the bar, so it's in view whatever was scrolled to.
  useEffect(() => {
    if (busy) progressRef.current?.closest(".sheet__body")?.scrollTo({ top: 0, behavior: "smooth" });
  }, [busy]);
  const total = items.filter((it) => it.picked || it.state === "added" || it.state === "skipped").length;
  const handled = items.filter((it) => it.state === "added" || it.state === "skipped").length;
  const shown = phase === "finding" ? Math.floor(pct) : total ? Math.round((handled / total) * 100) : 0;
  const progress = busy && (
    <div class="posts-progress" ref={progressRef} role="status">
      <div class="posts-progress__head">
        <span class="spinner" aria-hidden="true" />
        <strong>
          {phase === "finding" ? `Reading part ${part.at} of ${part.of}` : `Adding ${Math.min(handled + 1, total)} of ${total}`}
        </strong>
        <span class="posts-progress__pct">{shown}%</span>
      </div>
      <div class="progress" role="progressbar" aria-label={phase === "finding" ? "Reading your posts" : "Adding opportunities"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown}>
        <span style={{ width: `${shown}%` }} />
      </div>
      <span class="small muted">
        {phase === "finding" ? "Sparrow's AI reads your posts a part at a time and lists the opportunities in them. You can keep this open." : "Each one: find its official page, then read it."}
      </span>
    </div>
  );

  return (
    <Sheet
      open={open}
      onClose={() => onClose()}
      title={phase === "paste" || phase === "finding" ? "Add from posts" : "Opportunities in your posts"}
      wide
      footer={
        phase === "paste" || phase === "finding" ? (
          <>
            <Button variant="quiet" onClick={onClose}>
              Cancel
            </Button>
            <Button icon="sparkles" loading={phase === "finding"} disabled={(!consent && !demo) || !connected || !parts.length} onClick={find}>
              Find opportunities
            </Button>
          </>
        ) : phase === "review" ? (
          <>
            <Button variant="quiet" onClick={onClose}>
              Cancel
            </Button>
            <Button icon="plus" disabled={!picked.length} onClick={add}>
              Add {plural(picked.length, "opportunity", "opportunities")}
            </Button>
          </>
        ) : (
          <>
            {phase === "done" && left > 0 && (
              <Button variant="secondary" onClick={add}>
                Continue ({left} left)
              </Button>
            )}
            <Button onClick={onClose} disabled={phase === "adding"}>
              {phase === "adding" ? "Adding…" : "Done"}
            </Button>
          </>
        )
      }
    >
      {progress}
      {phase === "paste" || phase === "finding" ? (
        <>
          <p>Liked a lot of opportunities on LinkedIn? Copy them all at once and Sparrow picks out each one.</p>
          <ol class="posts-steps">
            <li>
              On LinkedIn, open your profile, then <strong>Activity → Reactions</strong> (the posts you liked).
            </li>
            <li>Scroll down until the posts you want have loaded.</li>
            <li>
              Press <kbd>Ctrl</kbd> + <kbd>A</kbd>, then <kbd>Ctrl</kbd> + <kbd>C</kbd> (<kbd>⌘</kbd> on a Mac).
            </li>
            <li>Click the box below and paste.</li>
          </ol>
          {demo && (
            <Notice tone="info">
              This is the demo, so Sparrow uses sample posts and nothing goes to AI.{" "}
              <button type="button" class="link-btn" onClick={() => setText(DEMO_POSTS)} disabled={busy}>
                Use sample posts
              </button>
            </Notice>
          )}
          {!connected && (
            <Notice tone="warn">
              This uses AI, which runs on publik. <a href="/app/settings#ai">Connect publik</a> to use it.
            </Notice>
          )}
          <div class="field">
            <label class="field__label" for="posts-text">
              Your posts
            </label>
            <textarea
              id="posts-text"
              class="textarea posts-paste"
              rows={8}
              value={text}
              onPaste={onPaste}
              onInput={(e) => setText(e.currentTarget.value.slice(0, MAX_TEXT))}
              disabled={busy}
              placeholder="Paste here (Ctrl + V)"
            />
            <span class="field__hint">
              {cleaned
                ? `${plural(links, "link")} kept · read in ${plural(parts.length, "part")}, one AI request each${text.length >= MAX_TEXT ? " · that's the most Sparrow reads at once; paste the rest next time" : ""}`
                : "Sparrow keeps the links in the posts and leaves out LinkedIn's buttons and counts. Nothing is saved until you choose what to add."}
            </span>
          </div>
          {!demo && <AiConsent checked={consent} onChange={setConsent} what={`the posts you pasted (${plural(parts.length || 1, "part")}), with emails and phone numbers removed,`} />}
          <AiError error={error} />
        </>
      ) : (
        <div class="stack" aria-live="polite">
          {phase === "review" ? (
            items.length ? (
              <p class="muted">
                {plural(items.length, "opportunity", "opportunities")} found. Untick any you don't want.
                {items.some(OLDER) ? " Ones the post says are only for college or graduate students start unticked; tick any you want." : ""}
                {items.length > MAX_PICK ? ` You can add up to ${MAX_PICK} at a time.` : ""}
              </p>
            ) : (
              <p>Sparrow didn't find specific opportunities in those posts. Copy the posts again and check that their text is included.</p>
            )
          ) : (
            <p class="muted">
              {added ? `${plural(added, "opportunity", "opportunities")} added` : "Adding"}
              {left && phase === "adding" ? ` · ${left} to go` : ""}
            </p>
          )}
          {unread > 0 && phase === "review" && <Notice tone="warn">{plural(unread, "part")} of your paste wasn't read, so some opportunities may be missing.</Notice>}
          {phase === "review" && items.length > 1 && (
            <div class="row">
              <Button variant="quiet" size="sm" onClick={() => setItems((l) => { let n = 0; return l.map((it) => ({ ...it, picked: !it.existingId && ++n <= MAX_PICK })); })}>
                Tick all new
              </Button>
              <Button variant="quiet" size="sm" onClick={() => setItems((l) => l.map((it) => ({ ...it, picked: false })))}>
                Untick all
              </Button>
            </div>
          )}
          <ul class="list-reset video-results posts-results">
            {items.map((it) => (
              <li key={it.key}>
                {phase === "review" ? (
                  <input type="checkbox" class="posts-results__check" checked={it.picked} onChange={(e) => toggle(it.key, e.currentTarget.checked)} aria-label={`Add ${it.name}`} />
                ) : (
                  <span class="video-results__status" data-state={it.state === "added" ? "done" : it.state === "skipped" ? "failed" : it.picked ? "waiting" : "off"} aria-hidden="true">
                    {it.state === "adding" ? <span class="spinner" /> : it.state === "added" ? <Icon name="check" /> : it.state === "skipped" ? <Icon name="alert" /> : it.picked ? <Icon name="clock" /> : <Icon name="x" />}
                  </span>
                )}
                <div class="grow">
                  {it.state === "added" ? (
                    <a href={`/app/o/${it.id}`} onClick={onClose}>
                      <strong>{it.name}</strong>
                    </a>
                  ) : (
                    <strong>{it.name}</strong>
                  )}
                  <span class="tiny muted">
                    {[
                      it.organization,
                      phase === "review" && LEVEL[it.level] && `${LEVEL[it.level]}, the post says`,
                      it.state === "added"
                        ? [it.site, it.found === "search" && "official site found by search", !it.created && "already in your list", it.readFailed && "couldn't read the page; open it to try again"].filter(Boolean).join(" · ")
                        : it.state === "skipped"
                          ? it.reason
                          : it.state === "adding"
                            ? read ? "opening its page and reading it" : "opening its page"
                            : it.existingId
                              ? "already in your list"
                              : it.url
                                ? SHORT.test(hostOf(it.url))
                                  ? `${hostOf(it.url)} short link · opened when added`
                                  : hostOf(it.url)
                                : "no link in the post: Sparrow will search for its official site",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {phase === "review" && it.quote && <span class="posts-results__quote small">“{it.quote}”</span>}
                </div>
              </li>
            ))}
          </ul>
          {phase === "review" && items.length > 0 && (
            <Check checked={read} onChange={setRead}>
              Also read each program's page with AI for its deadline, steps and questions (one AI request each).
            </Check>
          )}
          <AiError error={error} />
          <p class="tiny muted">
            Deadlines and details come from each program's own page, not the post; what the post said is kept in your notes. One without a link is found with a publik web
            search, which uses part of your allowance.
          </p>
        </div>
      )}
    </Sheet>
  );
}
