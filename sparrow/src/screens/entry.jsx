// Before the workspace: Google sign-in, the required "Sign in with publik" gate, and the unavailable state.
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { openPublikFrame } from "../lib/publik.js";
import { useTitle } from "../lib/hooks.js";
import { confirmAction, refreshSession, session, toast } from "../lib/store.js";
import { GoogleG, Icon, Mark } from "../ui/icons.jsx";
import { Button, Check, Notice } from "../ui/kit.jsx";
import { Bird, VideoSlot } from "../ui/demo.jsx";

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

/** Days, hours, minutes and seconds until `target`, ticking every second; reloads the page when it reaches zero. */
export function Countdown({ target }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= target) {
        clearInterval(id);
        setTimeout(() => location.reload(), 800);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [target]);
  const left = Math.max(0, target - now);
  const parts = [
    ["days", Math.floor(left / 86_400_000)],
    ["hours", Math.floor(left / 3_600_000) % 24],
    ["min", Math.floor(left / 60_000) % 60],
    ["sec", Math.floor(left / 1000) % 60],
  ];
  return (
    <div class="countdown" role="timer" aria-label={`${parts[0][1]} days, ${parts[1][1]} hours and ${parts[2][1]} minutes until Sparrow opens`}>
      {parts.map(([label, n]) => (
        <div class="countdown__cell" key={label}>
          <span class="countdown__n">{String(n).padStart(2, "0")}</span>
          <span class="countdown__label">{label}</span>
        </div>
      ))}
    </div>
  );
}

/** Before launch: the countdown and the demo. Team sign-in stays one click away for Sparrow's admins. */
function ComingSoon({ launchAt, onTeam }) {
  useTitle("Sparrow opens Saturday");
  return (
    <EntryFrame aside={<VideoSlot name="hero" label="Sparrow saving an opportunity from a web page" class="entry__video" />}>
      <div class="stack stack--lg">
        <div class="stack">
          <p class="kicker">Coming soon</p>
          <h1 tabIndex={-1}>
            Sparrow opens <span class="hl">Saturday</span>
          </h1>
          <p class="lead">December 5 at 7:00 PM Central. Until then, try the demo: it's the whole app with sample opportunities.</p>
        </div>
        <Countdown target={launchAt} />
        <a class="btn btn--primary btn--lg btn--block" href="/app?demo=1" data-native>
          Try the demo
        </a>
        <button type="button" class="link-btn" onClick={onTeam}>
          Sparrow team? Sign in
        </button>
      </div>
    </EntryFrame>
  );
}

export function SignIn() {
  const launchAt = session.value?.launchAt || 0;
  const [team, setTeam] = useState(false);
  if (launchAt > Date.now() && !team) return <ComingSoon launchAt={launchAt} onTeam={() => setTeam(true)} />;
  return <SignInForm prelaunch={launchAt > Date.now()} />;
}

function SignInForm({ prelaunch }) {
  useTitle("Sign in");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => {
    const q = new URLSearchParams(location.search);
    if (q.has("prelaunch")) return "Sparrow opens Saturday, December 5 at 7 PM Central. Until then, only the Sparrow team can sign in.";
    return q.has("auth") ? "Sign-in didn't finish. Please try again." : "";
  });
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
    <EntryFrame aside={<VideoSlot name="hero" label="Sparrow saving an opportunity from a web page" class="entry__video" />}>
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
        <a class="btn btn--ghost btn--block" href="/app?demo=1" data-native>
          Just looking? Try the demo
        </a>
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
  const embedUrl = session.value?.publik?.embedUrl || null;

  // Sign in inside a frame over this page: no tab opens, and nobody lands on publik's own site.
  // When the frame closes, Sparrow asks publik once and continues. Without the frame, the link (with return_to) is used.
  const signInHere = async (e) => {
    if (!embedUrl) return start();
    e.preventDefault();
    clearTimeout(timer.current);
    setWaiting(true);
    setNote("Sign in with publik in the window over this page.");
    const opened = await openPublikFrame(embedUrl);
    if (!opened) {
      location.assign(href);
      return;
    }
    const r = await api.get("/api/publik/status").catch(() => null);
    if (r?.state === "claimed") {
      await refreshSession();
      return;
    }
    setWaiting(false);
    setNote("You're not signed in with publik yet. Click Sign in with publik to try again.");
  };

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
      body: "Without publik, Sparrow's AI features are off: it won't read pages for deadlines and questions, or draft answers. Saving opportunities, checklists and your answer bank all still work. You can connect publik any time from Settings.",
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
            <p class="lead">This app uses your publik account. Click Sign in with publik and sign in right here. Sparrow continues as soon as you're signed in.</p>
            {href ? (
              <Button href={href} size="lg" block iconRight={embedUrl ? undefined : "arrow-up-right"} onClick={signInHere} disabled={waiting && !!embedUrl}>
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
        {(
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

/** A short wait inside the app: the sparrow sits on its line. */
export function Splash() {
  return (
    <div class="launch" role="status" aria-label="Loading">
      <div class="launch__stage">
        <span class="launch__track" />
        <span class="launch__bird">
          <Bird class="launch__mark" />
        </span>
      </div>
    </div>
  );
}

/**
 * Opening Sparrow. The line fills with real progress: steady while the app loads, then quickly to the end once it's
 * ready. The sparrow sits at the start and moves along with it; every so often it opens its wings, lifts off a little
 * and lands again. At the end of the line it launches and flies away as the screen fades.
 */
export function LaunchScreen({ ready, onDone }) {
  const [phase, setPhase] = useState("load"); // load | fly
  const [trying, setTrying] = useState(false);
  const stage = useRef(null);
  const readyRef = useRef(ready);
  readyRef.current = ready;

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // With reduced motion, go straight in as soon as the app is ready.
  useEffect(() => {
    if (still && ready) onDone();
  }, [ready]);

  useEffect(() => {
    if (still) return;
    let p = 0;
    let raf;
    let last = performance.now();
    const start = last;
    const tick = (now) => {
      const dt = Math.min(64, now - last) / 1000;
      last = now;
      // While loading, creep toward 85% and slow down near it; once ready, finish in about a third of a second.
      const target = readyRef.current ? 1 : 0.85 * (1 - Math.exp(-(now - start) / 1600));
      p += (target - p) * Math.min(1, dt * (readyRef.current ? 16 : 2.6));
      if (readyRef.current && target - p < 0.004) p = 1;
      stage.current?.style.setProperty("--p", p.toFixed(4));
      if (p >= 1) {
        setPhase("fly");
        setTimeout(onDone, 420);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Every so often while waiting: open the wings, lift off a little, land again.
  useEffect(() => {
    if (phase !== "load") return;
    let off;
    const first = setTimeout(() => setTrying(true), 700);
    const every = setInterval(() => {
      setTrying(true);
      off = setTimeout(() => setTrying(false), 650);
    }, 1500);
    const firstOff = setTimeout(() => setTrying(false), 1350);
    return () => (clearTimeout(first), clearTimeout(firstOff), clearInterval(every), clearTimeout(off));
  }, [phase]);

  return (
    <div class="launch" data-phase={phase} role="status" aria-label="Loading Sparrow" aria-busy={String(phase === "load")}>
      <div class="launch__stage" ref={stage}>
        <span class="launch__track">
          <span class="launch__fill" />
        </span>
        <span class={`launch__bird ${trying && phase === "load" ? "is-trying" : ""}`}>
          <Bird class="launch__mark" />
        </span>
      </div>
      <p class="launch__word">Sparrow</p>
    </div>
  );
}
