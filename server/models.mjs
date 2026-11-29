// Row → JSON mappers shared by routes, so every endpoint returns the same shapes.
import { PROGRAM_LABELS } from "../shared/taxonomy.mjs";
import { matchProfile, scoreCollege } from "./match.mjs";

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

export const COLLEGE_FIELDS = `c.id, c.name, c.city, c.state, c.url, c.price_calculator_url, c.ownership, c.locale, c.size,
  c.admission_rate, c.tuition_in, c.tuition_out, c.net_price, c.completion_rate, c.median_earnings, c.program_shares,
  c.source_retrieved_at::text as source_retrieved_at`;

export function topPrograms(shares, count = 3) {
  return Object.entries(shares || {})
    .filter(([key, v]) => PROGRAM_LABELS[key] && Number(v) > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([key, share]) => ({ key, label: PROGRAM_LABELS[key], share: Math.round(share * 1000) / 1000 }));
}

export function collegeCard(row, profile) {
  const card = {
    id: row.id,
    name: row.name,
    city: row.city,
    state: row.state,
    url: row.url,
    ownership: row.ownership,
    size: row.size,
    admissionRate: row.admission_rate,
    netPrice: row.net_price,
    completionRate: row.completion_rate,
    topPrograms: topPrograms(row.program_shares),
    shortlist: row.tag ? { tag: row.tag, note: row.note ?? "" } : null,
  };
  if (profile) card.match = scoreCollege(row, profile);
  return card;
}

export function collegeDetail(row, profile) {
  return {
    ...collegeCard(row, profile),
    locale: row.locale,
    tuitionIn: row.tuition_in,
    tuitionOut: row.tuition_out,
    medianEarnings: row.median_earnings,
    priceCalculatorUrl: row.price_calculator_url,
    programs: topPrograms(row.program_shares, 10),
    scorecardUrl: `https://collegescorecard.ed.gov/school/?${row.id}`,
    sourceRetrievedAt: row.source_retrieved_at,
  };
}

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
