// Posts the student copied (Ctrl+A, Ctrl+C on their LinkedIn "Reactions" page, for example) turned into plain text
// for AI to read. A copy carries the real link behind each piece of text in its HTML, so each link is written in
// parentheses after its words. LinkedIn's buttons, counts and menus are dropped, then the text is cut into parts.

export const PART = 15_000;
export const MAX_TEXT = 210_000; // about 14 parts
export const MAX_PICK = 50;

const SOCIAL_HOST = /(^|\.)(linkedin\.com|licdn\.com)$/i;

/** The address a link really goes to: LinkedIn's own redirect links carry it in a parameter. */
function realHref(href) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (SOCIAL_HOST.test(u.hostname)) {
    const inner = u.searchParams.get("url") || u.searchParams.get("dest");
    if (inner && /^\/(redir|safety)\//.test(u.pathname)) return realHref(inner);
    return null; // a profile, hashtag, company page or the post itself
  }
  u.hash = "";
  return u.href;
}

const BLOCK = "p,div,li,br,h1,h2,h3,h4,h5,h6,section,article,header,footer,tr,blockquote,ul,ol";

/** Copied HTML to text, each outside link in parentheses after its words. */
export function htmlToPostsText(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,noscript,template,svg,img,video,button,select,input,textarea").forEach((n) => n.remove());
  for (const a of doc.querySelectorAll("a[href]")) {
    const href = realHref(a.getAttribute("href"));
    const words = a.textContent.replace(/\s+/g, " ").trim();
    if (!href) continue;
    const shown = words.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const bare = href.replace(/^https?:\/\//, "").replace(/\/$/, "");
    a.textContent = !words || bare.startsWith(shown.replace(/…$/, "")) ? ` ${href} ` : `${words} (${href})`;
  }
  // LinkedIn lays out names, labels and post text in separate pieces; keep them from running together.
  for (const el of doc.querySelectorAll("span,a,time,label,strong,em,b,i")) el.append(doc.createTextNode(" "));
  for (const el of doc.querySelectorAll(BLOCK)) el.append(doc.createTextNode("\n"));
  return cleanPostsText(doc.body?.textContent || "");
}

// LinkedIn's interface words, counts and labels, never part of a post.
const NOISE = [
  /^(like|comment|repost|send|share|follow|\+ ?follow|following|connect|message|more|see more|…\s?see more|\.\.\.\s?see more|see less|show translation|see translation|translate|reply|load more comments|show more results|report this post|save|copy link to post|embed this post|activate to view larger image,?)$/i,
  /^[\d,.]+[kKmM]?\s*(reactions?|comments?|reposts?|likes?|followers?|connections?|views?|impressions?)$/i,
  /^\d+[smhdwy]o?\s*•?\s*(edited\s*•?)?\s*$/i,
  /^•\s*(1st|2nd|3rd\+?|following)\b.*$/i,
  /^(1st|2nd|3rd\+?|you)$/i,
  /^.{1,80}\s(likes?|loves?|celebrates?|supports?|reacted to|commented on|reposted) this( post)?$/i,
  /^.{1,80}\sfinds? this (insightful|funny)$/i,
  /^(visible to anyone on or off linkedin|promoted|feed post|view .{1,60}'s graphic link|status is (online|reachable|offline))$/i,
  /^[\d,.]+$/,
  /^[•·|-]$/,
];

export function cleanPostsText(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/[​-‍﻿]/g, "").replace(/\s+/g, " ").trim();
    if (!line || NOISE.some((re) => re.test(line))) continue;
    if (out[out.length - 1] === line) continue; // LinkedIn repeats names and headlines
    out.push(line);
  }
  return out.join("\n");
}

/** Parts of about `size` characters, cut between lines. */
export function splitParts(text, size = PART) {
  const parts = [];
  let cur = "";
  for (let line of text.slice(0, MAX_TEXT).split("\n")) {
    while (line.length > size) {
      if (cur) parts.push(cur), (cur = "");
      parts.push(line.slice(0, size));
      line = line.slice(size);
    }
    if (cur.length + line.length + 1 > size) parts.push(cur), (cur = "");
    cur = cur ? cur + "\n" + line : line;
  }
  if (cur.trim()) parts.push(cur);
  return parts.filter((p) => p.trim().length >= 40);
}

export const linkCount = (text) => new Set(text.match(/https?:\/\/[^\s)]+/g) || []).size;
