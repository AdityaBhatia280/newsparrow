// iCalendar (RFC 5545) export of a student's dated tasks and deadlines. All-day events.

const escape = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

function fold(line) {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts = [];
  let start = 0;
  while (start < bytes.length) {
    let end = Math.min(start + (start === 0 ? 75 : 74), bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--; // never split a UTF-8 character
    parts.push(bytes.subarray(start, end).toString("utf8"));
    start = end;
  }
  return parts.join("\r\n ");
}

const day = (iso) => iso.replaceAll("-", "");
const nextDay = (iso) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replaceAll("-", "");
};

/** A calendar of all-day events. alarm: true adds a reminder at 9am the day before (Apple Calendar and Outlook show it; Google keeps its own). */
export function buildCalendar(events, now = new Date(), { name = "Sparrow plan", refresh = false } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Sparrow//Planner//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", fold(`X-WR-CALNAME:${escape(name)}`)];
  // A subscribed calendar: ask apps to check back every few hours (Google decides on its own, about daily).
  if (refresh) lines.push("REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H", "X-WR-CALDESC:Deadlines and steps from your Sparrow list");
  for (const e of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "")) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@newsparrow`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(e.date)}`,
      `DTEND;VALUE=DATE:${nextDay(e.date)}`,
      fold(`SUMMARY:${escape(e.title)}`),
      ...(e.description ? [fold(`DESCRIPTION:${escape(e.description)}`)] : []),
      ...(e.url && /^https:\/\/[^\s"<>]+$/.test(e.url) ? [fold(`URL:${e.url}`)] : []),
      ...(e.alarm ? ["BEGIN:VALARM", "ACTION:DISPLAY", fold(`DESCRIPTION:${escape("Tomorrow: " + e.title)}`), "TRIGGER:-PT15H", "END:VALARM"] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
