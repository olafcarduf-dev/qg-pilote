#!/usr/bin/env node
// Radar veille IA — QG multi-agents de Ti Tar
// Scrute les sources officielles IA toutes les 30 min via GitHub Actions (repo public = minutes gratuites).
// Sortie : radar/latest.json (mémoire machine, 100 derniers éléments) + radar/latest.md (lecture humaine).
// Ne contient AUCUNE donnée personnelle : uniquement des titres/liens publics.
// Aucune écriture vers Notion ici : les agents Vibe digèrent ce flux aux passages 14h50/17h20.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const RADAR_DIR = join(__dirname, "..", "radar");
const UA = "Mozilla/5.0 (compatible; QGRadar/1.0; +https://github.com/olafcarduf-dev/qg-pilote)";

// ----- Sources -------------------------------------------------------------
// type "rss" (RSS 2.0), "atom", ou "html" (scraping dédié). "hn" = RSS avec filtre mots-clés.
const SOURCES = [
  { id: "openai", label: "OpenAI", type: "rss", url: "https://openai.com/news/rss.xml" },
  { id: "mistral", label: "Mistral AI", type: "rss", url: "https://mistral.ai/news/rss/" },
  { id: "google-ai", label: "Google AI Blog", type: "rss", url: "https://blog.google/technology/ai/rss/" },
  { id: "deepmind", label: "Google DeepMind", type: "rss", url: "https://deepmind.google/blog/rss.xml" },
  { id: "google-research", label: "Google Research", type: "rss", url: "https://research.google/blog/rss/" },
  { id: "huggingface", label: "Hugging Face", type: "rss", url: "https://huggingface.co/blog/feed.xml" },
  { id: "anthropic", label: "Anthropic", type: "html", url: "https://www.anthropic.com/news" },
  { id: "hn", label: "Hacker News (signal communautaire)", type: "hn", url: "https://news.ycombinator.com/rss" },
];

const HN_KEYWORDS = /(launch|announc|releas|introduc|open.?sourc|\bGPT\b|\bLLM\b|\bagent|\bAI\b|\bmodel\b|Claude|Gemini|Mistral|Llama|diffusion|Copilot|Anthropic|OpenAI|DeepMind)/i;
const MAX_HN_PER_RUN = 3;
const MAX_NEW_PER_RUN = 12;
const MAX_LATEST = 100;
const MAX_SEEN = 2000;
const FETCH_TIMEOUT_MS = 15000;

// ----- Parsing (zéro dépendance) -------------------------------------------
function decodeEntities(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

export function parseRss(xml) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/g) || [];
  for (const b of blocks) {
    const title = decodeEntities(b.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1]);
    let link = decodeEntities(b.match(/<link[^>]*>([\s\S]*?)<\/link>/)?.[1]);
    const guid = decodeEntities(b.match(/<guid[^>]*>([\s\S]*?)<\/guid>/)?.[1]);
    const pubDate = decodeEntities(b.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/)?.[1]);
    if (!link && guid && /^https?:/.test(guid)) link = guid;
    if (!title || !link) continue;
    items.push({ title, url: link, published: pubDate || "" });
  }
  return items;
}

export function parseAtom(xml) {
  const items = [];
  const blocks = xml.match(/<entry[\s>][\s\S]*?<\/entry>/g) || [];
  for (const b of blocks) {
    const title = decodeEntities(b.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1]);
    const link = decodeEntities(
      (b.match(/<link[^>]*href="([^"]+)"[^>]*\/>/) || b.match(/<link[^>]*href="([^"]+)"/))?.[1]
    );
    const id = decodeEntities(b.match(/<id[^>]*>([\s\S]*?)<\/id>/)?.[1]);
    const updated = decodeEntities(b.match(/<updated[^>]*>([\s\S]*?)<\/updated>/)?.[1]);
    if (!title || !link) continue;
    items.push({ title, url: link, published: updated || id || "" });
  }
  return items;
}

// Page /news d'Anthropic : pas de RSS, on extrait les slugs d'articles.
export function extractAnthropic(html) {
  const slugs = new Set();
  const re = /href="\/news\/([a-z0-9][a-z0-9-]{2,})"/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const slug = m[1];
    if (["announcements", "research", "company", "policy", ""]?.includes(slug)) continue;
    slugs.add(slug);
  }
  return [...slugs].slice(0, 30).map((slug) => ({
    title: slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    url: `https://www.anthropic.com/news/${slug}`,
    published: "",
  }));
}

// ----- Logique -------------------------------------------------------------
function hashId(url) {
  return createHash("sha1").update(url).digest("hex").slice(0, 16);
}

function newIdFor(url) {
  return hashId(url);
}

async function fetchText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "*/*" },
      signal: ctrl.signal,
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

async function loadJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return fallback;
  }
}

async function collectSource(src, fetcher) {
  try {
    const text = await fetcher(src.url);
    let items = [];
    if (src.type === "rss" || src.type === "hn") items = parseRss(text);
    else if (src.type === "atom") items = parseAtom(text);
    else if (src.type === "html") items = extractAnthropic(text);
    if (src.type === "hn") items = items.filter((i) => HN_KEYWORDS.test(i.title)).slice(0, MAX_HN_PER_RUN);
    return { src, items, error: null };
  } catch (e) {
    return { src, items: [], error: String(e && e.message ? e.message : e) };
  }
}

function renderMarkdown(latest, updatedAt) {
  const lines = [
    "# 📡 Radar veille IA",
    "",
    `Dernier scan : ${updatedAt} (toutes les 30 min, sources officielles).`,
    "",
    "Flux machine : [latest.json](./latest.json). Agents : piocher ici, dédoublonner contre le journal avant d'écrire.",
    "",
  ];
  const top = latest.slice(0, 20);
  if (top.length === 0) lines.push("_Aucun élément détecté pour l'instant._");
  for (const it of top) {
    const d = it.seenAt?.slice(0, 16).replace("T", " ") || "";
    lines.push(`- **${it.source}** — [${it.title}](${it.url}) ${it.published ? `(${it.published})` : ""} _détecté ${d} UTC_`);
  }
  return lines.join("\n") + "\n";
}

// ----- Exécution -----------------------------------------------------------
export async function run({ radarDir = RADAR_DIR, sources = SOURCES, fetcher = fetchText, now = () => new Date().toISOString() } = {}) {
  const state = await loadJson(join(radarDir, "state.json"), { seen: [] });
  const seen = new Set(state.seen || []);
  const prevRaw = await loadJson(join(radarDir, "latest.json"), []);
  const prevLatest = Array.isArray(prevRaw) ? prevRaw : (prevRaw.items || []);
  const updatedAt = now();

  const results = [];
  for (const src of sources) results.push(await collectSource(src, fetcher));

  const fresh = [];
  let errors = [];
  for (const r of results) {
    if (r.error) errors.push(`${r.src.id}: ${r.error}`);
    for (const it of r.items) {
      const id = newIdFor(it.url);
      if (seen.has(id)) continue;
      if (fresh.length >= MAX_NEW_PER_RUN) break;
      seen.add(id);
      fresh.push({
        id,
        source: r.src.label,
        sourceId: r.src.id,
        title: it.title.slice(0, 300),
        url: it.url,
        published: (it.published || "").slice(0, 60),
        seenAt: updatedAt,
      });
    }
  }

  const latest = [...fresh, ...prevLatest].slice(0, MAX_LATEST);
  const seenArr = [...seen].slice(-MAX_SEEN);

  await mkdir(radarDir, { recursive: true });
  await writeFile(join(radarDir, "latest.json"), JSON.stringify({ updatedAt, count: latest.length, items: latest }, null, 2));
  await writeFile(join(radarDir, "state.json"), JSON.stringify({ updatedAt, seen: seenArr }, null, 2));
  await writeFile(join(radarDir, "latest.md"), renderMarkdown(latest, updatedAt));

  return { newCount: fresh.length, total: latest.length, errors };
}

// CLI direct (pas d'import) : lancer le radar pour de vrai.
const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (invokedDirectly) {
  run()
    .then((r) => {
      console.log(`radar: ${r.newCount} nouveau(x), ${r.total} au total, ${r.errors.length} erreur(s) de source`);
      if (r.errors.length) console.log("erreurs:", r.errors.join(" | "));
      if (r.errors.length >= SOURCES.length) process.exitCode = 1; // toutes les sources en échec = anormal
    })
    .catch((e) => {
      console.error("radar: échec:", e);
      process.exit(1);
    });
}
