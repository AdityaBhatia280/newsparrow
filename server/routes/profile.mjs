// The student's profile: what Find more matches on, what answer drafts get as context, and their settings.
import { z } from "zod";
import { GOALS, INTERESTS, STATES, STUDY_LOCATIONS, ids } from "../../shared/taxonomy.mjs";
import { pgArray } from "../db/index.mjs";
import { parseWith } from "../http.mjs";
import { PROFILE_FIELDS, loadProfile, profileJson } from "../models.mjs";
import { validTimeZone } from "../reminders.mjs";

const STATE_CODES = STATES.map(([code]) => code);
const nullableText = (max) => z.string().trim().max(max).nullable().transform((v) => (v ? v : null));

const profilePatch = z
  .object({
    firstName: nullableText(50),
    grade: z.number().int().min(9).max(12).nullable(),
    region: z.string().refine((v) => STATE_CODES.includes(v) || v === "INTL", "Choose your state.").nullable(),
    interests: z.array(z.enum(ids(INTERESTS))).max(14),
    customInterest: nullableText(100),
    goals: z.array(z.enum(ids(GOALS))).max(GOALS.length),
    studyLocation: z.enum(ids(STUDY_LOCATIONS)).nullable(),
    onboardingStep: z.number().int().min(0).max(12),
    onboarded: z.literal(true),
    settings: z
      .object({
        effects: z.enum(["auto", "on", "off"]),
        aiCapture: z.boolean(),
        // Look up published acceptance rates for saved programs (a publik search each, paid from the student's allowance).
        rateLookups: z.boolean(),
        // Reminder emails and the weekly summary (both on unless turned off), in the student's time zone.
        emailReminders: z.boolean(),
        weeklyDigest: z.boolean(),
        timezone: z.string().max(64).refine(validTimeZone, "Choose a time zone."),
        remindersIntro: z.literal(true),
      })
      .partial()
      .strict(),
  })
  .partial()
  .strict();

const COLUMN = {
  firstName: ["first_name"], grade: ["grade"], region: ["region"], interests: ["interests", "text[]"],
  customInterest: ["custom_interest"], goals: ["goals", "text[]"], studyLocation: ["study_location"], onboardingStep: ["onboarding_step"],
};

async function getProfile(ctx) {
  return profileJson(await loadProfile(ctx.db, ctx.user.id));
}

async function patchProfile(ctx) {
  const patch = parseWith(profilePatch, await ctx.body(8000));
  const sets = [], params = [ctx.user.id];
  for (const [key, value] of Object.entries(patch)) {
    if (!COLUMN[key]) continue;
    const [column, cast] = COLUMN[key];
    params.push(cast === "text[]" ? pgArray([...new Set(value)]) : value);
    sets.push(`${column} = $${params.length}${cast ? "::" + cast : ""}`);
  }
  if (patch.onboarded) sets.push("onboarded_at = coalesce(onboarded_at, now())");
  if (patch.settings) {
    params.push(JSON.stringify(patch.settings));
    sets.push(`settings = settings || $${params.length}::text::jsonb`);
  }
  if (sets.length) {
    sets.push("updated_at = now()");
    await ctx.db.query(`update profiles set ${sets.join(", ")} where user_id = $1`, params);
  }
  const rows = await ctx.db.query(`select ${PROFILE_FIELDS} from profiles where user_id = $1`, [ctx.user.id]);
  return profileJson(rows[0]);
}

export default [
  { method: "GET", path: "/api/profile", access: "app", handler: getProfile },
  { method: "PATCH", path: "/api/profile", access: "app", handler: patchProfile },
];
