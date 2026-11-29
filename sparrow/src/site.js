// The public site's only script: show each video once its file loads; until then, the slot shows "Video coming soon".
// Videos live in sparrow/public/videos/ (hero.mp4, capture.mp4, plan.mp4, answers.mp4, colleges.mp4).
for (const slot of document.querySelectorAll("[data-video]")) {
  const video = slot.querySelector("video");
  if (!video) continue;
  const ready = () => slot.classList.add("is-ready");
  if (video.readyState >= 2) ready();
  video.addEventListener("loadeddata", ready, { once: true });
  video.addEventListener("error", () => video.remove(), { once: true });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) video.removeAttribute("autoplay"), video.pause?.();
}
