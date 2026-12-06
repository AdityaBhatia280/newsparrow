// Launch: not scheduled yet ("coming soon"). Until launch only the landing page and the demo are open; the server
// refuses sign-in and the app to everyone but Sparrow's admins (SPARROW_ADMIN_EMAILS).
// To open Sparrow, set LAUNCH_AT_ISO to an ISO time (e.g. "2026-12-20T23:00:00Z"), or set SPARROW_LAUNCH_AT on the server.
export const LAUNCH_AT_ISO = null;

/** The launch time in ms, or null while no date is set. */
export function launchAt() {
  const override = typeof process !== "undefined" ? process.env?.SPARROW_LAUNCH_AT : undefined;
  const t = Date.parse(override || LAUNCH_AT_ISO || "");
  return Number.isFinite(t) ? t : null;
}

export const launched = (now = Date.now()) => {
  const t = launchAt();
  return t !== null && now >= t;
};
