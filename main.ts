// Token Radar, model radar-4 — FIELD MANUAL variant (Node 22+, standard library only).
//
// radar-4 changes over radar-3:
//   - Comps are protocols with mcap_usd > 0 AND tvl_usd > 0 (128). The 16
//     protocols with mcap 0 or negative are excluded from fitting, not
//     silently counted (radar-3's truthiness check let a -1 mcap through).
//   - The size curve is FITTED at runtime: OLS on log(mcap) = a + b*log(tvl)
//     over the 128 comps. A category with fewer than 3 comps falls back to
//     the size curve, not to a global median.
//   - Every term is validated held-out twice (every 5th slug, two offsets),
//     for the size curve alone and for the full model. The numbers are
//     printed, however bad they are: TVL alone is a weak predictor of
//     market cap and the ranking is a fitted ordering, not a price.
//   - Token odds are a logistic regression fitted at runtime on the peers'
//     record (token-bearing comps = launched, strict pre-token pool = not
//     yet launched), scored held-out with AUC and Brier. Odds are a proxy:
//     how much a protocol resembles launched peers, not a forecast of any
//     team's plans.
//   - Farm plans end in a verdict that leads with net $/hour: total cost,
//     total time, expected value (odds x implied x 0.0001, a 1-basis-point
//     capture share for a single farmer), and net per hour. A negative
//     verdict is printed as negative.
//   - The ledger accounts for all 758 protocols in the snapshot.
//
// Gas assumptions (assumptions, not measured fees): Ethereum $8/tx,
// Arbitrum $0.50, Base $0.30, Solana $0.05, BNB Chain $0.30, other $1.00.
// Test deposits are recoverable and are NOT counted as cost; only gas and
// fees are. Every step carries its own cost and time.
//
// Writes board.json, data.js, dashboard/, screenshots/ and dossier.json
// to MAKEFUN_OUTPUT_DIR. Usage:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-4';

/** Growth weight: a hot week moves the value, it does not define it. */
const GROWTH_WEIGHT = 0.75;
/** Momentum is clamped to this band before it is weighted. */
const GROWTH_FLOOR = -60;
const GROWTH_CAP = 80;
/** TVL-size bonus thresholds in whole dollars. */
const SIZE_BIG_TVL = 1_000_000_000;
const SIZE_MID_TVL = 250_000_000;
/** Base multiple is clamped to this band, category median or size curve alike. */
const BASE_MIN = 0.05;
const BASE_MAX = 0.80;
/** A category needs this many comps before its own median is trusted. */
const CAT_MIN_COMPS = 3;
/** A single farmer's capture share, in implied value: 1 basis point. */
const CAPTURE_SHARE = 0.0001;
/** Rows on the board below the watchlist: the 158 highest-TVL pre-token. */
const BELOW_FLOOR_ROWS = 158;
/** Live tokens shown apart from the board, never ranked as launches. */
const LIVE_ROWS = 12;

type P = { slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number; change_7d: number | null; mcap_usd: number | null; listed_at: string | null; gecko_id: string | null; symbol: string | null };

function arg(n: string, f: string): string { const i = process.argv.indexOf(`--${n}`); return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1]! : f; }

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) { process.stderr.write(`no snapshot at ${inputFile}\n`); process.exit(2); }

const snap = JSON.parse(readFileSync(inputFile, 'utf8'));
const protocols = snap.protocols as P[];
const asOfMs = new Date(snap.as_of + 'T00:00:00Z').getTime();
const watch = new Set<string>(snap.watchlist as string[]);

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
function median(v: number[]): number { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; }
function ageDays(p: P): number | null {
  if (!p.listed_at) return null;
  return Math.max(0, Math.floor((asOfMs - new Date(p.listed_at + 'T00:00:00Z').getTime()) / 86400000));
}
const money = (n: number): string => '$' + Math.round(n).toLocaleString('en-US');

// ---------------------------------------------------------------- comps and the size curve

/** Token-bearing comps: mcap strictly positive and TVL positive. 128 of them. */
const comps = protocols
  .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
  .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

/** OLS on log(mcap) = a + b * log(tvl). Returns a, b, R2. */
function ols(xs: number[], ys: number[]): { a: number; b: number; r2: number } {
  const n = xs.length;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let sxy = 0; let sxx = 0; let sst = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i]! - mx) * (ys[i]! - my); sxx += (xs[i]! - mx) ** 2; sst += (ys[i]! - my) ** 2; }
  const b = sxy / sxx;
  const a = my - b * mx;
  let ssr = 0;
  for (let i = 0; i < n; i++) ssr += (ys[i]! - (a + b * xs[i]!)) ** 2;
  return { a, b, r2: 1 - ssr / sst };
}

const sizeCurve = ols(comps.map((p) => Math.log(p.tvl_usd)), comps.map((p) => Math.log(p.mcap_usd!)));

/** Category medians of mcap/TVL among comps, with comp counts. */
function catMedians(list: P[]): Map<string, { med: number; n: number }> {
  const byCat = new Map<string, number[]>();
  for (const p of list) {
    const r = p.mcap_usd! / p.tvl_usd;
    if (!byCat.has(p.category ?? '')) byCat.set(p.category ?? '', []);
    byCat.get(p.category ?? '')!.push(r);
  }
  const out = new Map<string, { med: number; n: number }>();
  for (const [c, vals] of byCat) out.set(c, { med: median(vals), n: vals.length });
  return out;
}
const catMed = catMedians(comps);

/** The base multiple for a protocol: its category median when the category
 *  has enough comps, else the fitted size curve's implied mcap/TVL ratio.
 *  Either way clamped to [0.05, 0.80]. */
function baseFor(p: P, medians: Map<string, { med: number; n: number }>, curve: { a: number; b: number }): { base: number; source: string } {
  const c = medians.get(p.category ?? '');
  if (c && c.n >= CAT_MIN_COMPS) return { base: clamp(c.med, BASE_MIN, BASE_MAX), source: 'category median' };
  const ratio = Math.exp(curve.a + curve.b * Math.log(p.tvl_usd)) / p.tvl_usd;
  return { base: clamp(ratio, BASE_MIN, BASE_MAX), source: 'size curve' };
}

function growthPct(p: P): number {
  return clamp(typeof p.change_7d === 'number' ? p.change_7d : 0, GROWTH_FLOOR, GROWTH_CAP);
}

/** The full radar-4 value model, given fitted pieces (so held-out runs can
 *  pass train-only fits). Returns the implied value and every term. */
function score(p: P, medians: Map<string, { med: number; n: number }>, curve: { a: number; b: number }): {
  implied: number; base: number; baseSource: string; growth: number; growthMult: number;
  maturityMult: number; chainMult: number; sizeBonus: number; age: number | null;
} {
  const { base, source } = baseFor(p, medians, curve);
  const g = growthPct(p);
  const gm = 1 + (g / 100) * GROWTH_WEIGHT;
  const age = ageDays(p);
  const mm = 0.6 + (Math.min(age ?? 365, 1095) / 1095) * 0.4;
  const chm = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 3);
  const sb = p.tvl_usd >= SIZE_BIG_TVL ? 1.05 : p.tvl_usd >= SIZE_MID_TVL ? 1.02 : 1;
  const implied = Math.max(1, Math.round(p.tvl_usd * base * gm * mm * chm * sb));
  return { implied, base, baseSource: source, growth: g, growthMult: gm, maturityMult: mm, chainMult: chm, sizeBonus: sb, age };
}

// ---------------------------------------------------------------- held-out validation

/** Held-out check on one offset: every 5th slug, test indices i % 5 == offset.
 *  Fits the size curve and the category medians on the TRAIN comps only. */
function heldOut(offset: number): { sizeErr: number; sizeBias: number; fullErr: number; fullBias: number; n: number } {
  const test = comps.filter((_, i) => i % 5 === offset);
  const train = comps.filter((_, i) => i % 5 !== offset);
  const curve = ols(train.map((p) => Math.log(p.tvl_usd)), train.map((p) => Math.log(p.mcap_usd!)));
  const medians = catMedians(train);
  const sizeErrs: number[] = []; const sizeBias: number[] = [];
  const fullErrs: number[] = []; const fullBias: number[] = [];
  for (const p of test) {
    const sizePred = Math.exp(curve.a + curve.b * Math.log(p.tvl_usd));
    sizeErrs.push(Math.abs(sizePred - p.mcap_usd!) / p.mcap_usd!);
    sizeBias.push(Math.log(sizePred / p.mcap_usd!));
    const fullPred = score(p, medians, curve).implied;
    fullErrs.push(Math.abs(fullPred - p.mcap_usd!) / p.mcap_usd!);
    fullBias.push(Math.log(fullPred / p.mcap_usd!));
  }
  return { sizeErr: median(sizeErrs), sizeBias: median(sizeBias), fullErr: median(fullErrs), fullBias: median(fullBias), n: test.length };
}
const held0 = heldOut(0);
const held1 = heldOut(1);

// ---------------------------------------------------------------- token odds (logistic regression)

/** Strict pre-token pool: no token on record, and not a wrapped, bridged,
 *  staked, exchange or versioned product. */
const wrappedRe = /\b(wrapped|staked|staking)\b/i;
const exchNames = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const versionedRe = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const excludedCats = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const isPreToken = (p: P): boolean => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
const isPool = (p: P): boolean =>
  isPreToken(p) && !excludedCats.has(p.category ?? '') && !wrappedRe.test(p.name) &&
  !exchNames.some((e) => p.name.startsWith(e)) && !versionedRe.test(p.name);
const pool = protocols.filter(isPool);

function oddsFeatures(p: P): number[] {
  const age = ageDays(p);
  return [
    Math.log10(p.tvl_usd),
    (age ?? 365) / 365.25,
    (typeof p.change_7d === 'number' ? p.change_7d : 0) / 100,
    p.chains.length,
  ];
}

type OddsRec = { slug: string; x: number[]; y: number };
const oddsRecs: OddsRec[] = [
  ...comps.map((p) => ({ slug: p.slug, x: oddsFeatures(p), y: 1 })),
  ...pool.map((p) => ({ slug: p.slug, x: oddsFeatures(p), y: 0 })),
].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

/** Logistic regression: gradient descent, 2000 iterations, lr 0.1, from zero
 *  weights, features standardised on the training set. Deterministic. */
function fitLogistic(train: OddsRec[]): { predict: (x: number[]) => number } {
  const d = 4;
  const mu = [0, 0, 0, 0];
  for (const r of train) for (let j = 0; j < d; j++) mu[j]! += r.x[j]! / train.length;
  const sd = [0, 0, 0, 0];
  for (const r of train) for (let j = 0; j < d; j++) sd[j]! += (r.x[j]! - mu[j]!) ** 2 / train.length;
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j]!) || 1;
  const w = [0, 0, 0, 0, 0]; // bias + 4 weights
  for (let it = 0; it < 2000; it++) {
    const g = [0, 0, 0, 0, 0];
    for (const r of train) {
      const xs = [1, ...r.x.map((v, j) => (v - mu[j]!) / sd[j]!)];
      const z = w.reduce((s, wi, j) => s + wi * xs[j]!, 0);
      const pr = z > 500 ? 1 : 1 / (1 + Math.exp(-z));
      for (let j = 0; j < 5; j++) g[j]! += (pr - r.y) * xs[j]!;
    }
    for (let j = 0; j < 5; j++) w[j]! -= 0.1 * g[j]! / train.length;
  }
  return {
    predict: (x: number[]): number => {
      const xs = [1, ...x.map((v, j) => (v - mu[j]!) / sd[j]!)];
      const z = w.reduce((s, wi, j) => s + wi * xs[j]!, 0);
      return z > 500 ? 1 : 1 / (1 + Math.exp(-z));
    },
  };
}

/** AUC by the rank (Mann-Whitney) method; Brier is mean squared error. */
function auc(y: number[], pr: number[]): number {
  const pos = pr.filter((_, i) => y[i] === 1);
  const neg = pr.filter((_, i) => y[i] === 0);
  let c = 0;
  for (const a of pos) for (const b of neg) c += a > b ? 1 : a === b ? 0.5 : 0;
  return c / (pos.length * neg.length);
}
function brier(y: number[], pr: number[]): number {
  return y.reduce((s, yi, i) => s + (pr[i]! - yi) ** 2, 0) / y.length;
}
function scoreOdds(testIdx: (i: number) => boolean): { auc: number; brier: number; meanPred: number; actualRate: number; n: number } {
  const train = oddsRecs.filter((_, i) => !testIdx(i));
  const test = oddsRecs.filter((_, i) => testIdx(i));
  const m = fitLogistic(train);
  const pr = test.map((r) => m.predict(r.x));
  const y = test.map((r) => r.y);
  return { auc: auc(y, pr), brier: brier(y, pr), meanPred: pr.reduce((s, v) => s + v, 0) / pr.length, actualRate: y.reduce((s, v) => s + v, 0) / y.length, n: test.length };
}
const oddsHeld0 = scoreOdds((i) => i % 5 === 0);
const oddsHeld1 = scoreOdds((i) => i % 5 === 1);
const oddsFull = fitLogistic(oddsRecs);
const oddsInSample = (() => {
  const pr = oddsRecs.map((r) => oddsFull.predict(r.x));
  const y = oddsRecs.map((r) => r.y);
  return { auc: auc(y, pr), brier: brier(y, pr) };
})();
const oddsBySlug = new Map<string, number>(oddsRecs.map((r) => [r.slug, oddsFull.predict(r.x)]));

// In-sample (fitted) checks, for the validation table: the same metrics as
// held-out, scored on the comps/records the model was fitted to. In-sample
// always flatters the model; the held-out column is the honest one.
const inSample = (() => {
  const sizeErrs: number[] = []; const sizeBias: number[] = [];
  const fullErrs: number[] = []; const fullBias: number[] = [];
  for (const p of comps) {
    const sizePred = Math.exp(sizeCurve.a + sizeCurve.b * Math.log(p.tvl_usd));
    sizeErrs.push(Math.abs(sizePred - p.mcap_usd!) / p.mcap_usd!);
    sizeBias.push(Math.log(sizePred / p.mcap_usd!));
    const fullPred = score(p, catMed, sizeCurve).implied;
    fullErrs.push(Math.abs(fullPred - p.mcap_usd!) / p.mcap_usd!);
    fullBias.push(Math.log(fullPred / p.mcap_usd!));
  }
  const pr = oddsRecs.map((r) => oddsFull.predict(r.x));
  return {
    size_curve_median_abs_error: +median(sizeErrs).toFixed(4),
    size_curve_log_bias: +median(sizeBias).toFixed(2),
    full_model_median_abs_error: +median(fullErrs).toFixed(4),
    full_model_log_bias: +median(fullBias).toFixed(2),
    odds_mean_predicted: +(pr.reduce((s, v) => s + v, 0) / pr.length).toFixed(3),
    odds_actual_rate: +(oddsRecs.reduce((s, r) => s + r.y, 0) / oddsRecs.length).toFixed(3),
  };
})();

// ---------------------------------------------------------------- board selection

const watchRows = protocols.filter((p) => watch.has(p.slug));
const belowFloor = pool
  .filter((p) => !watch.has(p.slug))
  .sort((a, b) => b.tvl_usd - a.tvl_usd)
  .slice(0, BELOW_FLOOR_ROWS);
const selected = [...watchRows, ...belowFloor];

// ---------------------------------------------------------------- farm plans (costed verdicts)

/** Gas for one transaction on a chain, in whole dollars (assumption). */
const GAS: Record<string, number> = { Ethereum: 8, Arbitrum: 0.5, Base: 0.3, Solana: 0.05, 'BNB Chain': 0.3 };
const gasFor = (chain: string): number => GAS[chain] ?? 1;
const fmt2 = (n: number): string => n.toFixed(2);
const fmtHrs = (mins: number): string => (mins / 60).toFixed(2);

function verdict(p: P, odds: number, implied: number, totalCost: number, totalMins: number): string {
  const ev = odds * implied * CAPTURE_SHARE;
  const hrs = totalMins / 60;
  const net = (ev - totalCost) / hrs;
  const call = net >= 0
    ? 'Positive on expectation: the plan pays for its gas at these odds.'
    : 'Negative on expectation: at these odds the plan does not pay for its gas — run it only if you want the position itself, not the airdrop.';
  return `VERDICT — Net $${fmt2(net)}/hour. Total cost $${fmt2(totalCost)} (gas and fees only; test deposits are recoverable and are not counted as cost). Total time ${fmtHrs(totalMins)} hours. Expected value $${fmt2(ev)} = odds ${odds.toFixed(3)} x implied value ${money(implied)} x 0.0001 capture share. ${call}`;
}

function farm(p: P, odds: number, implied: number): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const g = gasFor(chain);
  const gStr = `$${fmt2(g)}`;
  if (p.slug === 'usdd') {
    // USDD is a stablecoin: a launch here would be a governance token,
    // not a new stablecoin. Its plan says so up front.
    const cost = 2 * g + 0.5; const mins = 70;
    return [
      `USDD is a stablecoin, not a plain DeFi protocol: a launch here would be a governance token, not a new stablecoin. Read the USDD docs and confirm the mint and redeem path on ${chain} before touching it. Cost: $0. Time: 20 minutes.`,
      `Mint or swap a $20-50 test amount of USDD on ${chain}, then redeem it to prove the peg path works both ways. Cost: ${gStr} gas. Time: 20 minutes.`,
      `Use USDD once in its core CDP function with a small position; record the fee and the time the round trip takes. Cost: ${gStr} gas + about $0.50 in fees. Time: 30 minutes.`,
      verdict(p, odds, implied, cost, mins),
    ];
  }
  if (p.category === 'Dexs') {
    const cost = 2 * g + 0.25; const mins = 55;
    return [
      `Swap $10-25 on ${p.name} (${chain}) to check routing, slippage and the exit path before committing more. Cost: ${gStr} gas + about $0.25 in fees. Time: 10 minutes.`,
      `Add $50-200 of liquidity to the main ${p.name} pool on ${chain}; check the pool's fee tier and impermanent-loss exposure first. Cost: ${gStr} gas. Time: 30 minutes.`,
      `Log your volume and pool share weekly in a sheet, and check whether ${p.name} runs a points or rewards program. Cost: $0. Time: 15 minutes.`,
      verdict(p, odds, implied, cost, mins),
    ];
  }
  if (p.category === 'Lending') {
    const cost = 2 * g + 1; const mins = 60;
    return [
      `Deposit $50-100 of collateral on ${p.name} (${chain}); confirm the borrow rate and the liquidation threshold before borrowing anything. Cost: ${gStr} gas. Time: 20 minutes.`,
      `Borrow a small amount against the collateral and repay it the same day to prove the full loop works. Cost: ${gStr} gas + about $1.00 in interest. Time: 30 minutes.`,
      `Check the health factor and the 7-day TVL trend weekly; set an alert below a health factor of 1.5. Cost: $0. Time: 10 minutes.`,
      verdict(p, odds, implied, cost, mins),
    ];
  }
  const cost = 2 * g + 0.5; const mins = 70;
  return [
    `Read ${p.name}'s docs and confirm the official contract and chain (${chain}) before depositing anything. Cost: $0. Time: 20 minutes.`,
    `Make a $20-50 test deposit on ${p.name} (${chain}) and withdraw it to prove the exit path works. Cost: ${gStr} gas. Time: 20 minutes.`,
    `Use the protocol's core function once with a small position; record the fee, slippage and time taken. Cost: ${gStr} gas + about $0.50 in fees. Time: 30 minutes.`,
    verdict(p, odds, implied, cost, mins),
  ];
}

// ---------------------------------------------------------------- rows

const rows = selected.map((p) => {
  const s = score(p, catMed, sizeCurve);
  const odds = +(oddsBySlug.get(p.slug) ?? 0).toFixed(3);
  const steps = farm(p, odds, s.implied);
  const ev = odds * s.implied * CAPTURE_SHARE;
  const totalCost = p.slug === 'usdd' || p.category !== 'Dexs' && p.category !== 'Lending' ? 2 * gasFor(p.chains[0] ?? 'Ethereum') + 0.5
    : p.category === 'Dexs' ? 2 * gasFor(p.chains[0] ?? 'Ethereum') + 0.25
    : 2 * gasFor(p.chains[0] ?? 'Ethereum') + 1;
  const totalMins = p.category === 'Dexs' ? 55 : p.category === 'Lending' ? 60 : 70;
  const netPerHour = (ev - totalCost) / (totalMins / 60);
  return {
    slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, mcap_usd: p.mcap_usd,
    listed_at: p.listed_at, gecko_id: p.gecko_id, symbol: p.symbol,
    token_status: 'pre-token', launch_eligible: true, watchlist: watch.has(p.slug),
    age_days: s.age, implied_value_usd: s.implied, odds,
    model: {
      base_multiple: +s.base.toFixed(4), base_source: s.baseSource,
      growth_pct: s.growth, growth_multiplier: +s.growthMult.toFixed(4),
      maturity_multiplier: +s.maturityMult.toFixed(4), chain_multiplier: +s.chainMult.toFixed(4),
      size_bonus: s.sizeBonus, age_days: s.age,
    },
    ev_usd: +ev.toFixed(2), total_cost_usd: +totalCost.toFixed(2),
    total_time_hours: totalMins / 60, net_per_hour_usd: +netPerHour.toFixed(2),
    farm_steps: steps,
  };
}).sort((a, b) => b.implied_value_usd - a.implied_value_usd).map((r, i) => ({ rank: i + 1, ...r }));

// Live tokens: the market's own values, kept apart from the launch board.
const live = protocols
  .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
  .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
  .slice(0, LIVE_ROWS)
  .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));

// ---------------------------------------------------------------- ledger (all 758 accounted for)

// The pre-token set is partitioned, in order, so every protocol lands once:
// category-excluded, wrapped-word name, exchange name, versioned name, pool.
const preToken = protocols.filter(isPreToken);
let remaining = [...preToken];
const take = (fn: (p: P) => boolean): number => { const n = remaining.filter(fn).length; remaining = remaining.filter((p) => !fn(p)); return n; };
const ledgerCat = take((p) => excludedCats.has(p.category ?? ''));
const ledgerWrapped = take((p) => wrappedRe.test(p.name));
const ledgerExchange = take((p) => exchNames.some((e) => p.name.startsWith(e)));
const ledgerVersioned = take((p) => versionedRe.test(p.name));
const ledgerPool = remaining.length; // == pool.length
const mcapNonPositive = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd <= 0).length;
const mcapNullTokenRecorded = protocols.filter((p) => p.mcap_usd === null && !isPreToken(p)).length;
const ledger = {
  total: protocols.length,
  ranked: rows.length,
  watchlist: watch.size,
  watchlist_covered: rows.filter((r) => r.watchlist).length,
  below_floor: belowFloor.length,
  live_shown: live.length,
  token_bearing: comps.length,
  token_bearing_not_shown: comps.length - live.length,
  mcap_non_positive: mcapNonPositive,
  mcap_null_token_recorded: mcapNullTokenRecorded,
  pre_token: preToken.length,
  pre_token_excluded_category: ledgerCat,
  pre_token_excluded_wrapped_name: ledgerWrapped,
  pre_token_excluded_exchange_name: ledgerExchange,
  pre_token_excluded_versioned: ledgerVersioned,
  pre_token_pool: ledgerPool,
  pre_token_not_selected: ledgerPool - rows.length,
};
const ledgerSum = ledger.ranked + ledger.token_bearing + ledger.mcap_non_positive + ledger.mcap_null_token_recorded
  + ledger.pre_token_excluded_category + ledger.pre_token_excluded_wrapped_name
  + ledger.pre_token_excluded_exchange_name + ledger.pre_token_excluded_versioned;
if (ledgerSum !== ledger.total) { process.stderr.write(`ledger does not sum: ${ledgerSum} != ${ledger.total}\n`); process.exit(1); }

// ---------------------------------------------------------------- model card (printed, and carried into data.js)

const modelCard = {
  model_version: MODEL_VERSION,
  size_curve: { a: +sizeCurve.a.toFixed(4), b: +sizeCurve.b.toFixed(4), r2: +sizeCurve.r2.toFixed(4), comps: comps.length },
  held_out: [
    { offset: 0, n: held0.n, size_curve_median_abs_error: +held0.sizeErr.toFixed(4), size_curve_log_bias: +held0.sizeBias.toFixed(2), full_model_median_abs_error: +held0.fullErr.toFixed(4), full_model_log_bias: +held0.fullBias.toFixed(2) },
    { offset: 1, n: held1.n, size_curve_median_abs_error: +held1.sizeErr.toFixed(4), size_curve_log_bias: +held1.sizeBias.toFixed(2), full_model_median_abs_error: +held1.fullErr.toFixed(4), full_model_log_bias: +held1.fullBias.toFixed(2) },
  ],
  in_sample: inSample,
  odds: {
    in_sample_auc: +oddsInSample.auc.toFixed(3), in_sample_brier: +oddsInSample.brier.toFixed(3),
    held_out_offset_0: { auc: +oddsHeld0.auc.toFixed(3), brier: +oddsHeld0.brier.toFixed(3), mean_predicted: +oddsHeld0.meanPred.toFixed(3), actual_rate: +oddsHeld0.actualRate.toFixed(3), n: oddsHeld0.n },
    held_out_offset_1: { auc: +oddsHeld1.auc.toFixed(3), brier: +oddsHeld1.brier.toFixed(3), mean_predicted: +oddsHeld1.meanPred.toFixed(3), actual_rate: +oddsHeld1.actualRate.toFixed(3), n: oddsHeld1.n },
    records: oddsRecs.length, launched: comps.length, not_launched: pool.length,
  },
  ledger,
};

// ---------------------------------------------------------------- output

const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), JSON.stringify({ rows }, null, 2) + '\n');
writeFileSync(join(out, 'data.js'), 'window.RADAR = ' + JSON.stringify({
  as_of: snap.as_of, floor_usd: snap.floor_usd, model_version: MODEL_VERSION,
  model: modelCard, ledger, live,
  categories: [...new Set(rows.map((r) => r.category ?? ''))].sort(),
  rows: rows.map((r) => ({
    rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
    tvl_usd: r.tvl_usd, change_7d: r.change_7d, implied_value_usd: r.implied_value_usd,
    age_days: r.age_days, odds: r.odds, watchlist: r.watchlist, model: r.model,
    ev_usd: r.ev_usd, total_cost_usd: r.total_cost_usd, total_time_hours: r.total_time_hours,
    net_per_hour_usd: r.net_per_hour_usd, farm_steps: r.farm_steps,
  })),
}) + ';\n');

function copyFiles(from: string, to: string): number {
  if (!existsSync(from)) return 0;
  mkdirSync(to, { recursive: true });
  let n = 0;
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const p = join(from, name);
    if (!statSync(p).isFile()) continue;
    copyFileSync(p, join(to, name));
    n++;
  }
  return n;
}
const dN = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const sN = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (sN < 3) { process.stderr.write(`token radar: screenshots/ holds ${sN} images: hand in 3\n`); process.exit(1); }
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } }));

process.stdout.write(`token radar ${MODEL_VERSION}: ${protocols.length} protocols, ${watch.size} watchlist, ${rows.length} rows, ${live.length} live tokens, dashboard ${dN} files, screenshots ${sN}\n`);
process.stdout.write(`size curve (log mcap = a + b log tvl, ${comps.length} comps): a=${sizeCurve.a.toFixed(4)} b=${sizeCurve.b.toFixed(4)} R2=${sizeCurve.r2.toFixed(4)}\n`);
process.stdout.write(`held-out offset 0 (n=${held0.n}): size-curve median abs error ${(held0.sizeErr * 100).toFixed(1)}% log-bias ${held0.sizeBias.toFixed(2)}; full model median abs error ${(held0.fullErr * 100).toFixed(1)}% log-bias ${held0.fullBias.toFixed(2)}\n`);
process.stdout.write(`held-out offset 1 (n=${held1.n}): size-curve median abs error ${(held1.sizeErr * 100).toFixed(1)}% log-bias ${held1.sizeBias.toFixed(2)}; full model median abs error ${(held1.fullErr * 100).toFixed(1)}% log-bias ${held1.fullBias.toFixed(2)}\n`);
process.stdout.write(`odds in-sample: AUC ${oddsInSample.auc.toFixed(3)} Brier ${oddsInSample.brier.toFixed(3)}; held-out offset 0: AUC ${oddsHeld0.auc.toFixed(3)} Brier ${oddsHeld0.brier.toFixed(3)} mean-pred ${oddsHeld0.meanPred.toFixed(3)} actual ${oddsHeld0.actualRate.toFixed(3)}; offset 1: AUC ${oddsHeld1.auc.toFixed(3)} Brier ${oddsHeld1.brier.toFixed(3)} mean-pred ${oddsHeld1.meanPred.toFixed(3)} actual ${oddsHeld1.actualRate.toFixed(3)}\n`);
process.stdout.write(`in-sample (${comps.length} comps): size-curve median abs error ${(inSample.size_curve_median_abs_error * 100).toFixed(1)}% log-bias ${inSample.size_curve_log_bias.toFixed(2)}; full model median abs error ${(inSample.full_model_median_abs_error * 100).toFixed(1)}% log-bias ${inSample.full_model_log_bias.toFixed(2)}; odds mean-pred ${inSample.odds_mean_predicted.toFixed(3)} actual ${inSample.odds_actual_rate.toFixed(3)}\n`);
process.stdout.write(`worth farming (net $/hour > 0): ${rows.filter((r) => r.net_per_hour_usd > 0).length} of ${rows.length} rows\n`);
process.stdout.write(`ledger: ranked ${ledger.ranked} (watchlist ${ledger.watchlist_covered}/${ledger.watchlist} + below-floor ${ledger.below_floor}), token-bearing ${ledger.token_bearing} (live shown ${ledger.live_shown}), mcap<=0 ${ledger.mcap_non_positive}, mcap-null-token-recorded ${ledger.mcap_null_token_recorded}, pre-token excluded cat ${ledger.pre_token_excluded_category} / wrapped-name ${ledger.pre_token_excluded_wrapped_name} / exchange-name ${ledger.pre_token_excluded_exchange_name} / versioned ${ledger.pre_token_excluded_versioned}, pool ${ledger.pre_token_pool}, not selected ${ledger.pre_token_not_selected}; sum ${ledgerSum}\n`);
process.stdout.write(`top 3: ${rows.slice(0, 3).map((r) => `#${r.rank} ${r.name} ${money(r.implied_value_usd)} odds ${r.odds.toFixed(3)}`).join('; ')}\n`);
process.stdout.write(`rank 2: ${rows[1]!.name} ${money(rows[1]!.implied_value_usd)}; RWA rows: ${rows.filter((r) => r.category === 'RWA').length}; USDD rank: ${rows.find((r) => r.slug === 'usdd')?.rank ?? 'absent'}\n`);
