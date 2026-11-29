// Getting the Chrome extension and connecting it to this account.
// The extension's content script runs on Sparrow's own pages: it announces itself, and receives the connection token
// by window.postMessage from this page (same origin only). The token is minted only once the extension is detected.
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { timeAgo } from "../lib/format.js";
import { useApi, useTitle } from "../lib/hooks.js";
import { toast } from "../lib/store.js";
import { Bird } from "../ui/demo.jsx";
import { Icon } from "../ui/icons.jsx";
import { Button, IconButton, Notice } from "../ui/kit.jsx";

/** Watches for the Sparrow extension on this page. Returns its version, or null. */
export function useExtension() {
  const [version, setVersion] = useState(() => document.documentElement.dataset.sparrowExtension || null);
  useEffect(() => {
    if (version) return;
    const onMessage = (e) => {
      if (e.source === window && e.origin === location.origin && e.data?.source === "sparrow-extension" && e.data.type === "hello")
        setVersion(String(e.data.version || "1"));
    };
    addEventListener("message", onMessage);
    window.postMessage({ source: "sparrow-web", type: "ping" }, location.origin);
    const t = setInterval(() => {
      const v = document.documentElement.dataset.sparrowExtension;
      if (v) setVersion(v);
    }, 700);
    return () => {
      removeEventListener("message", onMessage);
      clearInterval(t);
    };
  }, [version]);
  return version;
}

function browserLabel() {
  const ua = navigator.userAgent;
  const os = /CrOS/.test(ua) ? "Chromebook" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "computer";
  const browser = /Edg\//.test(ua) ? "Edge" : /Brave/.test(ua) ? "Brave" : "Chrome";
  return `${browser} on ${os}`;
}

/** Connects the installed extension to this account. */
export function ConnectExtension({ onConnected, compact }) {
  const version = useExtension();
  const connections = useApi("/api/extension/connections");
  const [state, setState] = useState("idle"); // idle | connecting | connected | failed
  const pending = useRef(null);
  const connected = state === "connected";

  useEffect(() => {
    const onMessage = (e) => {
      if (e.source !== window || e.origin !== location.origin || e.data?.source !== "sparrow-extension") return;
      if (e.data.type === "connected" && pending.current) {
        clearTimeout(pending.current.timer);
        pending.current = null;
        setState("connected");
        connections.reload();
        onConnected?.();
      }
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, []);

  const connect = async () => {
    setState("connecting");
    try {
      const r = await api.post("/api/extension/connect", { label: browserLabel() });
      const timer = setTimeout(async () => {
        // The extension didn't confirm, so the token is withdrawn.
        pending.current = null;
        await api.del(`/api/extension/connections/${r.connection.id}`).catch(() => {});
        setState("failed");
      }, 5000);
      pending.current = { id: r.connection.id, timer };
      window.postMessage({ source: "sparrow-web", type: "connect", token: r.token, apiOrigin: location.origin }, location.origin);
    } catch (e) {
      toast(e.message, "bad");
      setState("idle");
    }
  };

  if (!version)
    return (
      <div class="stack">
        <Notice icon="info">Install the extension first. This page notices it as soon as it's added; you may need to refresh.</Notice>
      </div>
    );
  return (
    <div class="stack">
      {connected ? (
        <Notice tone="ok" icon="circle-check">
          Connected. Double-tap <kbd>Shift</kbd> on any opportunity page to save it.
        </Notice>
      ) : (
        <div class="row">
          <Button size={compact ? undefined : "lg"} icon="link" loading={state === "connecting"} onClick={connect}>
            Connect this browser
          </Button>
          <span class="muted small">Extension {version} found.</span>
        </div>
      )}
      {state === "failed" && <Notice tone="bad">The extension didn't answer. Refresh this page and try again.</Notice>}
    </div>
  );
}

export function InstallSteps() {
  return (
    <ol class="list-reset install-steps">
      <li>
        <span class="install-steps__n">1</span>
        <div>
          <strong>Download the extension</strong>
          <p class="muted small">A small .zip file.</p>
          <a class="btn btn--primary btn--sm" href="/sparrow-extension.zip" download data-native>
            <Icon name="download" /> Download for Chrome
          </a>
        </div>
      </li>
      <li>
        <span class="install-steps__n">2</span>
        <div>
          <strong>Unzip it</strong>
          <p class="muted small">Keep the unzipped folder somewhere it won't be deleted, such as Documents.</p>
        </div>
      </li>
      <li>
        <span class="install-steps__n">3</span>
        <div>
          <strong>Load it in Chrome</strong>
          <p class="muted small">
            Open <span class="mono">chrome://extensions</span>, turn on <b>Developer mode</b> (top right), click <b>Load unpacked</b>, and pick the unzipped folder.
          </p>
        </div>
      </li>
      <li>
        <span class="install-steps__n">4</span>
        <div>
          <strong>Come back here and connect</strong>
          <p class="muted small">Pin Sparrow from the puzzle-piece menu so it's one click away.</p>
        </div>
      </li>
    </ol>
  );
}

export function ExtensionPage() {
  useTitle("Chrome extension");
  const connections = useApi("/api/extension/connections");
  const list = connections.data?.connections || [];
  const revoke = async (id) => {
    await api.del(`/api/extension/connections/${id}`).catch(() => {});
    connections.reload();
    toast("Disconnected.");
  };
  return (
    <div class="stack stack--xl">
      <header class="page-head reveal">
        <div class="stack">
          <p class="kicker">Chrome extension</p>
          <h1 tabIndex={-1}>See it once. Sparrow keeps it.</h1>
          <p class="lead">On any program, competition or scholarship page, double-tap Shift. Sparrow saves the page, reads its deadline, steps and questions, and puts it in your list.</p>
        </div>
      </header>

      <section class="night ext-hero reveal" aria-label="How capturing works">
        <div class="ext-hero__keys">
          <kbd class="kbd--dark kbd--xl">Shift</kbd>
          <kbd class="kbd--dark kbd--xl">Shift</kbd>
        </div>
        <ul class="list-reset ext-hero__ways">
          <li>
            <strong>Double-tap Shift</strong>
            <span>on any web page</span>
          </li>
          <li>
            <strong>Alt + Shift + S</strong>
            <span>works on every page</span>
          </li>
          <li>
            <strong>Click the Sparrow icon</strong>
            <span>in Chrome's toolbar</span>
          </li>
        </ul>
        <Bird class="ext-hero__bird" />
      </section>

      <div class="ext-grid">
        <section class="glass glass--lg stack stack--lg" aria-labelledby="install-title">
          <h2 id="install-title" class="h-sub">
            Install
          </h2>
          <InstallSteps />
          <p class="tiny muted">Works in Chrome, Edge, Brave and on Chromebooks. A Chrome Web Store version is on the way.</p>
        </section>
        <section class="glass glass--lg stack stack--lg" aria-labelledby="connect-title">
          <h2 id="connect-title" class="h-sub">
            Connect
          </h2>
          <ConnectExtension onConnected={connections.reload} />
          {list.length > 0 && (
            <div class="stack stack--sm">
              <p class="kicker">Connected browsers</p>
              <ul class="list-reset conn-list">
                {list.map((c) => (
                  <li key={c.id}>
                    <Icon name="globe" />
                    <div class="grow">
                      <strong>{c.label}</strong>
                      <span class="tiny muted">{c.lastUsedAt ? `Last used ${timeAgo(c.lastUsedAt)}` : `Connected ${timeAgo(c.createdAt)}`}</span>
                    </div>
                    <IconButton icon="x" label={`Disconnect ${c.label}`} onClick={() => revoke(c.id)} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div class="stack stack--sm">
            <p class="kicker">What it sends</p>
            <p class="small muted">
              Only when you capture: the page's address, title, visible text and the questions in its forms. Sparrow never reads pages on its own, and never fills in or submits anything.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
