// Published acceptance rates, read from a program's own words. Used by the Find more build (scripts/catalog) and by
// the server's lookup. A rate is kept only with the sentence it came from, and the number is always worked out from
// that sentence here, never taken on trust from AI. Nothing here guesses a student's personal chances.
import { excerptIn } from "./text.mjs";

const NUM = String.raw`(\d{1,2}(?:\.\d{1,2})?)`;
const COUNT = String.raw`(\d{1,3}(?:,\d{3})+|\d{1,7})`;
const QUAL = String.raw`(about|approximately|approx\.?|around|roughly|nearly|almost|only|just|under|less than|fewer than|below|over|more than|~)?\s*`;
const POOL = String.raw`(?:applicants|applications|students who appl(?:y|ied)|those who appl(?:y|ied)|candidates|submissions|entries|nominees|people who appl(?:y|ied)|applicant pool)`;
// A gap that never runs into another clause ("12 percent admission rate and a 98% satisfaction rate").
const GAP = (n) => String.raw`(?:(?!\b(?:and|while|but|whereas)\b)[^.%\d;]){0,${n}}?`;
// A gap that may hold a year ("Of the 4,200 students who applied in 2025, 60 were selected").
const YGAP = (n) => String.raw`(?:\b20[1-3]\d\b|[^.\d]){0,${n}}?`;
const CHOSEN = String.raw`(?:admitted|accepted|selected|chosen|invited|offered (?:a )?(?:spot|place|admission)s?)`;

// Strict patterns: each returns { percent } or { admitted, pool } from a match.
const PATTERNS = [
  // "a 4% acceptance rate" (first, so "a 12 percent admission rate and a 98% ..." reads 12)
  [new RegExp(String.raw`${QUAL}${NUM}\s?(?:%|percent)\s+(?:acceptance|admissions?|admit|selection) rate`, "i"), (m) => ({ q: m[1], percent: m[2] })],
  // "an acceptance rate of about 4%", "admission rate: 6 percent"
  [new RegExp(String.raw`\b(?:acceptance|admissions?|admit|admittance|selection) rates?\b${GAP(40)}${QUAL}${NUM}\s?(?:%|percent)`, "i"), (m) => ({ q: m[1], percent: m[2] })],
  // "we admit about 5% of applicants", "selects fewer than 3 percent of all applicants"
  [new RegExp(String.raw`\b(?:admits?|admitted|accepts?|accepted|selects?|selected|chooses|chose|chosen|invites?|invited)\b[^.%\d]{0,30}?${QUAL}${NUM}\s?(?:%|percent)\s+of\s+(?:all\s+|the\s+|our\s+|its\s+|this year's\s+)?${POOL}`, "i"), (m) => ({ q: m[1], percent: m[2] })],
  // "only 5% of applicants are accepted"
  [new RegExp(String.raw`${QUAL}${NUM}\s?(?:%|percent)\s+of\s+(?:all\s+|the\s+|our\s+)?${POOL}\s+(?:are|were|is|was|get|got|will be|are ultimately)\s+${CHOSEN}`, "i"), (m) => ({ q: m[1], percent: m[2] })],
  // "selects 80 students from over 3,000 applicants", "accepted 50 of 1,200 applicants"
  [new RegExp(String.raw`\b(?:admits?|admitted|accepts?|accepted|selects?|selected|chooses|chose|chosen|invites?|invited|offers? (?:spots|places|admission) to)\b[^.\d]{0,30}?${COUNT}\b[^.\d]{0,40}?\b(?:from|out of|of|among)\s+${QUAL}${COUNT}\s+${POOL}`, "i"), (m) => ({ admitted: m[1], q: m[2], pool: m[3] })],
  // "Of the 4,200 students who applied, 60 were selected", "We received 3,000 applications and selected 80 students"
  [new RegExp(String.raw`${QUAL}${COUNT}\s+${POOL}${YGAP(60)}\b${COUNT}\s+(?:students\s+|scholars\s+|applicants\s+|participants\s+)?(?:were|are|was|will be)?\s*${CHOSEN}`, "i"), (m) => ({ q: m[1], pool: m[2], admitted: m[3] })],
  [new RegExp(String.raw`${QUAL}${COUNT}\s+${POOL}${YGAP(60)}\b(?:admitted|accepted|selected|chose|invited)\s+(?:only\s+|just\s+)?${COUNT}\b`, "i"), (m) => ({ q: m[1], pool: m[2], admitted: m[3] })],
];

// Rates about something else: where alumni went to college, pass rates, aid.
const NOT_ADMISSION = /\b(college|university|universities|ivy|med(ical)? school|law school)\s+(acceptance|admissions?)\b|\b(acceptance|admissions?) rates?\b[^.]{0,40}\b(to|into|at)\b[^.]{0,30}\b(college|universit|ivy|school)|\b(alumni|graduates|past participants)\b[^.]{0,60}\b(accepted|admitted|acceptance|admission|attend|go on|went on)\b|\b(colleges|universities|schools)\s+with\b|\b(at|to|into|by)\s+(top\s+|elite\s+|selective\s+|their\s+|dream\s+)?(colleges|universities)\b|\bpass(ing)? rate\b|\bgraduation rate\b|\bretention\b|\bjob placement\b|\bfinancial aid\b|\btuition\b/i;
const RATE_WORDS = /\b(accept\w*|admi\w*|select\w*|chosen|chose|invit\w*|applicants?|applications?|applied|apply|candidates|pool|submissions|entries)\b/i;

const num = (s) => Number(String(s).replace(/,/g, ""));
const round = (p) => (p < 10 ? Math.round(p * 10) / 10 : Math.round(p));

function phrase(q, percent) {
  const w = String(q || "").toLowerCase();
  if (/under|less|fewer|below/.test(w)) return `Under ${percent}%`;
  if (/over|more/.test(w)) return `Over ${percent}%`;
  if (/about|approx|around|roughly|nearly|almost|~/.test(w)) return `About ${percent}%`;
  return `${percent}%`;
}

// A rate from two counts. The qualifier belongs to the pool: "from over 3,000 applicants" means under the ratio.
const countWords = (percent, poolQualifier) => (/over|more/i.test(poolQualifier || "") ? `Under ${percent}%` : `About ${percent}%`);
function countDetail(admitted, pool, poolQualifier) {
  const w = /over|more/i.test(poolQualifier || "") ? "over " : /about|approx|around|roughly|nearly|almost/i.test(poolQualifier || "") ? "about " : "";
  return `${admitted.toLocaleString("en-US")} of ${w}${pool.toLocaleString("en-US")} applicants`;
}

function sentences(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && s.length <= 500);
}

const yearIn = (s) => {
  const years = [...String(s).matchAll(/\b(20[1-3]\d)\b/g)].map((m) => Number(m[1]));
  return years.length ? Math.max(...years) : null;
};

/** One sentence read strictly. Returns { percent, text, year, quote } or null. */
export function rateInSentence(sentence) {
  const s = String(sentence || "").trim();
  if (!s || NOT_ADMISSION.test(s)) return null;
  for (const [re, pick] of PATTERNS) {
    const m = re.exec(s);
    if (!m) continue;
    const got = pick(m);
    let percent, text;
    if (got.percent !== undefined) {
      percent = Number(got.percent);
    } else {
      const admitted = num(got.admitted), pool = num(got.pool);
      if (!(pool >= 10 && admitted > 0 && admitted < pool)) continue;
      percent = (admitted / pool) * 100;
      text = countDetail(admitted, pool, got.q);
    }
    if (!(percent > 0 && percent < 100)) continue;
    percent = round(percent);
    if (percent <= 0) continue;
    return { percent, text: got.percent !== undefined ? phrase(got.q, percent) : countWords(percent, got.q), detail: text || null, year: yearIn(s), quote: s.slice(0, 400) };
  }
  return null;
}

/** The most recent published acceptance rate in a page's text, or null. */
/** `keep` can require something of the sentence, such as naming the program on a page that lists many. */
export function findAcceptanceRate(text, keep = () => true) {
  const found = sentences(text).filter(keep).map(rateInSentence).filter(Boolean);
  if (!found.length) return null;
  return found.sort((a, b) => (b.year || 0) - (a.year || 0))[0];
}

/** Sentences worth showing AI when the strict reading found nothing: about applying or being chosen, with numbers. */
export function rateCandidates(text, max = 25) {
  return sentences(text)
    .filter((s) => /\d/.test(s) && RATE_WORDS.test(s) && !NOT_ADMISSION.test(s))
    .slice(0, max);
}

/**
 * Checks a rate AI picked: the quote must be on the page, be about applying or being chosen, and contain the number
 * itself (a percentage, or two counts whose ratio is the rate). Returns the rate as Sparrow states it, or null.
 */
export function verifyRate(source, { quote, percent }) {
  const q = String(quote || "").trim();
  const p = Number(percent);
  if (!q || !(p > 0 && p < 100) || !excerptIn(source, q) || NOT_ADMISSION.test(q) || !RATE_WORDS.test(q)) return null;
  const strict = rateInSentence(q);
  if (strict && Math.abs(strict.percent - p) <= 0.6) return strict;
  const percents = [...q.matchAll(/(\d{1,2}(?:\.\d{1,2})?)\s?(?:%|percent)/gi)].map((m) => Number(m[1]));
  if (percents.some((x) => Math.abs(x - p) <= 0.05)) {
    const qual = new RegExp(`${QUAL}${String(p).replace(".", "\\.")}\\s?(?:%|percent)`, "i").exec(q)?.[1];
    return { percent: round(p), text: phrase(qual, round(p)), detail: null, year: yearIn(q), quote: q.slice(0, 400) };
  }
  const counts = [...q.matchAll(/\b(\d{1,3}(?:,\d{3})+|\d{1,7})\b/g)].map((m) => num(m[1])).filter((n) => n > 0 && !(n >= 2010 && n <= 2039));
  for (const pool of counts)
    for (const admitted of counts)
      if (pool >= 10 && admitted < pool && Math.abs((admitted / pool) * 100 - p) <= 0.6) {
        const percent = round((admitted / pool) * 100);
        const pattern = pool.toLocaleString("en-US").replace(/,/g, ",?");
        const poolQualifier = new RegExp(String.raw`${QUAL}${pattern}\b`, "i").exec(q)?.[1];
        return { percent, text: countWords(percent, poolQualifier), detail: countDetail(admitted, pool, poolQualifier), year: yearIn(q), quote: q.slice(0, 400) };
      }
  return null;
}

/** How a published rate reads in words. Never a personal chance. */
export function selectivity(percent) {
  if (!(percent > 0)) return null;
  if (percent <= 10) return "Very selective";
  if (percent <= 25) return "Selective";
  if (percent <= 50) return "Somewhat selective";
  return "Most applicants get in";
}
