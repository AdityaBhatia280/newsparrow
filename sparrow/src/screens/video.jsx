// "From a video": paste a TikTok, Instagram Reel or YouTube link (or its caption). Sparrow lists the programs the video
// names, finds each official site, adds them, then reads each page for its deadline, steps and questions.
import { useEffect, useState } from "preact/hooks";
import { api, uuid } from "../lib/api.js";
import { plural } from "../lib/format.js";
import { videoFrames } from "../lib/frames.js";
import { session } from "../lib/store.js";
import { AiConsent, AiError } from "../ui/ai.jsx";
import { Icon } from "../ui/icons.jsx";
import { Button, Notice, Sheet } from "../ui/kit.jsx";

const VIDEO_HOST = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com)$/i;
/** True for a TikTok, Instagram or YouTube link. */
export function isVideoLink(value) {
  try {
    return VIDEO_HOST.test(new URL(String(value).trim()).hostname);
  } catch {
    return false;
  }
}

const PLATFORM = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram" };

export function VideoSheet({ open, initialUrl = "", onClose, onAdded }) {
  const [url, setUrl] = useState(initialUrl);
  const [text, setText] = useState("");
  const [hint, setHint] = useState(null);
  const [frames, setFrames] = useState(null); // { frames, name } from an uploaded video
  const [framing, setFraming] = useState(false);
  const [frameError, setFrameError] = useState("");
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState("idle"); // idle | finding | reading | done
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [status, setStatus] = useState({}); // capture id → reading | done | failed
  const connected = session.value?.publik?.state === "claimed";

  useEffect(() => {
    if (!open) return;
    setUrl(initialUrl || "");
    setText("");
    setHint(null);
    setFrames(null);
    setFrameError("");
    setConsent(false);
    setPhase("idle");
    setError(null);
    setResult(null);
    setStatus({});
  }, [open, initialUrl]);

  const run = async () => {
    setError(null);
    setPhase("finding");
    let r;
    try {
      r = await api.post("/api/captures/video", { ...(url.trim() ? { url: url.trim() } : {}), ...(text.trim() ? { text: text.trim() } : {}), ...(frames?.frames.length ? { frames: frames.frames } : {}), requestId: uuid(), confirmed: true });
    } catch (e) {
      setError(e);
      setPhase("idle");
      return;
    }
    // Nothing named in what the platform shares: back to the form, with the link kept, to type the names on screen.
    if (!r.found) {
      setHint(
        text.trim()
          ? "Sparrow couldn't find specific program names in the video or in what you typed. Check the spelling, or paste each program's official link instead."
          : "Sparrow couldn't find program names in what this video shares (its caption and, when there are any, its captions). Type the names you see in the video below, then try again.",
      );
      setPhase("idle");
      document.getElementById("video-text")?.focus();
      return;
    }
    setResult(r);
    if (r.added.length) onAdded?.();
    setPhase("reading");
    // Read each official page in turn, for its deadline, steps and questions.
    for (const item of r.added) {
      if (item.aiStatus === "done") {
        setStatus((s) => ({ ...s, [item.id]: "done" }));
        continue;
      }
      setStatus((s) => ({ ...s, [item.id]: "reading" }));
      try {
        const read = await api.post(`/api/captures/${item.id}/read`, { requestId: uuid(), confirmed: true });
        setStatus((s) => ({ ...s, [item.id]: read.ai?.status === "done" ? "done" : "failed" }));
      } catch (e) {
        setStatus((s) => ({ ...s, [item.id]: "failed" }));
        if (e.status === 402 || e.status === 429) {
          setError(e);
          break;
        }
      }
    }
    setPhase("done");
    onAdded?.();
  };

  const busy = phase === "finding" || phase === "reading";
  const canRun = consent && connected && !framing && (url.trim() || text.trim().length >= 3 || frames?.frames.length);
  // A video file from the device: frames are taken here, in the browser; the video itself is never uploaded.
  const pickVideo = async (file) => {
    setFrameError("");
    setFrames(null);
    if (!file) return;
    setFraming(true);
    try {
      const r = await videoFrames(file);
      setFrames({ frames: r.frames, name: file.name });
    } catch (e) {
      setFrameError(e.message || "Sparrow couldn't read that video.");
    } finally {
      setFraming(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={result ? "From the video" : "Add from a video"}
      wide
      footer={
        result ? (
          <Button onClick={onClose} disabled={phase === "reading"}>
            {phase === "reading" ? "Reading the official pages…" : "Done"}
          </Button>
        ) : (
          <>
            <Button variant="quiet" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button icon="sparkles" loading={phase === "finding"} disabled={!canRun} onClick={run}>
              Find the programs
            </Button>
          </>
        )
      }
    >
      {!result ? (
        <>
          <p>
            Paste a TikTok, Instagram Reel or YouTube link. Sparrow finds every program the video names, looks up each one's official site, and adds them to your list
            with their deadlines and questions.
          </p>
          {!connected && (
            <Notice tone="warn">
              This uses AI, which runs on publik. <a href="/app/settings#ai">Connect publik</a> to use it.
            </Notice>
          )}
          <div class="field">
            <label class="field__label" for="video-url">
              Video link
            </label>
            <input id="video-url" class="input" type="url" inputMode="url" autoComplete="off" placeholder="https://www.tiktok.com/@…/video/…" value={url} onInput={(e) => setUrl(e.currentTarget.value)} disabled={busy} />
          </div>
          <div class="field">
            <label class="field__label" for="video-file">
              Or upload the video <span class="muted">(reads names shown on screen)</span>
            </label>
            <input id="video-file" class="input" type="file" accept="video/*" disabled={busy || framing} onChange={(e) => pickVideo(e.currentTarget.files?.[0])} />
            {framing && (
              <span class="field__hint row">
                <span class="spinner" aria-hidden="true" /> Taking frames from the video on your device…
              </span>
            )}
            {frames && (
              <div class="video-frames" aria-label={`${frames.frames.length} frames from ${frames.name}`}>
                {frames.frames.map((src, i) => (
                  <img key={i} src={src} alt="" />
                ))}
              </div>
            )}
            {frameError && <span class="error-text">{frameError}</span>}
            <span class="field__hint">Save a TikTok, Reel or Short to your device, then choose it here. Only {frames ? frames.frames.length : "about 12"} small still frames are sent; the video stays on your device.</span>
          </div>
          <div class="field">
            <label class="field__label" for="video-text">
              Program names you see or hear <span class="muted">(optional)</span>
            </label>
            <textarea id="video-text" class="textarea" rows={4} maxLength={8000} value={text} onInput={(e) => setText(e.currentTarget.value)} disabled={busy} placeholder="For example: RSI, MIT PRIMES, Garcia Summer Program, SSP…" />
            <span class="field__hint">Sparrow reads the caption, and the captions on YouTube and TikTok. Names only shown on screen or said in a Reel: type them here.</span>
          </div>
          {hint && <Notice tone="warn">{hint}</Notice>}
          <AiConsent checked={consent} onChange={setConsent} what={frames ? `${frames.frames.length} still frames from your video, the caption and the names you typed` : "the video's caption, its captions and the names you typed"} />
          <AiError error={error} />
          {phase === "finding" && (
            <div class="row" role="status">
              <span class="spinner" aria-hidden="true" />
              <span class="muted">Reading the video and finding each program's official site. This takes about 20 seconds.</span>
            </div>
          )}
        </>
      ) : (
        <div class="stack" aria-live="polite">
          <p class="muted">
            {result.video?.platform ? `${PLATFORM[result.video.platform]} video · ` : ""}
            {`${plural(result.found, "program")} named`}
            {result.added.length ? ` · ${result.added.length} added to your list` : ""}
          </p>
          {result.added.length > 0 && (
            <ul class="list-reset video-results">
              {result.added.map((item) => (
                <li key={item.id}>
                  <span class="video-results__status" data-state={status[item.id] || "waiting"} aria-hidden="true">
                    {status[item.id] === "reading" ? <span class="spinner" /> : status[item.id] === "done" ? <Icon name="check" /> : status[item.id] === "failed" ? <Icon name="alert" /> : <Icon name="clock" />}
                  </span>
                  <div class="grow">
                    <a href={`/app/o/${item.id}`} onClick={onClose}>
                      <strong>{item.title}</strong>
                    </a>
                    <span class="tiny muted">
                      {item.site}
                      {status[item.id] === "reading" ? " · reading the official page" : status[item.id] === "failed" ? " · couldn't read the page; open it to try again" : ""}
                      {!item.created ? " · already in your list" : ""}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {result.skipped.length > 0 && (
            <div class="stack stack--sm">
              <p class="kicker">Not added</p>
              <ul class="list-reset stack stack--sm">
                {result.skipped.map((s) => (
                  <li key={s.name} class="small">
                    <strong>{s.name}</strong> <span class="muted">· {s.reason} Paste its official link to add it.</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <AiError error={error} />
          <p class="tiny muted">Each program's details come from its official page. Check them there before you apply.</p>
        </div>
      )}
    </Sheet>
  );
}
