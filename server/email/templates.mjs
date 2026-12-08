// Reminder and weekly emails: simple table HTML with inline styles (what email apps render), plus a plain-text copy.
// Everything shown comes from the student's own list or Find more; all of it is escaped.

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const NAVY = "#061a4a";
const BLUE = "#1f5cff";
const INK = "#0c1430";
const MUTED = "#55607a";
const LINE = "#e3e8f4";

function row(item) {
  const meta = [item.when, item.detail].filter(Boolean).map(esc).join(" &middot; ");
  return `<tr><td style="padding:14px 0;border-top:1px solid ${LINE}">
  <a href="${esc(item.url)}" style="color:${INK};font-size:16px;font-weight:600;text-decoration:none">${esc(item.title)}</a>
  ${meta ? `<div style="color:${item.urgent ? "#b4232f" : MUTED};font-size:14px;margin-top:4px">${meta}</div>` : ""}
  ${item.quote ? `<div style="color:${MUTED};font-size:13px;margin-top:6px;font-style:italic">From the page: &ldquo;${esc(item.quote)}&rdquo;</div>` : ""}
</td></tr>`;
}

function section(heading, items, intro) {
  if (!items?.length) return "";
  return `<tr><td style="padding:26px 0 4px"><div style="color:${NAVY};font-size:18px;font-weight:700">${esc(heading)}</div>
  ${intro ? `<div style="color:${MUTED};font-size:14px;margin-top:4px">${esc(intro)}</div>` : ""}</td></tr>
${items.map(row).join("\n")}`;
}

function textSection(heading, items) {
  if (!items?.length) return "";
  return [heading.toUpperCase(), ...items.map((i) => `- ${i.title}${i.when ? ` (${i.when})` : ""}${i.detail ? `: ${i.detail}` : ""}\n  ${i.url}`)].join("\n") + "\n";
}

/**
 * One email for one person: today's reminders, plus the weekly summary on the weekly day.
 * Returns { subject, html, text }.
 */
export function buildEmail({ firstName, reminders = [], digest = null, links }) {
  const hello = firstName ? `Hi ${firstName},` : "Hi,";
  const weekly = !!digest;
  const first = reminders[0];
  const subject = weekly
    ? digest.upcoming.length
      ? `Your week in Sparrow: ${digest.upcoming.length} deadline${digest.upcoming.length === 1 ? "" : "s"} in the next two weeks`
      : "Your week in Sparrow"
    : `${first.subjectLine || `${first.when}: ${first.title}`}${reminders.length > 1 ? ` (+${reminders.length - 1} more)` : ""}`;
  const lead = weekly
    ? "Here's where your applications stand this week."
    : reminders.length === 1
      ? "A reminder from your Sparrow list."
      : `${reminders.length} reminders from your Sparrow list.`;

  const sections = [
    section("Coming up", reminders),
    weekly && section("Next two weeks", digest.upcoming),
    weekly && section("Did you hear back?", digest.results, "Tell Sparrow how it went. Accepted programs can go straight onto your activities list."),
    weekly && digest.toFinish && section("Still to finish", [digest.toFinish]),
    weekly && section("New to you in Find more", digest.suggestions, "Programs that match what you told Sparrow."),
  ].filter(Boolean).join("\n");

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef2fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2fb"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:${NAVY};background-image:linear-gradient(135deg,#030b26,#0b2d8c 60%,#1f5cff);padding:22px 28px">
  <a href="${esc(links.app)}" style="color:#ffffff;font-size:20px;font-weight:800;letter-spacing:-0.01em;text-decoration:none">Sparrow</a>
</td></tr>
<tr><td style="padding:24px 28px 8px">
  <div style="color:${INK};font-size:16px">${esc(hello)}</div>
  <div style="color:${MUTED};font-size:15px;margin-top:6px">${esc(lead)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${sections}</table>
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 8px"><tr><td style="background:${BLUE};border-radius:10px">
    <a href="${esc(links.app)}" style="display:inline-block;padding:12px 20px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none">Open Sparrow</a>
  </td></tr></table>
</td></tr>
<tr><td style="padding:18px 28px 24px;border-top:1px solid ${LINE};color:${MUTED};font-size:12px;line-height:1.6">
  Sparrow sends these because you saved opportunities with deadlines. Always confirm dates on each program's official site.<br>
  <a href="${esc(links.settings)}" style="color:${MUTED}">Email settings</a> &middot; <a href="${esc(links.unsubscribe)}" style="color:${MUTED}">Turn off these emails</a>
</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    hello,
    lead,
    "",
    textSection("Coming up", reminders),
    weekly ? textSection("Next two weeks", digest.upcoming) : "",
    weekly ? textSection("Did you hear back?", digest.results) : "",
    weekly && digest.toFinish ? textSection("Still to finish", [digest.toFinish]) : "",
    weekly ? textSection("New to you in Find more", digest.suggestions) : "",
    `Open Sparrow: ${links.app}`,
    "",
    "Always confirm dates on each program's official site.",
    `Email settings: ${links.settings}`,
    `Turn off these emails: ${links.unsubscribe}`,
  ]
    .filter((s) => s !== "")
    .join("\n");

  return { subject: subject.slice(0, 180), html, text };
}

/** The page shown after the unsubscribe link (and before, to confirm). */
export function unsubscribePage({ done, action, appUrl }) {
  const body = done
    ? `<h1>You're unsubscribed</h1><p>Sparrow won't send you reminder or weekly emails. You can turn them back on any time in Settings.</p><p><a class="btn" href="${esc(appUrl)}/app/settings">Open Settings</a></p>`
    : `<h1>Turn off Sparrow emails?</h1><p>This stops deadline reminders and the weekly summary. Your list and your calendar link stay as they are.</p>
<form method="post" action="${esc(action)}"><input type="hidden" name="List-Unsubscribe" value="One-Click"><button class="btn" type="submit">Turn off emails</button></form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Sparrow emails</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#030b26;background-image:radial-gradient(circle at 20% 10%,#1f5cff55,transparent 50%),radial-gradient(circle at 90% 90%,#2b7fff44,transparent 50%);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#eaf1ff}
main{max-width:440px;margin:24px;padding:32px;border-radius:20px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18)}
h1{font-size:24px;margin:0 0 12px}p{line-height:1.55;color:#c9d6f5}
.btn{display:inline-block;margin-top:8px;padding:12px 20px;border:0;border-radius:12px;background:#fff;color:#0b2d8c;font:600 15px inherit;text-decoration:none;cursor:pointer}
</style></head><body><main>${body}</main></body></html>`;
}
