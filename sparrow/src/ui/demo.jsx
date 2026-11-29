// An illustration of a capture, on a loop: double-tap Ctrl on a page, the sparrow sweeps across it,
// and the opportunity lands in Sparrow with its deadline, steps and questions. The page shown is an example.
import { useState } from "preact/hooks";
import { Icon } from "./icons.jsx";

export function Bird({ class: cls = "bird" }) {
  return (
    <svg class={cls} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M6 24 30 33 58 10 44 40 22 52 27 37Z" fill="currentColor" />
      <path d="M30 33 44 40 58 10Z" fill="currentColor" opacity=".55" />
    </svg>
  );
}

export function CaptureDemo({ compact }) {
  return (
    <div class={compact ? "demo demo--compact" : "demo"} role="img" aria-label="A student double-taps Ctrl on a program page and Sparrow saves it with its deadline, steps and essay question.">
      <div class="demo__keys" aria-hidden="true">
        <kbd>Ctrl</kbd>
        <kbd>Ctrl</kbd>
      </div>
      <div class="demo__browser" aria-hidden="true">
        <div class="demo__chrome">
          <i />
          <i />
          <i />
          <span>example.edu/summer-research/apply</span>
        </div>
        <div class="demo__page">
          <span class="demo__eyebrow">Summer 2027 · Grades 10–11</span>
          <strong>Summer Research Program</strong>
          <span class="demo__line" />
          <span class="demo__line demo__line--short" />
          <span class="demo__hl">Applications due March 15</span>
          <span class="demo__line" />
          <span class="demo__hl demo__hl--2">Why do you want to do research? (250 words)</span>
          <span class="demo__line demo__line--short" />
          <span class="demo__scan" />
        </div>
      </div>
      <Bird class="demo__bird" />
      <div class="demo__card" aria-hidden="true">
        <span class="demo__saved">
          <Icon name="circle-check" size={15} /> Saved to Sparrow
        </span>
        <strong>Summer Research Program</strong>
        <div class="demo__facts">
          <span>
            <Icon name="calendar" size={14} /> Mar 15
          </span>
          <span>
            <Icon name="list-checks" size={14} /> 4 steps
          </span>
          <span>
            <Icon name="message" size={14} /> 1 question
          </span>
        </div>
        <span class="demo__draft">Draft ready from your answer bank</span>
      </div>
    </div>
  );
}

/** A plain video from sparrow/public/videos/, or "Video coming soon" until the file is added. */
export function VideoSlot({ name, label, class: cls = "" }) {
  const [ready, setReady] = useState(false);
  const [missing, setMissing] = useState(false);
  return (
    <div class={`video-slot ${ready ? "is-ready" : ""} ${cls}`}>
      {!missing && (
        <video src={`/videos/${name}.mp4`} muted loop playsInline autoPlay preload="metadata" aria-label={label} onLoadedData={() => setReady(true)} onError={() => setMissing(true)} />
      )}
      <div class="video-slot__empty" aria-hidden="true">
        <span class="video-slot__play" />
        <span>Video coming soon</span>
      </div>
    </div>
  );
}

/** A side-view sparrow with a wing that can open, for the loading screen. */
export function PerchBird({ class: cls = "" }) {
  return (
    <svg class={`perch ${cls}`} viewBox="0 0 64 48" aria-hidden="true">
      <defs>
        <linearGradient id="perch-body" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#3b82f6" />
          <stop offset="1" stop-color="#1d4ed8" />
        </linearGradient>
        <linearGradient id="perch-wing" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#93c5fd" />
          <stop offset="1" stop-color="#3b82f6" />
        </linearGradient>
      </defs>
      <g class="perch__legs" stroke="#1e3a8a" stroke-width="1.6" stroke-linecap="round">
        <line x1="28" y1="38" x2="27" y2="45" />
        <line x1="33" y1="38" x2="34" y2="45" />
      </g>
      <path d="M4 29 17 25 15 33Z" fill="#1d4ed8" />
      <path d="M15 30C15 22 26 19 34 21 42 23 46 28 44 33 42 39 30 41 22 38 18 37 15 34 15 30Z" fill="url(#perch-body)" />
      <circle cx="44" cy="22" r="7.5" fill="url(#perch-body)" />
      <path d="M50.5 20.5 58 23 50.5 25.5Z" fill="#f59e0b" />
      <circle cx="46.5" cy="20.5" r="1.3" fill="#fff" />
      <path class="perch__wing" d="M20 28C26 19 37 19 40 26 34 31 26 32 20 28Z" fill="url(#perch-wing)" />
    </svg>
  );
}
