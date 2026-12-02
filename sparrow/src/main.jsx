import { render } from "preact";
import "./styles/app.css";
import { App } from "./app.jsx";
import { prefetch, setTransport } from "./lib/api.js";
import { navigate } from "./lib/router.js";
import { refreshSession } from "./lib/store.js";
import { keepClip } from "./screens/clip.jsx";

keepClip();

// Shared from a phone (the Share menu, or the iPhone Shortcut): keep the link for the Opportunities screen, which opens
// it once the person is signed in, and show the app's home address.
if (location.pathname.replace(/\/+$/, "") === "/app/share") {
  const q = new URLSearchParams(location.search);
  try {
    sessionStorage.setItem("sparrow.share", JSON.stringify({ url: q.get("url"), text: q.get("text"), title: q.get("title") }));
  } catch {}
  history.replaceState(null, "", "/app");
}

// The demo: /app?demo=1 turns it on for this tab; its requests are answered in the browser.
const params = new URLSearchParams(location.search);
let demo = false;
try {
  if (params.get("demo") === "1") sessionStorage.setItem("sparrow.demo", "1");
  demo = sessionStorage.getItem("sparrow.demo") === "1";
} catch {}
if (params.has("demo")) history.replaceState(null, "", location.pathname);
if (demo) setTransport((await import("./lib/demo.js")).demoApi);

refreshSession();
// Ask for the first screen's data at the same time as the session, instead of one after the other.
const FIRST = { "/app": ["/api/captures", "/api/extension/connections"], "/app/answers": ["/api/answers"], "/app/settings": ["/api/wallet", "/api/profile"] };
if (!demo) for (const path of FIRST[location.pathname.replace(/\/+$/, "")] || []) prefetch(path);
render(<App />, document.getElementById("root"));

// "Open in Sparrow" from the extension in another tab: it reuses this tab and asks for the page here.
window.addEventListener("message", (e) => {
  if (e.origin !== location.origin || e.data?.source !== "sparrow-extension" || e.data.type !== "navigate") return;
  if (typeof e.data.path === "string" && /^\/app(\/[\w-]*)*$/.test(e.data.path)) navigate(e.data.path);
});

// Keep counting an open visit (publik's active_session) while the tab is visible, without any content.
setInterval(() => {
  if (!demo && document.visibilityState === "visible" && document.querySelector(".topbar")) fetch("/api/ping", { credentials: "same-origin" }).catch(() => {});
}, 10 * 60_000);
