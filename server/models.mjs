// Row → JSON mappers shared by routes, so every endpoint returns the same shapes.
import { matchProfile } from "./match.mjs";

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

export const PROFILE_FIELDS = `first_name, grade, country, region, persona, interests, custom_interest, goals, weekly_hours,
  budget, format, study_location, experience, skills, summary, strengths, onboarding_step, onboarded_at, tour_done_at, settings`;

export function profileJson(row = {}) {
  return {
    firstName: row.first_name ?? null,
    grade: row.grade ?? null,
    region: row.region ?? null,
    persona: row.persona ?? null,
    interests: row.interests || [],
    customInterest: row.custom_interest ?? null,
    goals: row.goals || [],
    weeklyHours: row.weekly_hours ?? null,
    budget: row.budget ?? null,
    format: row.format ?? null,
    studyLocation: row.study_location ?? null,
    experience: row.experience ?? null,
    skills: row.skills || [],
    summary: row.summary ?? null,
    strengths: row.strengths || [],
    onboardingStep: row.onboarding_step ?? 0,
    onboarded: !!row.onboarded_at,
    tourDone: !!row.tour_done_at,
    settings: row.settings || {},
  };
}

export async function loadProfile(db, userId) {
  const rows = await db.query(`select ${PROFILE_FIELDS} from profiles where user_id = $1`, [userId]);
  return rows[0] || {};
}

export async function loadMatchProfile(db, userId) {
  return matchProfile(await loadProfile(db, userId));
}

export { iso };
