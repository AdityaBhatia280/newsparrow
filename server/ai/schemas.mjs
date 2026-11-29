// Shared Zod pieces for AI requests. Output schemas live next to their prompts (server/ai/capture.mjs).
import { z } from "zod";

const CREDENTIAL = /(?:pat_|pk_|pbt_|sb_secret_)[A-Za-z0-9_-]{8,}/;

/** Student-provided text bound for AI: no credentials. */
export const input = (max) =>
  z.string().trim().max(max).refine((s) => !CREDENTIAL.test(s), "Remove keys or passwords before sending this to AI.");

export const confirmation = {
  requestId: z.uuid({ message: "Refresh the page and try again." }),
  confirmed: z.literal(true, { message: "Confirm the AI request before sending it." }),
};

