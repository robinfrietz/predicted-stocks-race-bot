// Batam Equities — live paper-trading bot for predicted.gg (US stocks).
//
// Strategy: low-variance trend following sized for MPPM(gamma=10). Total
// equity exposure is capped at 40% of the paper account, split across
// SPY/QQQ/AAPL/NVDA. Each name's target weight scales with its fast/slow
// EMA spread sampled from Yahoo Finance public quotes; rebalancing happens only
// outside a drift band, a few times per session at most. Orders are only
// attempted while the NYSE regular session is open (14:30-21:00 UTC,
// Mon-Fri); the venue refuses orders outside it anyway.
//
// Every race order is tagged client_order_id = mf1.<commit8>.<n> as the
// bounty requires. The API key comes from CT_API_KEY and is never committed.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = process.env.PREDICTED_API_URL ?? 'https://api.predicted.gg';
const KEY = process.env.CT_API_KEY;
const COMMIT8 = process.env.COMMIT8 ?? 'devlocal';
const STATE_FILE = process.env.BOT_STATE ?? new URL('./state.json', import.meta.url).pathname;
const TICK_MS = Number(process.env.TICK_MS ?? 15 * 60 * 1000);

const SYMBOLS = [
  { symbol: 'SPY', cap: 0.16 },
  { symbol: 'QQQ', cap: 0.12 },
  { symbol: 'AAPL', cap: 0.06 },
  { symbol: 'NVDA', cap: 0.06 },
];
const MAX_EXPOSURE = 0.4;
const DRIFT_BAND = 0.0004;
const MIN_NOTIONAL = 100;

if (!KEY) {
  console.error('CT_API_KEY is required');
  process.exit(1);
}

function loadState() {
  if (existsSync(STATE_FILE)) {
    try {
      return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    } catch {
      /* fresh state below */
    }
  }
  return { counter: 0, emas: {} };
}

function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${path} -> ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  }
  return body;
}

async function quote(symbol) {
  // Stooq's public CSV endpoint started returning 404 / bot checks, so quotes
  // come from Yahoo Finance's public chart API (regularMarketPrice).
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1m&range=1d`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 batam-equities-bot' } });
  if (!res.ok) throw new Error(`yahoo ${symbol} -> ${res.status}`);
  const data = await res.json();
  const close = Number(data?.chart?.result?.[0]?.meta?.regularMarketPrice);
  if (!Number.isFinite(close) || close <= 0) throw new Error(`yahoo ${symbol} bad quote`);
  return close;
}

function marketOpen(now = new Date()) {
  const day = now.getUTCDay();
  if (day === 0 || day === 6) return false;
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  return minutes >= 14 * 60 + 30 && minutes < 21 * 60;
}

function updateEma(state, symbol, price) {
  const e = state.emas[symbol] ?? { fast: price, slow: price, samples: 0 };
  e.fast += (2 / 7) * (price - e.fast);
  e.slow += (2 / 25) * (price - e.slow);
  e.samples += 1;
  state.emas[symbol] = e;
  return e;
}

function trendScore(ema, price) {
  const spread = (ema.fast - ema.slow) / price;
  return Math.max(-1, Math.min(1, spread * 160));
}

async function placeOrder(state, symbol, side, qty) {
  state.counter += 1;
  const clientOrderId = `mf1.${COMMIT8}.${state.counter}`;
  const order = {
    client_order_id: clientOrderId,
    symbol,
    asset_class: 'stock',
    side,
    qty: String(Math.max(1, Math.floor(qty))),
    type: 'market',
    time_in_force: 'gtc',
  };
  const resp = await api('/v1/orders', { method: 'POST', body: JSON.stringify(order) });
  console.log(new Date().toISOString(), clientOrderId, side, order.qty, symbol,
    'status', resp.order?.status, 'filled', resp.order?.filled_qty);
  saveState(state);
  return resp;
}

async function tick(state) {
  if (!marketOpen()) {
    console.log(new Date().toISOString(), 'NYSE closed, waiting');
    return;
  }
  const account = await api('/v1/account');
  const equity = Number(account.equity ?? account.cash ?? 100000);
  const positions = await api('/v1/positions');
  const held = {};
  for (const p of positions.items ?? positions.positions ?? []) {
    held[p.symbol] = Number(p.qty ?? p.quantity ?? 0);
  }
  console.log(new Date().toISOString(), 'equity', equity.toFixed(2), 'held', held);

  let plannedExposure = 0;
  const plans = [];
  for (const cfg of SYMBOLS) {
    const price = await quote(cfg.symbol);
    const ema = updateEma(state, cfg.symbol, price);
    const score = trendScore(ema, price);
    const targetWeight = cfg.cap * Math.max(0.05, 0.5 + 0.5 * score);
    plannedExposure += targetWeight;
    plans.push({ ...cfg, price, score, targetWeight });
  }
  if (plannedExposure > MAX_EXPOSURE) {
    const scale = MAX_EXPOSURE / plannedExposure;
    for (const plan of plans) plan.targetWeight *= scale;
  }

  for (const plan of plans) {
    const currentQty = held[plan.symbol] ?? 0;
    const currentValue = currentQty * plan.price;
    const targetValue = plan.targetWeight * equity;
    const delta = targetValue - currentValue;
    console.log(plan.symbol, 'price', plan.price, 'score', plan.score.toFixed(3),
      'target$', targetValue.toFixed(0), 'current$', currentValue.toFixed(0));
    if (Math.abs(delta) < Math.max(MIN_NOTIONAL, DRIFT_BAND * equity)) continue;
    const side = delta > 0 ? 'buy' : 'sell';
    let qty = Math.abs(delta) / plan.price;
    if (side === 'sell') qty = Math.min(qty, currentQty);
    if (Math.floor(qty) < 1) continue;
    await placeOrder(state, plan.symbol, side, qty);
  }
  saveState(state);
}

const state = loadState();
for (;;) {
  try {
    await tick(state);
  } catch (err) {
    console.error(new Date().toISOString(), 'tick failed:', err.message);
  }
  if (process.env.ONCE === '1') break;
  await new Promise((resolve) => setTimeout(resolve, TICK_MS));
}
