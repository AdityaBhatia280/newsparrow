import { useEffect, useState } from "preact/hooks";
import { match, route } from "./lib/router.js";
import { session } from "./lib/store.js";
import { ConfirmHost, Toasts } from "./ui/kit.jsx";
import { TopBar } from "./ui/shell.jsx";
import { Answers } from "./screens/answers.jsx";
import { Assistant } from "./screens/assistant.jsx";
import { LaunchScreen, PublikGate, SignIn, Splash, Unavailable } from "./screens/entry.jsx";
import { ExtensionPage } from "./screens/extension.jsx";
import { Clip, hasClip } from "./screens/clip.jsx";
import { Extracurriculars } from "./screens/soon.jsx";
import { navigate } from "./lib/router.js";
import { NotFound } from "./screens/notfound.jsx";
import { Onboarding } from "./screens/onboarding.jsx";
import { Opportunities, Opportunity } from "./screens/opportunities.jsx";
import { Settings } from "./screens/settings.jsx";

const ROUTES = [
  ["/app", () => <Opportunities />],
  ["/app/o/:id", (p) => <Opportunity key={p.id} id={p.id} />],
  ["/app/answers", () => <Answers />],
  ["/app/ask", () => <Assistant />],
  ["/app/extracurriculars", () => <Extracurriculars />],
  ["/app/clip", () => <Clip />],
  ["/app/extension", () => <ExtensionPage />],
  ["/app/settings", () => <Settings />],
];

function Workspace() {
  const path = route.value.path;
  // A page saved with the bookmark before signing in: pick it up once the person is in.
  useEffect(() => {
    if (path === "/app" && hasClip()) navigate("/app/clip", { replace: true });
  }, []);
  useEffect(() => {
    // Move focus to the new page's heading for screen readers and keyboard users.
    const t = setTimeout(() => document.querySelector("#main h1")?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(t);
  }, [path]);
  let screen = <NotFound />;
  for (const [pattern, render] of ROUTES) {
    const params = match(pattern, path);
    if (params) {
      screen = render(params);
      break;
    }
  }
  return (
    <>
      <a class="skip-link" href="#main" data-native onClick={(e) => (e.preventDefault(), document.getElementById("main")?.focus())}>
        Skip to content
      </a>
      {path !== "/app/clip" && <TopBar />}
      <main id="main" class={path === "/app/clip" ? "page page--clip" : "page"} tabIndex={-1}>
        {screen}
      </main>
    </>
  );
}

export function App() {
  const s = session.value;
  // The opening animation plays once per tab; later loads go straight in.
  const [launched, setLaunched] = useState(() => {
    try {
      return sessionStorage.getItem("sparrow.launched") === "1";
    } catch {
      return false;
    }
  });
  const finishLaunch = () => {
    try {
      sessionStorage.setItem("sparrow.launched", "1");
    } catch {}
    setLaunched(true);
  };
  let body;
  if (!launched) body = <LaunchScreen ready={!!s} onDone={finishLaunch} />;
  else if (!s) body = <Splash />;
  else if (s.offline) body = <Unavailable offline />;
  else if (!s.configured) body = <Unavailable />;
  else if (!s.authenticated) body = <SignIn />;
  else if (s.publik?.state !== "claimed" && !s.demo) body = <PublikGate key={s.publik?.state} />;
  else if (!s.profile?.onboarded) body = <Onboarding />;
  else body = <Workspace />;
  return (
    <>
      {body}
      <Toasts />
      <ConfirmHost />
    </>
  );
}
