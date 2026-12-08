// Early access before launch: a secret link (/api/early/<code>) lets a tester sign in and use the app before it opens.
// Only the SHA-256 hash of the code is in the code base; SPARROW_EARLY_ACCESS_CODE on the server replaces it.
import { createHash, timingSafeEqual } from "node:crypto";
import { cookie } from "../http.mjs";
import { readSealedCookie, sealSession } from "./session.mjs";

export const EARLY_COOKIE = "sparrow_early";
const EARLY_SECONDS = 30 * 86400;
const DEFAULT_HASH = "48852b21489b2481abfcb0ae9b35af8aca387ed24527f31df3b8057b3269a2bc";

const sha = (s) => createHash("sha256").update(String(s)).digest();

export function earlyCodeMatches(code) {
  if (typeof code !== "string" || code.length < 16 || code.length > 100) return false;
  const configured = process.env.SPARROW_EARLY_ACCESS_CODE;
  const expected = configured ? sha(configured) : Buffer.from(DEFAULT_HASH, "hex");
  return timingSafeEqual(sha(code), expected);
}

export const earlyCookie = (key, secure) => cookie(EARLY_COOKIE, sealSession({ early: true }, key, EARLY_SECONDS), { maxAge: EARLY_SECONDS, secure });
export const hasEarlyCookie = (req, key) => readSealedCookie(req.headers.cookie, key, EARLY_COOKIE)?.early === true;
