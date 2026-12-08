// Talking instead of typing: the browser's own speech recognition turns speech into text in a box.
import { useEffect, useRef, useState } from "preact/hooks";

export const Recognition = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

/** Dictation into a text value. `start(current, set)` listens and keeps calling set(current + what was said). */
export function useDictation({ onError } = {}) {
  const [listening, setListening] = useState(false);
  const ref = useRef(null);
  useEffect(() => () => ref.current?.abort(), []);
  const stop = () => ref.current?.stop();
  const start = (current, set) => {
    if (!Recognition) return;
    if (listening) return stop();
    const r = new Recognition();
    r.lang = navigator.language || "en-US";
    r.interimResults = true;
    r.continuous = true;
    const before = current ? current.replace(/\s*$/, " ") : "";
    r.onresult = (e) => {
      let text = "";
      for (const result of e.results) text += result[0].transcript;
      set(before + text.trim());
    };
    r.onend = () => setListening(false);
    r.onerror = (e) => {
      setListening(false);
      if (e.error === "not-allowed") onError?.("Allow the microphone for this site in your browser to talk instead of typing.");
    };
    ref.current = r;
    window.speechSynthesis?.cancel();
    r.start();
    setListening(true);
  };
  return { listening, start, stop, supported: !!Recognition };
}
