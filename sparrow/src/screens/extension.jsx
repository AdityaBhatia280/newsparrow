// Getting the browser extension and connecting it to this account.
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
import { BookmarkButton } from "./clip.jsx";

/** Watches for the Sparrow extension on this page. Returns its version, or null. */
export function useExtension() {
  const [version, setVersion] = useState(() => document.documentElement.dataset.sparrowExtension || null);
  useEffect(() => {
    if (version) return;
    const onMessage = (e) => {
      if (e.origin === location.origin && e.data?.source === "sparrow-extension" && e.data.type === "hello")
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
      if (e.origin !== location.origin || e.data?.source !== "sparrow-extension") return;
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
          Connected. Double-tap <kbd>{"\\"}</kbd> (backslash) on any opportunity page to save it.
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

/** Which browser this is, for install instructions. Everything but Firefox and Safari is Chromium-based. */
export function browserKind() {
  const ua = navigator.userAgent;
  if (/Firefox\//.test(ua)) return { id: "firefox", name: "Firefox" };
  if (/Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg/.test(ua)) return { id: "safari", name: "Safari" };
  const name = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Vivaldi/.test(ua) ? "Vivaldi" : navigator.brave ? "Brave" : "Chrome";
  const page = { Edge: "edge://extensions", Opera: "opera://extensions", Vivaldi: "vivaldi://extensions", Brave: "brave://extensions" }[name] || "chrome://extensions";
  return { id: "chromium", name, page };
}

function Step({ n, title, children }) {
  return (
    <li>
      <span class="install-steps__n">{n}</span>
      <div>
        <strong>{title}</strong>
        {children}
      </div>
    </li>
  );
}

/** Store listings. Once one is published, put its link here and that browser gets a one-click "Add" button. */
export const STORE_LINKS = {
  chrome: "https://chromewebstore.google.com/detail/sparrow-save-opportunitie/fdhjpgchmlaimbkpgaihmfilbidhfgkl", // Chrome Web Store (also Brave, Opera, Vivaldi, Arc)
  edge: null, // Edge Add-ons
  firefox: null, // Firefox Add-ons
};

export function InstallSteps() {
  const b = browserKind();
  const store = b.id === "firefox" ? STORE_LINKS.firefox : b.name === "Edge" ? STORE_LINKS.edge || STORE_LINKS.chrome : b.id === "chromium" ? STORE_LINKS.chrome : null;
  if (store)
    return (
      <div class="stack">
        <Button size="lg" href={store} icon="plus">
          Add to {b.name}
        </Button>
        <p class="muted small">Then come back here and connect it.</p>
      </div>
    );
  if (b.id === "safari")
    return (
      <Notice icon="info">
        Safari isn't supported yet. Use Chrome, Edge, Brave, Opera or Firefox to capture pages, or paste links into Sparrow from Safari.
      </Notice>
    );
  if (b.id === "firefox")
    return (
      <ol class="list-reset install-steps">
        <Step n="1" title="Download the extension for Firefox">
          <p class="muted small">A small .zip file. Don't unzip it.</p>
          <a class="btn btn--primary btn--sm" href="/sparrow-extension-firefox.zip" download data-native>
            <Icon name="download" /> Download for Firefox
          </a>
        </Step>
        <Step n="2" title="Load it in Firefox">
          <p class="muted small">
            Open <span class="mono">about:debugging#/runtime/this-firefox</span>, click <b>Load Temporary Add-on</b>, and pick the .zip you downloaded.
          </p>
        </Step>
        <Step n="3" title="Allow it on websites">
          <p class="muted small">
            In the puzzle-piece menu, click Sparrow's gear, choose <b>Always allow on all websites</b>, so the shortcut works everywhere.
          </p>
        </Step>
        <Step n="4" title="Come back here and connect">
          <p class="muted small">Firefox removes test add-ons when it restarts until Sparrow is published on Firefox Add-ons; repeat step 2 if it disappears.</p>
        </Step>
      </ol>
    );
  return (
    <ol class="list-reset install-steps">
      <Step n="1" title={`Download the extension for ${b.name}`}>
        <p class="muted small">A small .zip file.</p>
        <a class="btn btn--primary btn--sm" href="/sparrow-extension.zip" download data-native>
          <Icon name="download" /> Download for {b.name}
        </a>
      </Step>
      <Step n="2" title="Unzip it">
        <p class="muted small">Keep the unzipped folder somewhere it won't be deleted, such as Documents.</p>
      </Step>
      <Step n="3" title={`Load it in ${b.name}`}>
        <p class="muted small">
          Open <span class="mono">{b.page}</span>, turn on <b>Developer mode</b>, click <b>Load unpacked</b>, and pick the unzipped folder.
        </p>
      </Step>
      <Step n="4" title="Come back here and connect">
        <p class="muted small">Pin Sparrow from the extensions menu so it's one click away.</p>
      </Step>
    </ol>
  );
}

export function ExtensionPage() {
  useTitle("Browser extension");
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
          <p class="kicker">Browser extension</p>
          <h1 tabIndex={-1}>See it once. Sparrow keeps it.</h1>
          <p class="lead">On any program, competition or scholarship page, tap backslash ( {"\\"} ) twice. Sparrow saves the page, reads its deadline, steps and questions, and puts it in your list.</p>
        </div>
      </header>

      <section class="night ext-hero reveal" aria-label="How capturing works">
        <div class="ext-hero__keys">
          <kbd class="kbd--dark kbd--xl">{"\\"}</kbd>
          <kbd class="kbd--dark kbd--xl">{"\\"}</kbd>
        </div>
        <ul class="list-reset ext-hero__ways">
          <li>
            <strong>Double-tap backslash</strong>
            <span>on any web page; pick another shortcut in Sparrow's menu</span>
          </li>
          <li>
            <strong>Alt + Shift + S</strong>
            <span>works on every page</span>
          </li>
          <li>
            <strong>Click the Sparrow icon</strong>
            <span>in your browser's toolbar</span>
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
          <p class="tiny muted">Works in Chrome, Edge, Brave, Opera, Vivaldi, Arc, Firefox and on Chromebooks. Other browsers: <a href="/sparrow-extension.zip" download data-native>Chrome-family zip</a> · <a href="/sparrow-extension-firefox.zip" download data-native>Firefox zip</a>.</p>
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
              Only when you capture: the page's address, title, visible text and the questions in its forms. Sparrow never reads pages on its own. The application helper (Alt+Shift+A, or the toolbar menu) puts an answer into a box only when you press Insert, or fills the page's empty boxes when you press Fill this page for review. It outlines what it filled, never overwrites your text, and never ticks boxes or submits anything.
            </p>
          </div>
        </section>
      </div>
      <section class="glass glass--lg stack" aria-labelledby="bookmark-title">
        <h2 id="bookmark-title" class="h-sub">
          No extension? Use the bookmark
        </h2>
        <BookmarkButton />
      </section>
      <PhoneSetup />
    </div>
  );
}

const SHARE_URL = `${location.origin}/app/share?url=`;

/** Sharing from TikTok, Instagram or YouTube on a phone: Android's Share menu, or an iPhone Shortcut. */
function PhoneSetup() {
  return (
    <section class="stack stack--lg" aria-labelledby="phone-title">
      <div class="stack stack--sm">
        <h2 id="phone-title">On your phone</h2>
        <p class="muted">See a "top 10 programs" video? Share it to Sparrow. It finds every program the video names and adds them to your list.</p>
      </div>
      <div class="ext-grid">
        <section class="glass glass--lg stack" aria-labelledby="android-title">
          <h3 id="android-title">Android</h3>
          <ol class="list-reset install-steps">
            <li>
              <span class="install-steps__n">1</span>
              <div>
                <strong>Install Sparrow</strong>
                <p class="muted small">Open sparrow.college/app in Chrome, tap the ⋮ menu, then <b>Install app</b> (or <b>Add to Home screen</b>).</p>
              </div>
            </li>
            <li>
              <span class="install-steps__n">2</span>
              <div>
                <strong>Share a video to it</strong>
                <p class="muted small">In TikTok, Instagram or YouTube, tap <b>Share</b>, then <b>Sparrow</b>.</p>
              </div>
            </li>
          </ol>
        </section>
        <section class="glass glass--lg stack" aria-labelledby="iphone-title">
          <h3 id="iphone-title">iPhone</h3>
          <ol class="list-reset install-steps">
            <li>
              <span class="install-steps__n">1</span>
              <div>
                <strong>Make a Shortcut</strong>
                <p class="muted small">
                  In the <b>Shortcuts</b> app, tap <b>+</b>. Tap the shortcut's name and choose <b>Show in Share Sheet</b>; set it to receive <b>URLs</b>.
                </p>
              </div>
            </li>
            <li>
              <span class="install-steps__n">2</span>
              <div>
                <strong>Add two actions</strong>
                <p class="muted small">
                  First <b>URL Encode</b>, set to encode <b>Shortcut Input</b>. Then <b>Open URLs</b>: type this address, and right after it insert <b>URL Encoded Text</b>:
                </p>
                <code class="share-url">{SHARE_URL}</code>
              </div>
            </li>
            <li>
              <span class="install-steps__n">3</span>
              <div>
                <strong>Name it "Save to Sparrow"</strong>
                <p class="muted small">Now in TikTok, Instagram or YouTube: <b>Share</b>, then <b>Save to Sparrow</b>.</p>
              </div>
            </li>
          </ol>
        </section>
      </div>
    </section>
  );
}
