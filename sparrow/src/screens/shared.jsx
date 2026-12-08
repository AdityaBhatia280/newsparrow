// A friend's "send to a friend" link: the opportunity's public facts, and one button to save it to your own list.
import { useEffect, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { KIND_LABELS } from "../lib/capture.js";
import { dayLabel } from "../lib/format.js";
import { useApi, useTitle } from "../lib/hooks.js";
import { navigate } from "../lib/router.js";
import { toast } from "../lib/store.js";
import { Icon } from "../ui/icons.jsx";
import { Button, Empty, ExternalLink, Skeleton } from "../ui/kit.jsx";

const KEY = "sparrow.sharedToken";
const TOKEN = /^\/app\/s\/([A-Za-z0-9_-]{16})\/?$/;

// Opened before signing in: remember the link so it's waiting once the person is in.
try {
  const m = TOKEN.exec(location.pathname);
  if (m) sessionStorage.setItem(KEY, m[1]);
} catch {}

/** The shared link waiting from before sign-in, if any. */
export function hasSharedToken() {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function SharedSave({ token }) {
  const { data, error, loading } = useApi(`/api/share/${encodeURIComponent(token)}`);
  useTitle(data?.title || "Shared with you");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {}
  }, []);
  if (loading) return <Skeleton height={160} count={2} />;
  if (error)
    return (
      <Empty icon="link" title="This link isn't shared anymore" action={<Button href="/app/find">Look in Find more</Button>}>
        Whoever sent it may have turned sharing off.
      </Empty>
    );
  const s = data;
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/api/share/${encodeURIComponent(token)}/save`, {});
      toast(r.created ? "Saved to your list." : "Already in your list.", "ok");
      navigate(`/app/o/${r.capture.id}`, { replace: true });
    } catch (e) {
      toast(e.message, "bad");
      setBusy(false);
    }
  };
  const rows = [
    ["Deadline", s.deadline ? dayLabel(s.deadline, { year: true }) : null],
    ["Who can apply", s.eligibility],
    ["Cost", s.cost],
    ["Where", s.location],
  ].filter(([, v]) => v);
  return (
    <div class="stack stack--xl shared-save">
      <header class="detail-head reveal">
        <p class="kicker">
          <Icon name="share" /> A friend sent you this
        </p>
        <h1 tabIndex={-1}>{s.title}</h1>
        {s.organization && <p class="lead">{s.organization}</p>}
      </header>
      <section class="glass glass--pad stack" aria-label="About it">
        <p class="small muted">{[KIND_LABELS[s.kind] || "Opportunity", s.site].filter(Boolean).join(" · ")}</p>
        {s.summary && <p>{s.summary}</p>}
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
        {s.deadlineQuote && <p class="small muted">From the page: “{s.deadlineQuote}”</p>}
        {s.requirements?.length > 0 && (
          <ul class="reqs">
            {s.requirements.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
        <p class="tiny muted">Only the program's details are shared. Your friend's notes, answers and checklist stay private.</p>
        <div class="row">
          <Button icon="bookmark" loading={busy} onClick={save}>
            Save to my list
          </Button>
          <ExternalLink href={s.url}>Open the official page</ExternalLink>
        </div>
      </section>
    </div>
  );
}
