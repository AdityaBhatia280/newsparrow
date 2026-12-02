// Importing a resume into the answer bank. The file is read in the browser and never uploaded; contact details are
// removed, the student sees (and can edit) exactly the text that goes to AI, and AI writes entries only from it.
import { useEffect, useState } from "preact/hooks";
import { redactContact } from "../../../shared/text.mjs";
import { api, uuid } from "../lib/api.js";
import { plural } from "../lib/format.js";
import { readResume } from "../lib/resume.js";
import { session, toast } from "../lib/store.js";
import { AiConsent, AiError } from "../ui/ai.jsx";
import { Button, Notice, Sheet } from "../ui/kit.jsx";

export function ResumeSheet({ open, onClose, onAdded }) {
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [added, setAdded] = useState(null);
  const connected = session.value?.publik?.state === "claimed";

  useEffect(() => {
    if (!open) return;
    setText("");
    setReadError("");
    setConsent(false);
    setError(null);
    setAdded(null);
  }, [open]);

  const pick = async (e) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    setReading(true);
    setReadError("");
    try {
      setText(redactContact(await readResume(file)));
    } catch (err) {
      setReadError(err.message);
    } finally {
      setReading(false);
    }
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post("/api/answers/from-resume", { text: redactContact(text), requestId: uuid(), confirmed: true });
      setAdded(r.added);
      onAdded?.(r.added.length);
      toast(r.added.length ? `Added ${plural(r.added.length, "answer")} from your resume.` : "Nothing new to add from that resume.", "ok");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={added ? "From your resume" : "Import your resume"}
      wide
      footer={
        added ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="quiet" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button icon="sparkles" loading={busy} disabled={!consent || !connected || text.trim().length < 40} onClick={run}>
              Build my answers
            </Button>
          </>
        )
      }
    >
      {added ? (
        <div class="stack">
          <p class="muted">{added.length ? `${plural(added.length, "answer")} added to your answer bank. Edit them so they sound like you.` : "Nothing new was found to add."}</p>
          <ul class="list-reset video-results">
            {added.map((a) => (
              <li key={a.id}>
                <div class="grow">
                  <strong>{a.title}</strong>
                  <span class="tiny muted">{a.body.slice(0, 110)}…</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <p>Sparrow reads your resume and writes answer-bank entries from it: an "about me", and one for each activity, project or award. Only what's on your resume is used.</p>
          {!connected && (
            <Notice tone="warn">
              This uses AI, which runs on publik. <a href="/app/settings#ai">Connect publik</a> to use it.
            </Notice>
          )}
          <label class="btn btn--secondary resume-pick">
            <input type="file" accept=".pdf,.docx,.txt,.md,application/pdf,text/plain" onChange={pick} hidden />
            {reading ? "Reading…" : "Choose your resume (PDF, Word or text)"}
          </label>
          {readError && <p class="error-text">{readError}</p>}
          <div class="field">
            <label class="field__label" for="resume-text">
              What Sparrow will send (you can edit it)
            </label>
            <textarea id="resume-text" class="textarea" rows={9} maxLength={20000} value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder="Choose a file above, or paste your resume here." />
            <span class="field__hint">Your file stays on this device. Emails, phone numbers, links and addresses are removed.</span>
          </div>
          <AiConsent checked={consent} onChange={setConsent} what="this resume text" />
          <AiError error={error} />
        </>
      )}
    </Sheet>
  );
}
