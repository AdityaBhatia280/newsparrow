// Small pieces with no database: rescuing an AI reply that ran out of room, reading what a video says, and the
// home page sending a signed-in person to the dashboard. Local fakes only.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { looseJson } from "../../server/ai/client.mjs";
import { createVideoReader, vttText } from "../../server/video.mjs";

test("an AI reply cut off mid-way keeps every finished item and drops the half-written one", () => {
  const cut = '{"answers": [{"category": "about", "title": "Tell us about yourself", "body": "I build robots.", "quote": "Robotics"}, {"category": "activity", "title": "Debate", "body": "I argue {well}", "quote": "De';
  assert.deepEqual(looseJson(cut), { answers: [{ category: "about", title: "Tell us about yourself", body: "I build robots.", quote: "Robotics" }] });
  assert.deepEqual(looseJson('```json\n{"programs": []}\n```'), { programs: [] });
  assert.equal(looseJson('{"answers": [{"title": "only half'), null, "nothing finished: nothing kept");
  assert.equal(looseJson(""), null);
});

test("TikTok: the caption, the text stickers on screen and the automatic subtitles are all read", async () => {
  const pages = new Map([
    ["https://www.tiktok.com/oembed?url=" + encodeURIComponent("https://www.tiktok.com/@a/video/1"), { ok: true, text: JSON.stringify({ title: "summer programs you NEED to apply to", author_name: "a" }) }],
    [
      "https://www.tiktok.com/@a/video/1",
      {
        ok: true,
        text: '<script>{"stickersOnItem":[{"stickerText":["1. RSI","2. MIT PRIMES"],"stickerType":4}],"subtitleInfos":[{"LanguageCodeName":"eng-US","Url":"https:\\/\\/v16.tiktokcdn.com\\/sub.vtt","Format":"webvtt","Source":"ASR"}]}</script>',
      },
    ],
    ["https://v16.tiktokcdn.com/sub.vtt", { ok: true, text: "WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\nfirst up is the Garcia program\n\n2\n00:00:02.000 --> 00:00:04.000\nthen <b>SSP</b>" }],
  ]);
  const seen = [];
  const read = async (url, opts = {}) => (seen.push({ url, opts }), pages.get(url) ?? { ok: false, reason: "not found" });
  const video = await createVideoReader(read)("https://www.tiktok.com/@a/video/1?lang=en");
  assert.equal(video.ok, true);
  assert.match(video.text, /summer programs you NEED/);
  assert.match(video.text, /On screen: 1\. RSI · 2\. MIT PRIMES/);
  assert.match(video.text, /Said in the video: first up is the Garcia program then SSP/);
  assert.ok(seen.find((s) => s.url.endsWith("sub.vtt")).opts.accept.test("text/vtt"), "subtitles are fetched as text/vtt");
});

test("YouTube: the description and what is said (from captions) are read", async () => {
  const player = {
    videoDetails: { title: "Top research programs", shortDescription: "Links below", author: "Coach" },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: "https://www.youtube.com/api/timedtext?v=abc&lang=en", languageCode: "en", kind: "asr" }] } },
  };
  const read = async (url) => {
    if (url === "https://www.youtube.com/watch?v=abcdefghijk") return { ok: true, text: `<script>var ytInitialPlayerResponse = ${JSON.stringify(player)};var x=1;</script>` };
    if (url === "https://www.youtube.com/api/timedtext?v=abc&lang=en&fmt=json3")
      return { ok: true, text: JSON.stringify({ events: [{ segs: [{ utf8: "number one is" }] }, { segs: [{ utf8: " the Research Science Institute" }] }] }) };
    return { ok: false, reason: "not found" };
  };
  const video = await createVideoReader(read)("https://youtu.be/abcdefghijk");
  assert.equal(video.title, "Top research programs");
  assert.match(video.text, /Links below/);
  assert.match(video.text, /Said in the video: number one is the Research Science Institute/);
  assert.equal(vttText("WEBVTT\nKind: captions\n\n00:00.000 --> 00:01.000\nhello"), "hello");
});

test("the home page sends a signed-in person to the dashboard, and everyone else to the landing page", async () => {
  const { createServer } = await import("../../server/local.mjs");
  const server = createServer({});
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const get = (headers = {}) =>
    new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: server.address().port, path: "/", headers }, (res) => (res.resume(), resolve(res))).on("error", reject);
    });
  try {
    const signedIn = await get({ cookie: "theme=x; sparrow_account=sealed" });
    assert.equal(signedIn.statusCode, 307);
    assert.equal(signedIn.headers.location, "/app");
    const visitor = await get();
    assert.notEqual(visitor.statusCode, 307, "visitors see the landing page");
  } finally {
    await new Promise((r) => server.close(r));
  }
});
