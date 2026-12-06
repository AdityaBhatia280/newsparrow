// The public site's only script: show each video once its file loads; until then, the slot shows "Video coming soon".
// Videos live in sparrow/public/videos/ (hero.mp4, capture.mp4, plan.mp4, answers.mp4).
for (const slot of document.querySelectorAll("[data-video]")) {
  const video = slot.querySelector("video");
  if (!video) continue;
  const ready = () => slot.classList.add("is-ready");
  if (video.readyState >= 2) ready();
  video.addEventListener("loadeddata", ready, { once: true });
  video.addEventListener("error", () => video.remove(), { once: true });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) video.removeAttribute("autoplay"), video.pause?.();
}

// The hero video starts tilted back and flattens as it scrolls into view: --tilt goes from 1 (tilted) to 0 (flat).
const hero = document.querySelector(".video-slot--hero");
if (hero && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  let queued = false;
  const update = () => {
    queued = false;
    const rect = hero.getBoundingClientRect();
    const vh = innerHeight || 800;
    // Fully tilted while its top sits low on the screen; flat once its top reaches the upper fifth.
    const progress = Math.min(1, Math.max(0, (vh * 0.95 - rect.top) / (vh * 0.75)));
    hero.style.setProperty("--tilt", (1 - progress).toFixed(3));
  };
  const onScroll = () => {
    if (!queued) (queued = true), requestAnimationFrame(update);
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  update();
}

// ---------- landing motion: scroll reveals, the statement lighting up, the pointer glow, the top bar ----------
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const landing = document.body.classList.contains("landing");

if (landing && !still && "IntersectionObserver" in window) {
  const mark = (selector, kind, step = 0) =>
    document.querySelectorAll(selector).forEach((el, i) => {
      el.dataset.reveal = kind;
      if (step) el.style.setProperty("--d", `${(i * step).toFixed(2)}s`);
    });
  mark(".stage__chips li", "pop", 0.08);
  mark(".ribbon", "up");
  document.querySelectorAll(".feature").forEach((feature) => {
    const flip = feature.classList.contains("feature--flip");
    feature.querySelector(".feature__text")?.setAttribute("data-reveal", flip ? "right" : "left");
    feature.querySelector(".feature__art")?.setAttribute("data-reveal", "zoom");
  });
  mark(".trust__art", "zoom");
  mark(".trust__text", "right");
  mark(".audience h2", "up");
  mark(".audience__grid li", "up", 0.12);
  mark(".final", "zoom");

  document.documentElement.classList.add("motion");
  const seen = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-in");
        seen.unobserve(entry.target);
      }
    },
    { threshold: 0.15, rootMargin: "0px 0px -6% 0px" },
  );
  document.querySelectorAll("[data-reveal]").forEach((el) => seen.observe(el));

  // The statement: each word lights up as the paragraph scrolls up through the screen.
  const statement = document.querySelector(".statement p");
  if (statement) {
    const full = statement.textContent.trim();
    const safe = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    // Screen readers get the sentence whole; the lit-up words are decoration.
    statement.innerHTML =
      `<span class="visually-hidden">${safe(full)}</span>` +
      full.split(/\s+/).map((w) => `<span class="sw" aria-hidden="true">${safe(w)}</span>`).join(" ");
    const spans = [...statement.querySelectorAll(".sw")];
    let queued = false;
    const light = () => {
      queued = false;
      const r = statement.getBoundingClientRect();
      const vh = innerHeight || 800;
      const progress = Math.min(1, Math.max(0, (vh * 0.85 - r.top) / (r.height + vh * 0.35)));
      const lit = Math.round(progress * spans.length);
      spans.forEach((s, i) => s.classList.toggle("lit", i < lit));
    };
    addEventListener("scroll", () => !queued && ((queued = true), requestAnimationFrame(light)), { passive: true });
    light();
  }
}

// A soft light follows the pointer across the hero.
const heroSection = document.querySelector(".hero");
const glow = heroSection?.querySelector(".hero__glow");
if (glow && !still && matchMedia("(pointer: fine)").matches) {
  let frame = 0;
  heroSection.addEventListener("pointermove", (e) => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const r = heroSection.getBoundingClientRect();
      glow.style.setProperty("--mx", `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
      glow.style.setProperty("--my", `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
    });
  });
}

// The top bar firms up once the page scrolls.
const nav = document.querySelector(".site-nav");
if (nav) {
  const onScrollNav = () => nav.classList.toggle("is-scrolled", scrollY > 8);
  addEventListener("scroll", onScrollNav, { passive: true });
  onScrollNav();
}

// ---------- before launch: "coming soon", a live countdown, and the demo instead of sign-up ----------
// data-launch="soon" means no date yet: coming soon, with no countdown.
const launchWhen = document.documentElement.dataset.launch || "";
if (launchWhen === "soon") document.documentElement.classList.add("prelaunch");
const launchAt = Date.parse(launchWhen);
if (Number.isFinite(launchAt) && Date.now() < launchAt) {
  document.documentElement.classList.add("prelaunch");
  const boxes = document.querySelectorAll("[data-countdown]");
  const pad = (n) => String(n).padStart(2, "0");
  const tick = () => {
    const left = Math.max(0, launchAt - Date.now());
    if (!left) {
      document.documentElement.classList.remove("prelaunch");
      clearInterval(timer);
      return;
    }
    const parts = [["days", Math.floor(left / 86_400_000)], ["hours", Math.floor(left / 3_600_000) % 24], ["min", Math.floor(left / 60_000) % 60], ["sec", Math.floor(left / 1000) % 60]];
    for (const box of boxes)
      box.innerHTML = parts.map(([label, n]) => `<div class="countdown__cell"><span class="countdown__n">${pad(n)}</span><span class="countdown__label">${label}</span></div>`).join("");
  };
  const timer = setInterval(tick, 1000);
  tick();
}
