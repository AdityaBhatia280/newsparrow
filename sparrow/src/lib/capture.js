// Small helpers for saved opportunities, shared by the list and the detail page.
import { isoDay, parseDay } from "./format.js";

export const STATUSES = [
  { id: "saved", label: "Saved" },
  { id: "working", label: "Working on it" },
  { id: "submitted", label: "Submitted" },
  { id: "accepted", label: "Accepted" },
  { id: "closed", label: "Closed" },
];
export const statusLabel = (id) => STATUSES.find((s) => s.id === id)?.label || "Saved";
export const statusTone = (id) => ({ working: "blue", submitted: "brass", accepted: "ok", closed: "" })[id] ?? "";

export const KIND_LABELS = {
  program: "Program", competition: "Competition", internship: "Internship", research: "Research", scholarship: "Scholarship",
  award: "Award", volunteering: "Volunteering", club: "Club", job: "Job", other: "Opportunity",
};

/** "250 words" → { n: 250, unit: "words" }. */
export function parseLimit(text) {
  const m = /(\d[\d,]*)\s*(words?|characters?|chars?)/i.exec(String(text || ""));
  if (!m) return null;
  return { n: Number(m[1].replace(/,/g, "")), unit: /^w/i.test(m[2]) ? "words" : "characters" };
}

export const wordCount = (s) => (String(s || "").trim().match(/\S+/g) || []).length;

export function lengthLabel(text, limit) {
  const l = parseLimit(limit);
  if (l?.unit === "characters") return { text: `${text.length}/${l.n} characters`, over: text.length > l.n };
  const w = wordCount(text);
  return l ? { text: `${w}/${l.n} words`, over: w > l.n } : { text: `${w} ${w === 1 ? "word" : "words"}`, over: false };
}

/** A Google Calendar "add event" link for an all-day deadline. */
export function googleCalendarUrl({ title, date, url }) {
  const start = parseDay(date);
  if (!start) return null;
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: `Deadline: ${title}`,
    dates: `${isoDay(start).replaceAll("-", "")}/${isoDay(end).replaceAll("-", "")}`,
    details: url ? `${url}\n\nSaved with Sparrow` : "Saved with Sparrow",
  });
  return "https://calendar.google.com/calendar/render?" + q;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}
