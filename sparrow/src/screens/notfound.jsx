import { useTitle } from "../lib/hooks.js";
import { Bird } from "../ui/demo.jsx";
import { Button } from "../ui/kit.jsx";

export function NotFound() {
  useTitle("Not found");
  return (
    <section class="notfound night reveal">
      <Bird class="notfound__bird" />
      <p class="kicker" style={{ color: "var(--od-60)" }}>404</p>
      <h1 tabIndex={-1}>This page flew off</h1>
      <p class="muted">Your saved opportunities are right where you left them.</p>
      <Button variant="haze" href="/app" icon="arrow-left">
        Back to your list
      </Button>
    </section>
  );
}
