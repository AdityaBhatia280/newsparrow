// Signed links that work without signing in: the calendar subscription and the "stop these emails" link in every
// email. Each carries an id plus an HMAC made with a key derived from SPARROW_DATA_KEY, so neither a copy of the
// database nor a guessed id is enough to open one.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

function linkKey() {
  const secret = process.env.SPARROW_DATA_KEY;
  if (typeof secret !== "string" || secret.length < 32) throw new Error("Set SPARROW_DATA_KEY on the server: 32 or more random characters.");
  return createHash("sha256").update("sparrow-links-v1\n" + secret).digest();
}

/** A short signature for one purpose and value. */
export const sign = (purpose, value) => createHmac("sha256", linkKey()).update(`${purpose}:${value}`).digest("base64url").slice(0, 24);

export function verify(purpose, value, signature) {
  if (typeof signature !== "string" || signature.length !== 24) return false;
  const expected = Buffer.from(sign(purpose, value));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const dashed = (hex) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;

/** The calendar link's token: "<feed id without dashes>.<signature>". */
export const calendarToken = (feedId) => `${feedId.replaceAll("-", "")}.${sign("calendar", feedId.toLowerCase())}`;

/** The feed id inside a calendar token, or null when the token isn't one Sparrow made. */
export function readCalendarToken(token) {
  const m = /^([0-9a-f]{32})\.([A-Za-z0-9_-]{24})$/i.exec(String(token || ""));
  if (!m || !UUID.test(m[1])) return null;
  const id = dashed(m[1].toLowerCase());
  return verify("calendar", id, m[2]) ? id : null;
}

/** The query string for a person's "stop these emails" link. */
export const unsubscribeQuery = (userId) => new URLSearchParams({ u: userId.toLowerCase(), s: sign("unsubscribe", userId.toLowerCase()) }).toString();

export function readUnsubscribe(query) {
  const u = String(query.get("u") || "");
  return UUID.test(u) && verify("unsubscribe", u.toLowerCase(), String(query.get("s") || "")) ? u.toLowerCase() : null;
}
