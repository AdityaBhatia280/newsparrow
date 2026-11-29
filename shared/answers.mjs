// The answer bank's categories and the common questions students are asked again and again.

export const ANSWER_CATEGORIES = [
  { id: "about", label: "About me" },
  { id: "why", label: "Why this" },
  { id: "goals", label: "Goals" },
  { id: "challenge", label: "Challenges" },
  { id: "leadership", label: "Leadership & teamwork" },
  { id: "activity", label: "Activities & projects" },
  { id: "community", label: "Community & identity" },
  { id: "other", label: "Other" },
];

export const CATEGORY_IDS = ANSWER_CATEGORIES.map((c) => c.id);

/** Prompts most applications ask in some form. Answering these once covers most of what Sparrow will see. */
export const STARTER_PROMPTS = [
  { category: "about", title: "Tell us about yourself", hint: "Who you are in a few sentences: what you care about and how you spend your time." },
  { category: "why", title: "Why are you interested in this field?", hint: "When it started for you, and what keeps pulling you back." },
  { category: "goals", title: "What are your goals?", hint: "What you want to learn or build in the next few years, and why." },
  { category: "challenge", title: "Describe a challenge you faced", hint: "What happened, what you did, and what changed afterwards." },
  { category: "leadership", title: "Describe a time you led or worked on a team", hint: "Your role, a decision you made, and the result." },
  { category: "activity", title: "An activity or project you're proud of", hint: "What it is, what you did yourself, and what came of it." },
  { category: "community", title: "How do you contribute to your community?", hint: "A group you're part of and something you've done for it." },
  { category: "other", title: "Anything else you'd like us to know?", hint: "Context that doesn't fit elsewhere." },
];
