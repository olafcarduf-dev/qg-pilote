import assert from 'node:assert/strict';
import { signRequest, buildHeaders, scalePrice, buildOrderBody, parseArgs, BASE_TESTNET } from '../scripts/phemex-bot.mjs';

let ok = 0;
const fails = [];
const atest = async (name, fn) => {
  try { await fn(); ok++; console.log('  ok  ' + name); }
  catch (e) { fails.push(name); console.error('FAIL  ' + name + ' :: ' + e.message); }
};

// Vecteur 1 : exemple officiel de la doc Phemex (GET /accounts/accountPositions?currency=BTC, expiry 1575735514)
await atest('signature GET = vecteur doc Phemex', async () => {
  const sig = signRequest('test-secret-123', '/accounts/accountPositions', 'currency=BTC', 1575735514, '');
  assert.equal(sig, 'b56cc31737c37f41ef02e25c8e0f4e31681494a7c033e9cd932e484525f96a80');
});

await atest('signature POST = vecteur doc Phemex (body exemple /orders)', async () => {
  const body = JSON.stringify({ symbol: 'BTCUSD', clOrdID: 'uuid-1573058952273', side: 'Sell', priceEp: 93185000, orderQty: 7, ordType: 'Limit', reduceOnly: false, timeInForce: 'GoodTillCancel', takeProfitEp: 0, stopLossEp: 0 });
  const sig = signRequest('test-secret-123', '/orders', '', 1575735514, body);
  assert.equal(sig, 'd7a427349c85eece8865a95712e072e8feeb79945468e96bf5fc9485bd7b9c2e');
});

await atest('buildHeaders porte les 3 en-têtes requis et ne fuit pas le secret', async () => {
  const h = buildHeaders('my-key', 'test-secret-123', '/g-accounts/accountPositions', 'currency=USDT', 1700000000);
  assert.equal(h['x-phemex-access-token'], 'my-key');
  assert.equal(h['x-phemex-request-expiry'], '1700000000');
  assert.match(h['x-phemex-request-signature'], /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(h).includes('test-secret-123'));
});

await atest('scalePrice met à l’échelle ×1e8 et refuse les prix invalides', async () => {
  assert.equal(scalePrice(30000), 3000000000000);
  assert.equal(scalePrice('0.5'), 50000000);
  assert.throws(() => scalePrice(0));
  assert.throws(() => scalePrice(-5));
  assert.throws(() => scalePrice('abc'));
});

await atest('buildOrderBody : Limit avec priceEp, qty entière, clOrdID présent', async () => {
  const b = buildOrderBody({ symbol: 'BTCUSDT', side: 'Buy', qty: 10, price: 30000 });
  assert.equal(b.symbol, 'BTCUSDT');
  assert.equal(b.side, 'Buy');
  assert.equal(b.orderQty, 10);
  assert.equal(b.priceEp, 3000000000000);
  assert.equal(b.ordType, 'Limit');
  assert.match(b.clOrdID, /^[0-9a-f-]{36}$/);
});

await atest('buildOrderBody refuse les entrées dangereuses', async () => {
  assert.throws(() => buildOrderBody({ symbol: 'BTC USDT;rm', side: 'Buy', qty: 1, price: 1 }));
  assert.throws(() => buildOrderBody({ symbol: 'BTCUSDT', side: 'Hack', qty: 1, price: 1 }));
  assert.throws(() => buildOrderBody({ symbol: 'BTCUSDT', side: 'Buy', qty: 0, price: 1 }));
  assert.throws(() => buildOrderBody({ symbol: 'BTCUSDT', side: 'Buy', qty: 1.5, price: 1 }));
  assert.throws(() => buildOrderBody({ symbol: 'BTCUSDT', side: 'Buy', qty: 1, price: -1 }));
});

await atest('parseArgs : dry-run par défaut, --execute et --testnet explicites', async () => {
  const a = parseArgs(['order', '--symbol', 'BTCUSDT', '--side', 'Buy', '--qty', '10', '--price', '30000']);
  assert.equal(a.cmd, 'order');
  assert.equal(a.opts.symbol, 'BTCUSDT');
  assert.equal(a.execute, false);
  assert.equal(a.testnet, false);
  const b = parseArgs(['order', '--symbol', 'BTCUSDT', '--side', 'Buy', '--qty', '10', '--price', '30000', '--execute', '--testnet']);
  assert.equal(b.execute, true);
  assert.equal(b.testnet, true);
  assert.equal(BASE_TESTNET, 'https://testnet-api.phemex.com');
});

console.log(`\n${ok} ok, ${fails.length} échec(s)`);
if (fails.length) process.exit(1);
