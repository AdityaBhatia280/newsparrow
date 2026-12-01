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
