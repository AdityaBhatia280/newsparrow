// Before the workspace: Google sign-in, the required "Sign in with publik" gate, and the unavailable state.
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { useTitle } from "../lib/hooks.js";
import { confirmAction, refreshSession, session, toast } from "../lib/store.js";
import { GoogleG, Icon, Mark } from "../ui/icons.jsx";
import { Button, Check, Notice } from "../ui/kit.jsx";
import { Bird, CaptureDemo } from "../ui/demo.jsx";

function EntryFrame({ children, aside }) {
  return (
    <div class="entry">
      <header class="entry__bar">
        <a class="brand" href="/" data-native>
          <Mark />
          <span>Sparrow</span>
        </a>
      </header>
      <main id="main" class="entry__main" tabIndex={-1}>
        <section class="entry__card reveal">{children}</section>
        <section class="entry__aside night reveal" style={{ animationDelay: "0.08s" }} aria-hidden="true">
          {aside}
        </section>
      </main>
    </div>
  );
}

export function SignIn() {
  useTitle("Sign in");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => (new URLSearchParams(location.search).has("auth") ? "Sign-in didn't finish. Please try again." : ""));
  const google = async () => {
    if (!consent) return setError("Check the box to confirm you're 13 or older and agree to the Terms and Privacy Policy.");
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await api.post("/api/auth", { action: "google", consent: true });
      location.assign(r.url);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <EntryFrame aside={<CaptureDemo compact />}>
      <div class="stack stack--lg">
        <div class="stack">
          <p class="kicker">Welcome</p>
          <h1 tabIndex={-1}>Sign in to Sparrow</h1>
          <p class="lead">Save any opportunity in one keystroke. Sparrow reads it, plans it, and drafts your answers from your own words.</p>
        </div>
        <Check checked={consent} onChange={setConsent}>
          I'm 13 or older and I agree to the{" "}
          <a href="/terms" target="_blank" rel="noopener">
            Terms
          </a>{" "}
          and{" "}
          <a href="/privacy" target="_blank" rel="noopener">
            Privacy Policy
          </a>
          .
        </Check>
        <Button variant="primary" size="lg" block onClick={google} loading={busy}>
          {!busy && <GoogleG />} Continue with Google
        </Button>
        <p class="error-text" role="alert" aria-live="assertive">
          {error}
        </p>
        <p class="small muted">New here? Signing in creates your account. If your school Google account is blocked, use a personal one.</p>
      </div>
    </EntryFrame>
  );
}

/** "Sign in with publik": the first page after Sparrow's own sign-in. Same behavior as publik's gatePage(). */
export function PublikGate() {
  useTitle("Sign in with publik");
  const state = session.value?.publik || {};
  const [waiting, setWaiting] = useState(false);
  const [note, setNote] = useState("");
  const [claimUrl, setClaimUrl] = useState(state.claimUrl || null);
  const timer = useRef(null);

  useEffect(() => {
    if (!claimUrl && state.state !== "unreachable") refreshSession().then((s) => setClaimUrl(s?.publik?.claimUrl || null));
    return () => clearTimeout(timer.current);
  }, []);

  const href = claimUrl ? claimUrl + (claimUrl.includes("?") ? "&" : "?") + "return_to=" + encodeURIComponent(location.origin + "/app") : null;

  const start = () => {
    setWaiting(true);
    setNote("Waiting for you to sign in on the publik page.");
    const end = Date.now() + 10 * 60_000;
    const tick = async () => {
      const r = await api.get("/api/publik/status").catch(() => null);
      if (r?.state === "claimed") {
        await refreshSession();
        return;
      }
      if (Date.now() < end) timer.current = setTimeout(tick, 3000);
      else {
        setWaiting(false);
        setNote("No sign-in after 10 minutes. Click Sign in with publik to try again.");
      }
    };
    clearTimeout(timer.current);
    timer.current = setTimeout(tick, 3000);
  };

  const signOut = async () => {
    await api.post("/api/auth", { action: "sign_out" }).catch(() => {});
    await refreshSession();
  };

  const skip = async () => {
    const ok = await confirmAction({
      title: "Skip publik for now?",
      body: "Without publik, Sparrow's AI features are off: it won't read pages for deadlines and questions, or draft answers. Saving opportunities, checklists, your answer bank and colleges all still work. You can connect publik any time from Settings.",
      confirmLabel: "Skip for now",
    });
    if (!ok) return;
    try {
      clearTimeout(timer.current);
      await api.post("/api/publik/skip", { skip: true });
      await refreshSession();
    } catch (e) {
      toast(e.message, "bad");
    }
  };

  return (
    <EntryFrame
      aside={
        <div class="entry__points">
          <p class="kicker" style={{ color: "var(--od-60)" }}>
            Why publik
          </p>
          <p class="entry__quote">Sparrow's AI runs on your own publik account, so what you use is yours.</p>
          <ul class="list-reset stack">
            <li>
              <Icon name="lock" /> Your publik key stays on Sparrow's server, never in the browser
            </li>
            <li>
              <Icon name="shield" /> Sparrow never sees your publik password
            </li>
            <li>
              <Icon name="sliders" /> AI only runs when you ask for it
            </li>
          </ul>
        </div>
      }
    >
      <div class="stack stack--lg">
        <div class="stack">
          <p class="kicker">One more step</p>
          <h1 tabIndex={-1}>Sign in with publik</h1>
        </div>
        {state.state === "unreachable" ? (
          <>
            <Notice tone="warn">{state.message || "publik is not reachable. Check your connection."}</Notice>
            <Button size="lg" block icon="refresh" onClick={() => location.reload()}>
              Retry
            </Button>
          </>
        ) : (
          <>
            <p class="lead">This app uses your publik account. Click Sign in with publik, then sign in on the publik page. This page continues when you are signed in.</p>
            {href ? (
              <Button href={href} size="lg" block iconRight="arrow-up-right" onClick={start}>
                Sign in with publik
              </Button>
            ) : (
              <Button size="lg" block loading>
                Preparing your publik sign-in
              </Button>
            )}
            {waiting && (
              <div class="row" role="status">
                <span class="spinner" aria-hidden="true" />
                <span class="muted">{note}</span>
              </div>
            )}
            {!waiting && note && (
              <p class="muted" role="status">
                {note}
              </p>
            )}
          </>
        )}
        {state.state !== "unreachable" && (
          <button type="button" class="link-btn" onClick={skip}>
            Skip for now and use Sparrow without AI
          </button>
        )}
        <p class="small muted">
          Signed in to Sparrow as {session.value?.user?.email}.{" "}
          <button type="button" class="link-btn" onClick={signOut}>
            Not you?
          </button>
        </p>
      </div>
    </EntryFrame>
  );
}

export function Unavailable({ offline }) {
  useTitle("Sparrow");
  return (
    <div class="splash">
      <div class="stack" style={{ justifyItems: "center", maxWidth: "520px", padding: "0 20px", textAlign: "center" }}>
        <Mark />
        <h1 style={{ fontSize: "36px" }}>{offline ? "You're offline" : "Almost ready"}</h1>
        <p class="lead">
          {offline ? "Sparrow can't reach its server. Check your connection and try again." : "Sparrow's sign-in isn't switched on for this server yet. Please check back soon."}
        </p>
        <Button icon="refresh" onClick={() => location.reload()}>
          Try again
        </Button>
      </div>
    </div>
  );
}

/** A short wait inside the app: the sparrow waits on its line. */
export function Splash() {
  return (
    <div class="launch" role="status" aria-label="Loading">
      <div class="launch__stage">
        <span class="launch__track" />
        <Bird class="launch__bird launch__bird--idle" />
      </div>
    </div>
  );
}

/**
 * Opening Sparrow: the sparrow sits at the start of a line and hops along it as the app loads,
 * then takes off and flies away as the page fades into the next screen.
 */
export function LaunchScreen({ ready, onDone }) {
  const [phase, setPhase] = useState("load");
  const started = useRef(performance.now());
  useEffect(() => {
    if (!ready) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return onDone();
    let fly;
    const hold = setTimeout(() => {
      setPhase("fly");
      fly = setTimeout(onDone, 720);
    }, Math.max(0, 900 - (performance.now() - started.current)));
    return () => (clearTimeout(hold), clearTimeout(fly));
  }, [ready]);
  return (
    <div class="launch" data-phase={phase} role="status" aria-label="Loading Sparrow" aria-busy={String(phase === "load")}>
      <div class="launch__stage">
        <span class="launch__track">
          <span class="launch__fill" />
        </span>
        <Bird class="launch__bird" />
      </div>
      <p class="launch__word">Sparrow</p>
    </div>
  );
}
