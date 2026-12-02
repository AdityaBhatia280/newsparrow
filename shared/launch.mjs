// Launch: Saturday, December 5, 2026 at 7:00 PM Central (01:00 UTC on December 6). Until then only the landing page,
// the countdown and the demo are open; the server refuses sign-in and the app to everyone but Sparrow's admins.
// SPARROW_LAUNCH_AT (an ISO time, server only) moves it, for tests or a change of plan.
export const LAUNCH_AT_ISO = "2026-12-06T01:00:00Z";

export function launchAt() {
  const override = typeof process !== "undefined" ? process.env?.SPARROW_LAUNCH_AT : undefined;
  const t = Date.parse(override || LAUNCH_AT_ISO);
  return Number.isFinite(t) ? t : Date.parse(LAUNCH_AT_ISO);
}

export const launched = (now = Date.now()) => now >= launchAt();
