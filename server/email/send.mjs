// Email through Resend (https://resend.com/docs). Without RESEND_API_KEY nothing is sent and reminders wait.
// The key is a server-only secret: never logged, returned or sent anywhere but Resend.
import { redact } from "../http.mjs";

export const emailConfigured = () => !!process.env.RESEND_API_KEY?.trim();
export const fromAddress = () => process.env.SPARROW_EMAIL_FROM?.trim() || "Sparrow <reminders@sparrow.college>";

/**
 * Sends up to 100 emails in one request ({ to, subject, html, text, headers }). Returns one result per email,
 * { id } or { error }. Never retries: a failed batch is tried again on the next scheduled run.
 */
export async function sendEmails(emails, { idempotencyKey } = {}) {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return emails.map(() => ({ error: "Email isn't set up on this server." }));
  if (!emails.length) return [];
  if (emails.length > 100) throw new Error("Send at most 100 emails at once.");
  const replyTo = process.env.SPARROW_SUPPORT_EMAIL?.trim();
  let response;
  try {
    response = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey.slice(0, 256) } : {}),
      },
      body: JSON.stringify(
        emails.map((e) => ({
          from: fromAddress(),
          to: [e.to],
          subject: e.subject,
          html: e.html,
          text: e.text,
          ...(e.headers ? { headers: e.headers } : {}),
          ...(replyTo ? { reply_to: replyTo } : {}),
        })),
      ),
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    const message = error?.name === "TimeoutError" ? "The email service didn't answer in time." : "Couldn't reach the email service.";
    return emails.map(() => ({ error: message }));
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = redact(body?.message || `The email service answered ${response.status}.`, 300);
    return emails.map(() => ({ error: message }));
  }
  const ids = Array.isArray(body?.data) ? body.data : [];
  return emails.map((_, i) => (ids[i]?.id ? { id: String(ids[i].id).slice(0, 100) } : { error: "The email service didn't confirm this one." }));
}
