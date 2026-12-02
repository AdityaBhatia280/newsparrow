// Reading a short video's words. YouTube: title, description and captions (what is said, automatic captions
// included). TikTok: caption (its public oEmbed service), automatic subtitles and the text stickers shown on screen.
// Instagram: caption (the public page's preview tags). Videos themselves are never downloaded. Every request goes
// through the SSRF-safe reader. Captions and subtitles are best effort: when a platform doesn't share them, the caption
// still counts, and the student can type the names they see.
import { decodeEntities, safeRead } from "./safe-fetch.mjs";

const clean = (s, max = 6000) => decodeEntities(String(s ?? "")).replace(/\r/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max);

/** Which platform a link belongs to, and its canonical address. Null for anything else. */
export function videoLink(raw) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|vm|vt)\./, "");
  if (host === "youtu.be") {
    const id = u.pathname.slice(1).split("/")[0];
    return /^[\w-]{6,20}$/.test(id) ? { platform: "youtube", url: `https://www.youtube.com/watch?v=${id}` } : null;
  }
  if (host === "youtube.com") {
    const id = u.searchParams.get("v") || /^\/(?:shorts|live|embed)\/([\w-]{6,20})/.exec(u.pathname)?.[1];
    return id && /^[\w-]{6,20}$/.test(id) ? { platform: "youtube", url: `https://www.youtube.com/watch?v=${id}` } : null;
  }
  if (host === "tiktok.com") return { platform: "tiktok", url: `https://${u.hostname}${u.pathname}` };
  if (host === "instagram.com" && /^\/(reel|reels|p|tv)\/[\w-]+/.test(u.pathname)) return { platform: "instagram", url: `https://www.instagram.com${u.pathname}` };
  return null;
}

const meta = (html, prop) => {
  const m = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, "i").exec(html) ||
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, "i").exec(html);
  return m ? clean(m[1]) : "";
};

const joined = (...parts) => parts.filter(Boolean).join("\n\n");

/** What is said in a YouTube video, from its captions (English first, people-made before automatic). "" when unavailable. */
async function youtubeCaptions(tracks, read) {
  const usable = (Array.isArray(tracks) ? tracks : []).filter(
    (t) => typeof t?.baseUrl === "string" && /^https:\/\/(www\.)?youtube\.com\/api\/timedtext/.test(t.baseUrl),
  );
  const english = (t) => /^en/i.test(String(t.languageCode || ""));
  const track = usable.find((t) => english(t) && t.kind !== "asr") || usable.find(english) || usable[0];
  if (!track) return "";
  const res = await read(`${track.baseUrl}&fmt=json3`, { json: true, maxBytes: 1_500_000 }).catch(() => null);
  if (!res?.ok) return "";
  try {
    const events = JSON.parse(res.text).events || [];
    const words = events.map((e) => (e.segs || []).map((s) => s.utf8 || "").join("")).join(" ");
    return clean(words.replace(/\s+/g, " "), 8000);
  } catch {
    return "";
  }
}

async function youtube(link, read) {
  const page = await read(link.url, { maxBytes: 4_000_000 });
  if (!page.ok) return { ok: false, reason: page.reason };
  let title = "", description = "", author = "", tracks = [];
  const player = /var ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;\s*(?:var |<\/script>)/s.exec(page.text);
  if (player) {
    try {
      const data = JSON.parse(player[1]);
      const d = data.videoDetails || {};
      title = clean(d.title, 300);
      description = clean(d.shortDescription);
      author = clean(d.author, 120);
      tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    } catch {}
  }
  title ||= meta(page.text, "og:title");
  description ||= meta(page.text, "og:description");
  const spoken = await youtubeCaptions(tracks, read);
  return { ok: true, title, author, text: joined(description, spoken && `Said in the video: ${spoken}`) };
}

/** Text from a WebVTT subtitle file, without the cue numbers and timings. */
export function vttText(vtt) {
  return String(vtt)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^WEBVTT\b|-->|^\d+$|^NOTE\b|^(Kind|Language):/.test(l))
    .join(" ")
    .replace(/<[^>]+>/g, "");
}

/** TikTok's on-screen text stickers and automatic subtitles, from the video page's data. Best effort. */
export async function tiktokExtras(html, read) {
  const stickers = [];
  for (const m of html.matchAll(/"stickerText":\[((?:"(?:[^"\\]|\\.)*",?)+)\]/g)) {
    try {
      stickers.push(...JSON.parse(`[${m[1].replace(/,$/, "")}]`));
    } catch {}
  }
  let spoken = "";
  const subtitles = [];
  for (const m of html.matchAll(/\{[^{}]*"Format":"webvtt"[^{}]*\}/g)) {
    try {
      const s = JSON.parse(m[0]);
      if (typeof s.Url === "string" && s.Url.startsWith("https://")) subtitles.push(s);
    } catch {}
  }
  const sub = subtitles.find((s) => /^en/i.test(String(s.LanguageCodeName || s.LanguageCode || ""))) || subtitles[0];
  if (sub) {
    const res = await read(sub.Url, { accept: /^(text\/vtt|text\/plain|application\/octet-stream)\b/i, maxBytes: 500_000 }).catch(() => null);
    if (res?.ok) spoken = clean(vttText(res.text), 8000);
  }
  const onScreen = clean([...new Set(stickers.map((s) => String(s).trim()).filter(Boolean))].join(" · "), 2000);
  return joined(onScreen && `On screen: ${onScreen}`, spoken && `Said in the video: ${spoken}`);
}

async function tiktok(link, read) {
  // Short links (vm.tiktok.com) redirect to the full address; the oEmbed service wants that.
  const embed = await read(`https://www.tiktok.com/oembed?url=${encodeURIComponent(link.url)}`, { json: true, maxBytes: 200_000 });
  let title = "", author = "";
  if (embed.ok) {
    try {
      const j = JSON.parse(embed.text);
      title = clean(j.title, 2200);
      author = clean(j.author_name, 120);
    } catch {}
  }
  // The video page has the subtitles and on-screen text (and the caption, when oEmbed had none).
  let extras = "";
  const page = await read(link.url, { maxBytes: 4_000_000 });
  if (page.ok) {
    if (!title) {
      const desc = /"desc":"((?:[^"\\]|\\.){1,2200})"/.exec(page.text)?.[1];
      try {
        title = desc ? clean(JSON.parse(`"${desc}"`)) : meta(page.text, "og:description");
      } catch {
        title = meta(page.text, "og:description");
      }
    }
    extras = await tiktokExtras(page.text, read).catch(() => "");
  }
  const text = joined(title, extras);
  return text ? { ok: true, title: "", author, text } : { ok: false, reason: "TikTok didn't share this video's caption." };
}

async function instagram(link, read) {
  const page = await read(link.url, { maxBytes: 2_000_000 });
  if (!page.ok) return { ok: false, reason: page.reason };
  const text = meta(page.text, "og:description") || meta(page.text, "description");
  const title = meta(page.text, "og:title");
  // A login wall has no caption in it.
  if (!text || /^see instagram photos and videos/i.test(text)) return { ok: false, reason: "Instagram didn't share this post's caption." };
  return { ok: true, title, author: "", text };
}

/** The words of a video: { ok, platform, url, title, author, text } or { ok: false, reason }. */
export function createVideoReader(read = safeRead) {
  return async function readVideo(raw) {
    const link = videoLink(raw);
    if (!link) return { ok: false, reason: "Paste a YouTube, TikTok or Instagram video link." };
    const reader = { youtube, tiktok, instagram }[link.platform];
    const result = await reader(link, read);
    return { ...result, platform: link.platform, url: link.url };
  };
}

export const readVideo = createVideoReader();
