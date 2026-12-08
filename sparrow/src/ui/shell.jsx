// The workspace frame: a quiet top bar with Sparrow's places, and the account menu.
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { initials } from "../lib/format.js";
import { navigate, route } from "../lib/router.js";
import { refreshSession, session } from "../lib/store.js";
import { theme, toggleTheme } from "../lib/theme.js";
import { Icon, Mark } from "./icons.jsx";

// Leaving the demo: forget it for this tab and go to sign-in.
function leaveDemo() {
  try {
    sessionStorage.removeItem("sparrow.demo");
  } catch {}
  location.assign("/app");
}

const TABS = [
  ["Opportunities", "/app", "bookmark", (p) => p === "/app" || p.startsWith("/app/o/")],
  ["Answers", "/app/answers", "message", (p) => p.startsWith("/app/answers")],
  ["Ask Sparrow", "/app/ask", "sparkles", (p) => p.startsWith("/app/ask")],
  ["Find more", "/app/find", "compass", (p) => p.startsWith("/app/find")],
];

function AvatarMenu() {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const user = session.value?.user || {};
  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !wrap.current?.contains(e.target)) {
        setOpen(false);
        if (e.type === "keydown") wrap.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  useEffect(() => setOpen(false), [route.value.path]);
  const signOut = async () => {
    try {
      await api.post("/api/auth", { action: "sign_out" });
    } catch {}
    await refreshSession();
    navigate("/app", { replace: true });
  };
  return (
    <div class="menu-wrap" ref={wrap}>
      <button type="button" class="avatar-btn" aria-haspopup="menu" aria-expanded={String(open)} aria-label="Account menu" onClick={() => setOpen(!open)}>
        <span class="avatar">{initials(user.name || user.email)}</span>
      </button>
      {open && (
        <div class="menu" role="menu">
          <div class="menu__head">
            <strong>{user.name || "Your account"}</strong>
            <span>{user.email}</span>
          </div>
          <a href="/app/activities" role="menuitem">
            <Icon name="list-ordered" />
            Activities & honors
          </a>
          <a href="/app/extension" role="menuitem">
            <Icon name="download" />
            Extension & phone
          </a>
          <a href="/app/settings#reminders" role="menuitem">
            <Icon name="bell" />
            Reminders & calendar
          </a>
          {user.isAdmin && (
            <a href="/app/admin" role="menuitem">
              <Icon name="chart" />
              Launch dashboard
            </a>
          )}
          <a href="/app/settings" role="menuitem">
            <Icon name="settings" />
            Settings
          </a>
          <a href="/support" role="menuitem" data-native target="_blank" rel="noopener">
            <Icon name="info" />
            Help
          </a>
          <button type="button" role="menuitem" onClick={toggleTheme}>
            <Icon name={theme.value === "light" ? "moon" : "sun"} />
            {theme.value === "light" ? "Dark blue mode" : "Light mode"}
          </button>
          <hr />
          <button type="button" role="menuitem" onClick={signOut}>
            <Icon name="log-out" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const path = route.value.path;
  return (
    <header class="topbar">
      <div class="topbar__inner">
        <div class="topbar__start">
          <a class="brand" href="/app" aria-label="Sparrow, your opportunities">
            <Mark />
            <span>Sparrow</span>
          </a>
          <button
            type="button"
            class="theme-toggle"
            onClick={toggleTheme}
            aria-label={theme.value === "light" ? "Switch to dark blue" : "Switch to light mode"}
            title={theme.value === "light" ? "Switch to dark blue" : "Switch to light mode"}
          >
            <Icon name={theme.value === "light" ? "moon" : "sun"} />
          </button>
        </div>
        <nav class="tabs" aria-label="Sparrow">
          {TABS.map(([text, href, icon, active, badge]) => (
            <a key={href} href={href} class="tabs__item" aria-current={active(path) ? "page" : undefined}>
              <Icon name={icon} />
              <span>{text}</span>
              {badge && <span class="tabs__badge">{badge}</span>}
            </a>
          ))}
        </nav>
        <div class="topbar__end">
          <a class="capture-hint" href="/app/extension" title="Double-tap backslash on any page to save it">
            <kbd>{"\\"}</kbd>
            <kbd>{"\\"}</kbd>
            <span>to capture</span>
          </a>
          <AvatarMenu />
        </div>
      </div>
      {session.value?.demo && (
        <div class="demo-bar">
          <span>You're looking at the demo. Changes stay in this tab, and AI and the extension are off.</span>
          <button type="button" class="btn btn--primary btn--sm" onClick={leaveDemo}>
            Create your free account
          </button>
        </div>
      )}
    </header>
  );
}
