// Tests du radar veille IA — node tests/test-veille-ia-radar.mjs
// Zéro dépendance : mini-harnais maison, même style que test-core.mjs.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let passed = 0;
let failed = 0;
const failures = [];

function assert(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(msg);
    console.error("FAIL:", msg);
  }
}

async function test(name, fn) {
  try {
    await fn();
    console.log("ok -", name);
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e && e.message ? e.message : e}`);
    console.error("FAIL:", name, e);
  }
}

// --- Fixtures ---------------------------------------------------------------
const RSS_SAMPLE = `<?xml version="1.0"?><rss version="2.0"><channel><title>Test</title>
<item><title><![CDATA[GPT-5 &amp; friends]]></title><link>https://example.com/gpt5</link><guid isPermaLink="false">abc</guid><pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate></item>
<item><title>Models: new release</title><link>https://example.com/release</link><pubDate>Mon, 30 Nov 2026 11:00:00 GMT</pubDate></item>
<item><title>No link item</title><pubDate>Mon, 30 Nov 2026 12:00:00 GMT</pubDate></item>
</channel></rss>`;

const ATOM_SAMPLE = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Agent SDK launched</title><link href="https://example.com/sdk" rel="alternate" type="text/html"/><id>urn:uuid:1234</id><updated>2026-11-30T09:00:00Z</updated></entry>
</feed>`;

const ANTHROPIC_HTML = `<html><body>
<a href="/news/announcements">Announcements</a>
<a href="/news/claude-4-opus">Claude 4 Opus</a>
<a href="/news/safety-report-2026">Safety report</a>
<a href="/about">About</a>
<a href="/news/claude-4-opus">Claude 4 Opus (dup)</a>
</body></html>`;

const HN_SAMPLE = `<?xml version="1.0"?><rss version="2.0"><channel><title>Hacker News</title>
<item><title>Show HN: I built a toaster</title><link>https://example.com/toaster</link></item>
<item><title>OpenAI announces new model</title><link>https://example.com/oai</link></item>
<item><title>Claude agent framework released</title><link>https://example.com/claude</link></item>
<item><title>Llama 4 benchmark results</title><link>https://example.com/llama</link></item>
<item><title>Mistral open weights launch</title><link>https://example.com/mistral</link></item>
<item><title>Gardening tips</title><link>https://example.com/garden</link></item>
</channel></rss>`;

// --- Import du module (le bloc CLI ne s'exécute pas en import) --------------
const mod = await import("../scripts/veille-ia-radar.mjs");

await test("parseRss extrait titres, liens, dates, CDATA et entités", () => {
  const items = mod.parseRss(RSS_SAMPLE);
  assert(items.length === 2, `2 items attendus (lien manquant ignoré), reçu ${items.length}`);
  assert(items[0].title === "GPT-5 & friends", `CDATA+entités : "${items[0].title}"`);
  assert(items[0].url === "https://example.com/gpt5", `lien : ${items[0].url}`);
  assert(items[1].published.includes("11:00"), `pubDate : ${items[1].published}`);
});

await test("parseAtom extrait href et date", () => {
  const items = mod.parseAtom(ATOM_SAMPLE);
  assert(items.length === 1, `1 item attendu, reçu ${items.length}`);
  assert(items[0].url === "https://example.com/sdk", `href : ${items[0].url}`);
  assert(items[0].published === "2026-11-30T09:00:00Z", `updated : ${items[0].published}`);
});

await test("extractAnthropic dédoublonne les slugs et exclut les catégories", () => {
  const items = mod.extractAnthropic(ANTHROPIC_HTML);
  const urls = items.map((i) => i.url);
  assert(items.length === 2, `2 slugs uniques attendus, reçu ${items.length}`);
  assert(!urls.some((u) => u.endsWith("/announcements")), "announcements exclu");
  assert(!urls.some((u) => u.includes("/about")), "hors /news exclu");
  assert(urls.includes("https://www.anthropic.com/news/claude-4-opus"), "slug article conservé");
  assert(items[0].title.includes("Claude 4"), `titre lisible : ${items[0].title}`);
});

await test("run détecte, dédoublonne via state et écrit les 3 fichiers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "radar-"));
  const fetcher = async (url) => {
    if (url.includes("/rss")) return RSS_SAMPLE;
    if (url.includes("/atom")) return ATOM_SAMPLE;
    if (url.includes("/html")) return ANTHROPIC_HTML;
    if (url.includes("/hn")) return HN_SAMPLE;
    throw new Error("unknown url " + url);
  };
  const sources = [
    { id: "rss", label: "RSS Test", type: "rss", url: "https://example.com/rss" },
    { id: "atom", label: "Atom Test", type: "atom", url: "https://example.com/atom" },
    { id: "anthropic", label: "Anthropic", type: "html", url: "https://example.com/html" },
    { id: "hn", label: "Hacker News", type: "hn", url: "https://example.com/hn" },
  ];

  // 1er passage : 2 RSS + 1 Atom + 2 Anthropic + 3 HN filtrés = 8 nouveaux
  const r1 = await mod.run({ radarDir: dir, sources, fetcher, now: () => "2026-12-01T10:00:00Z" });
  assert(r1.newCount === 8, `1er passage : 8 nouveaux attendus, reçu ${r1.newCount}`);
  assert(r1.errors.length === 0, "aucune erreur de source");

  const latest1 = JSON.parse(await readFile(join(dir, "latest.json"), "utf8"));
  assert(latest1.count === 8, `latest.count=8 attendu, reçu ${latest1.count}`);
  const state1 = JSON.parse(await readFile(join(dir, "state.json"), "utf8"));
  assert(state1.seen.length === 8, `state.seen=8 attendu, reçu ${state1.seen.length}`);
  const md = await readFile(join(dir, "latest.md"), "utf8");
  assert(md.includes("Radar veille IA") && md.includes("2026-12-01T10:00:00Z"), "markdown rendu avec date");

  // 2e passage : sources renvoient le même contenu = 0 nouveau
  const r2 = await mod.run({ radarDir: dir, sources, fetcher, now: () => "2026-12-01T10:30:00Z" });
  assert(r2.newCount === 0, `2e passage : 0 nouveau attendu, reçu ${r2.newCount}`);
  assert(r2.total === 8, `total inchangé : reçu ${r2.total}`);

  // 3e passage : une source change (nouvel item RSS) = 1 seul nouveau
  const fetcher2 = async (url) => {
    if (url.includes("/rss")) return RSS_SAMPLE.replace("</channel>", `<item><title>Brand new agent</title><link>https://example.com/new</link></item></channel>`);
    return fetcher(url);
  };
  const r3 = await mod.run({ radarDir: dir, sources, fetcher: fetcher2, now: () => "2026-12-01T11:00:00Z" });
  assert(r3.newCount === 1, `3e passage : 1 nouveau attendu, reçu ${r3.newCount}`);
  const latest3 = JSON.parse(await readFile(join(dir, "latest.json"), "utf8"));
  assert(latest3.items[0].title === "Brand new agent", "le nouveau passe en tête");
  assert(latest3.items[0].source === "RSS Test", "source étiquetée");

  await rm(dir, { recursive: true, force: true });
});

await test("le filtre HN limite à 3 items pertinents et ignore le bruit", async () => {
  const dir = await mkdtemp(join(tmpdir(), "radar-"));
  const fetcher = async () => HN_SAMPLE;
  const sources = [{ id: "hn", label: "Hacker News", type: "hn", url: "https://example.com/hn" }];
  const r = await mod.run({ radarDir: dir, sources, fetcher, now: () => "2026-12-01T10:00:00Z" });
  assert(r.newCount === 3, `max 3 HN attendus, reçu ${r.newCount}`);
  const latest = JSON.parse(await readFile(join(dir, "latest.json"), "utf8"));
  const titles = latest.items.map((i) => i.title);
  assert(!titles.some((t) => t.includes("toaster") || t.includes("Gardening")), "bruit exclu");
  assert(titles.includes("OpenAI announces new model"), "signal pertinent conservé");
  await rm(dir, { recursive: true, force: true });
});

await test("une source en erreur ne casse pas le run et est signalée", async () => {
  const dir = await mkdtemp(join(tmpdir(), "radar-"));
  const fetcher = async (url) => {
    if (url.includes("/rss")) return RSS_SAMPLE;
    throw new Error("HTTP 503");
  };
  const sources = [
    { id: "rss", label: "RSS Test", type: "rss", url: "https://example.com/rss" },
    { id: "dead", label: "Dead", type: "rss", url: "https://example.com/dead" },
  ];
  const r = await mod.run({ radarDir: dir, sources, fetcher, now: () => "2026-12-01T10:00:00Z" });
  assert(r.newCount === 2, "la source vivante produit ses items");
  assert(r.errors.length === 1 && r.errors[0].startsWith("dead:"), `erreur signalée : ${r.errors.join(",")}`);
  await rm(dir, { recursive: true, force: true });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
