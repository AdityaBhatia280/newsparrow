import { render } from "preact";
import "./styles/app.css";
import { App } from "./app.jsx";
import { refreshSession } from "./lib/store.js";

render(<App />, document.getElementById("root"));
refreshSession();

// Keep counting an open visit (publik's active_session) while the tab is visible, without any content.
setInterval(() => {
  if (document.visibilityState === "visible" && document.querySelector(".topbar")) fetch("/api/ping", { credentials: "same-origin" }).catch(() => {});
}, 10 * 60_000);
