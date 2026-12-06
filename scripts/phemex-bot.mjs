#!/usr/bin/env node
// Bot Phemex local — QG Pilote (scripts/phemex-bot.mjs)
// À lancer UNIQUEMENT sur ta machine. Identifiants via variables d'environnement
// PHEMEX_API_KEY / PHEMEX_API_SECRET : jamais commités, jamais affichés en clair.
//
//   node scripts/phemex-bot.mjs status [--testnet]
//   node scripts/phemex-bot.mjs order --symbol BTCUSDT --side Buy --qty 10 --price 30000 [--testnet] [--execute]
//   node scripts/phemex-bot.mjs cancel-all --symbol BTCUSDT [--testnet] [--execute]
//
// SANS --execute : dry-run, aucun ordre n'est envoyé (la requête signée est seulement décrite).
// --qty est exprimé en contrats (unité de l'exchange), --price en USD (mis à l'échelle priceEp ×1e8).
// Teste d'abord sur --testnet avec une clé API de testnet.

import { createHmac, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export const BASE_MAIN = "https://api.phemex.com";
export const BASE_TESTNET = "https://testnet-api.phemex.com";
export const PRICE_SCALE = 1e8;

// Signature REST Phemex : HMAC-SHA256(secret, path + query + expiry + body), hex.
export function signRequest(secret, path, query, expiry, body = "") {
  return createHmac("sha256", secret).update(path + (query || "") + String(expiry) + (body || "")).digest("hex");
}

export function buildHeaders(apiKey, secret, path, query, expiry, body = "") {
  return {
    "x-phemex-access-token": apiKey,
    "x-phemex-request-expiry": String(expiry),
    "x-phemex-request-signature": signRequest(secret, path, query, expiry, body),
    "Content-Type": "application/json"
  };
}

export function scalePrice(usd) {
  if (!Number.isFinite(+usd) || +usd <= 0) throw new Error("prix invalide : " + usd);
  return Math.round(+usd * PRICE_SCALE);
}

export function buildOrderBody({ symbol, side, qty, price, ordType = "Limit", reduceOnly = false }) {
  if (!/^[A-Za-z0-9]+$/.test(symbol || "")) throw new Error("symbole invalide : " + symbol);
  if (!["Buy", "Sell"].includes(side)) throw new Error("side doit être Buy ou Sell");
  const q = +qty;
  if (!Number.isInteger(q) || q <= 0) throw new Error("qty doit être un entier de contrats > 0 : " + qty);
  const body = {
    symbol: symbol.toUpperCase(),
    clOrdID: randomUUID(),
    side,
    orderQty: q,
    ordType,
    timeInForce: "GoodTillCancel",
    reduceOnly
  };
  if (ordType === "Limit") body.priceEp = scalePrice(price);
  return body;
}

export function parseArgs(argv) {
  const args = { _: [], flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) args.flags.add(a.slice(2));
    else args._.push(a);
  }
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--") && argv[i + 1] && !argv[i + 1].startsWith("--")) { opts[argv[i].slice(2)] = argv[++i]; }
  }
  return { cmd: args._[0] || null, opts, execute: args.flags.has("execute"), testnet: args.flags.has("testnet"), flags: args.flags };
}

async function apiRequest({ base, apiKey, secret, method, path, query = "", body = "" }) {
  const expiry = Math.floor(Date.now() / 1000) + 60;
  const url = base + path + (query ? "?" + query : "");
  const res = await fetch(url, { method, headers: buildHeaders(apiKey, secret, path, query, expiry, body), body: body || undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* réponse non JSON */ }
  return { http: res.status, json, text };
}

function printPositions(data) {
  const acc = data.account || {};
  const bal = acc.accountBalanceRv != null ? +acc.accountBalanceRv : (acc.accountBalanceEv != null ? +acc.accountBalanceEv / 1e8 : null);
  console.log("Solde compte :", bal != null && Number.isFinite(bal) ? bal + " " + (acc.currency || "USDT") : "n/d");
  const list = Array.isArray(data.positions) ? data.positions : [];
  const open = list.filter((p) => Math.abs(+p.size || +p.sizeRq || 0) > 0);
  if (!open.length) { console.log("Aucune position ouverte."); return; }
  for (const p of open) {
    const sz = Math.abs(+p.size || +p.sizeRq || 0);
    console.log(
      `${p.symbol}  ${p.posSide || p.side || ""}  qty=${sz}` +
      `  entry=${+(p.avgEntryPriceRp ?? +p.avgEntryPriceEp / 1e8)}` +
      `  mark=${+(p.markPriceRp ?? +p.markPriceEp / 1e8)}` +
      `  liq=${+(p.liquidationPriceRp ?? +p.liquidationPriceEp / 1e8)}` +
      `  uPnL=${+(p.unRealizedPnlRv ?? +p.unrealisedPnlEv / 1e8)}  lev=${+(p.leverageRr ?? +p.leverageEr / 1e10)}`
    );
  }
}

async function main() {
  const { cmd, opts, execute, testnet } = parseArgs(process.argv.slice(2));
  const apiKey = process.env.PHEMEX_API_KEY;
  const secret = process.env.PHEMEX_API_SECRET;
  const base = testnet ? BASE_TESTNET : BASE_MAIN;
  console.log(`Environnement : ${testnet ? "TESTNET" : "MAINNET"} (${base})`);
  if (!apiKey || !secret) {
    console.error("ERREUR : définis PHEMEX_API_KEY et PHEMEX_API_SECRET dans l'environnement.");
    console.error("Exemple : PHEMEX_API_KEY=… PHEMEX_API_SECRET=… node scripts/phemex-bot.mjs status --testnet");
    process.exit(2);
  }
  console.log(`Clé utilisée : ${apiKey.slice(0, 4)}…${apiKey.slice(-4)} (secret jamais affiché)`);
  if (!cmd || !["status", "order", "cancel-all"].includes(cmd)) {
    console.error("Usage : status | order --symbol S --side Buy|Sell --qty N --price P [--execute] | cancel-all --symbol S [--execute]   (+ --testnet)");
    process.exit(2);
  }

  if (cmd === "status") {
    const r = await apiRequest({ base, apiKey, secret, method: "GET", path: "/g-accounts/accountPositions", query: "currency=USDT" });
    if (r.http !== 200 || !r.json || r.json.code !== 0) {
      console.error("Échec status :", r.http, r.text.slice(0, 300));
      process.exit(1);
    }
    printPositions(r.json.data || {});
    return;
  }

  if (cmd === "cancel-all") {
    const symbol = (opts.symbol || "").toUpperCase();
    if (!symbol) { console.error("--symbol requis"); process.exit(2); }
    const q = `symbol=${encodeURIComponent(symbol)}`;
    if (!execute) {
      console.log(`DRY-RUN : aucun ordre annulé. AURAIT envoyé DELETE /g-orders/all?${q}`);
      return;
    }
    const r = await apiRequest({ base, apiKey, secret, method: "DELETE", path: "/g-orders/all", query: q });
    console.log(r.http, r.text.slice(0, 300));
    if (r.http !== 200 || !r.json || r.json.code !== 0) process.exit(1);
    return;
  }

  if (cmd === "order") {
    let body;
    try {
      body = buildOrderBody({ symbol: opts.symbol, side: opts.side, qty: opts.qty, price: opts.price, ordType: opts.type || "Limit" });
    } catch (e) {
      console.error("Paramètres invalides :", e.message);
      process.exit(2);
    }
    const bodyStr = JSON.stringify(body);
    if (!execute) {
      console.log("DRY-RUN : aucun ordre envoyé. AURAIT envoyé PUT /g-orders/create");
      console.log("Corps :", bodyStr);
      console.log("(ajoute --execute pour réellement passer l'ordre — teste d'abord avec --testnet)");
      return;
    }
    if (!testnet) console.log("ATTENTION : ordre sur MAINNET.");
    const r = await apiRequest({ base, apiKey, secret, method: "PUT", path: "/g-orders/create", query: `symbol=${encodeURIComponent(body.symbol)}&side=${body.side}&orderQty=${body.orderQty}&priceEp=${body.priceEp}&ordType=${body.ordType}&timeInForce=${body.timeInForce}&clOrdID=${body.clOrdID}&reduceOnly=${body.reduceOnly}` });
    console.log(r.http, r.text.slice(0, 300));
    if (r.http !== 200 || !r.json || r.json.code !== 0) process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error("ERREUR :", e.message); process.exit(1); });
}
