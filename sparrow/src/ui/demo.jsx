// An illustration of a capture, on a loop: a double-tap of backslash on a page, the sparrow sweeps across it,
// and the opportunity lands in Sparrow with its deadline, steps and questions. The page shown is an example.
import { useState } from "preact/hooks";
import { Icon } from "./icons.jsx";

export function Bird({ class: cls = "bird" }) {
  return (
    <svg class={cls} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M6 24 30 33 58 10 44 40 22 52 27 37Z" fill="currentColor" />
      <path class="bird__wing" d="M30 33 44 40 58 10Z" fill="currentColor" opacity=".55" />
    </svg>
  );
}

export function CaptureDemo({ compact }) {
  return (
    <div class={compact ? "demo demo--compact" : "demo"} role="img" aria-label="A student double-taps backslash on a program page and Sparrow saves it with its deadline, steps and essay question.">
      <div class="demo__keys" aria-hidden="true">
        <kbd>{"\\"}</kbd>
        <kbd>{"\\"}</kbd>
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
