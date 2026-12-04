// Frames from a video file the student picked, taken on their own device: evenly spaced, downscaled JPEGs as data URLs.
// The video itself never leaves the device; only these small frames are sent, and only when the student confirms.
// publik caps a request at about 4.5 MB, so frames are kept small and the total under BUDGET.

const BUDGET = 3_200_000; // bytes of data URLs, leaving room for the rest of the request
const WIDTH = 640;

function seek(video, time) {
  return new Promise((resolve, reject) => {
    const done = () => (video.removeEventListener("seeked", done), resolve());
    video.addEventListener("seeked", done);
    video.addEventListener("error", () => reject(new Error("unreadable")), { once: true });
    video.currentTime = time;
  });
}

/** Up to `max` frames spread across the video. Resolves { frames, duration }; rejects with a message to show. */
export async function videoFrames(file, { max = 12 } = {}) {
  if (!file || !/^video\//.test(file.type || "")) throw new Error("Choose a video file (MP4, MOV or WebM).");
  if (file.size > 500 * 1024 * 1024) throw new Error("That video is over 500 MB. Trim it, or choose a shorter one.");
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await new Promise((resolve, reject) => {
      video.addEventListener("loadeddata", resolve, { once: true });
      video.addEventListener("error", () => reject(new Error("This browser can't open that video. Try an MP4.")), { once: true });
    });
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    // About one frame every two seconds, between 4 and `max`, skipping the very first and last moments.
    const count = Math.max(4, Math.min(max, Math.ceil(duration / 2)));
    const scale = Math.min(1, WIDTH / (video.videoWidth || WIDTH));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round((video.videoWidth || WIDTH) * scale);
    canvas.height = Math.round((video.videoHeight || WIDTH) * scale);
    const g = canvas.getContext("2d");
    let quality = 0.72;
    const frames = [];
    for (let i = 0; i < count; i++) {
      await seek(video, Math.min(duration - 0.05, ((i + 0.5) / count) * duration));
      g.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL("image/jpeg", quality));
      // Over budget: shrink the next frames, and drop the oldest extra ones if needed.
      while (frames.reduce((n, f) => n + f.length, 0) > BUDGET && quality > 0.35) quality -= 0.1;
    }
    while (frames.reduce((n, f) => n + f.length, 0) > BUDGET) frames.splice(Math.floor(frames.length / 2), 1);
    return { frames, duration };
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute("src");
  }
}
