// Launch: Sparrow opened to everyone on December 8, 2026. Before LAUNCH_AT_ISO only the landing page and the demo were open;
// the server refused sign-in and the app to everyone but Sparrow's admins (SPARROW_ADMIN_EMAILS).
// SPARROW_LAUNCH_AT (an ISO time, server only) overrides it; a future time closes the app again until then.
export const LAUNCH_AT_ISO = "2026-12-08T00:00:00Z";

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
