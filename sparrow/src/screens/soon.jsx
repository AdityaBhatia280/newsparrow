// Extracurriculars: a searchable database of programs, competitions and scholarships. Coming soon; this shows a blurred
// preview of the layout (no real listings are shown or implied).
import { useTitle } from "../lib/hooks.js";
import { Icon } from "../ui/icons.jsx";

const PREVIEW = [
  ["Research", "Summer research program", "Grades 10–11 · Free"],
  ["Competition", "National science competition", "Grades 9–12 · Online"],
  ["Program", "Engineering summer camp", "Grades 9–11 · In person"],
  ["Scholarship", "Community leadership award", "Seniors · $2,500"],
  ["Internship", "Hospital volunteer internship", "Grades 11–12 · Local"],
  ["Club", "Coding club starter kit", "All grades · Free"],
];

export function Extracurriculars() {
  useTitle("Extracurriculars");
  return (
    <div class="stack stack--xl">
      <header class="page-head reveal">
        <div class="stack">
          <p class="kicker">Extracurriculars</p>
          <h1 tabIndex={-1}>Find what's worth doing</h1>
          <p class="lead">A database of programs, competitions, research and scholarships, matched to you. Save any of them to your list in one click.</p>
        </div>
      </header>
      <section class="soon" aria-label="Extracurriculars database, coming soon">
        <div class="soon__preview" aria-hidden="true">
          <div class="soon__filters">
            {["All", "Research", "Competitions", "Summer", "Scholarships", "Free"].map((f) => (
              <span key={f} class="chip">
                {f}
              </span>
            ))}
          </div>
          <div class="soon__grid">
            {PREVIEW.map(([kind, title, meta]) => (
              <div key={title} class="glass soon__card">
                <span class="tag tag--blue">{kind}</span>
                <strong>{title}</strong>
                <span class="muted small">{meta}</span>
              </div>
            ))}
          </div>
        </div>
        <div class="soon__badge">
          <Icon name="sparkles" />
          <strong>Coming soon</strong>
          <span class="muted small">Until then, save anything you find with the extension, a link, or a video.</span>
        </div>
      </section>
    </div>
  );
}
