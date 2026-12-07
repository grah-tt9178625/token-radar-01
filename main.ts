// Token Radar — model radar-4, field-manual edition.
// Node 22+, standard library only. Deterministic: same input, same bytes.
//
// What radar-4 does differently from the earlier radar-3 build:
//   * The fitting set is protocols with a strictly positive market cap and
//     positive TVL (128 of them). The 16 protocols whose recorded market cap
//     is 0 or negative are left out of the fit entirely; an earlier build let
//     a -1 market cap slip in because -1 is truthy in JavaScript.
//   * The size curve is fitted at run time (ordinary least squares on
//     log market cap against log TVL). A category with fewer than 3 comps
//     falls back to that curve instead of to a global median.
//   * Every fitted term is checked held-out twice (every 5th slug, two
//     offsets), for the size curve alone and for the full model. The
//     numbers are printed as computed, however bad they look: TVL alone is
//     a weak predictor of market cap, and the ranking is a fitted ordering,
//     not a price.
//   * Launch odds come from a logistic regression fitted at run time on
//     the peers' own record (token-bearing comps = launched, strict
//     pre-token pool = not yet launched), scored held-out with AUC and
//     Brier. Odds are a proxy — how much a protocol resembles launched
//     peers — not a forecast of any team's plans.
//   * Every farm plan ends in a verdict that leads with net dollars per
//     hour: total cost, total time, expected value (odds x implied value x
//     a 1-basis-point capture share), and net per hour. A negative verdict
//     is printed as negative.
//   * The ledger accounts for all 758 protocols in the snapshot.
//
// Gas assumptions (assumptions, not measured fees): Ethereum $8/tx,
// Arbitrum $0.50, Base $0.30, Solana $0.05, BNB Chain $0.30, other $1.00.
// Test deposits are recoverable and are NOT counted as cost; only gas and
// fees are. Every step carries its own cost and time.
//
// Run: MAKEFUN_OUTPUT_DIR=<dir> node main.ts --input <snapshot.json>
// Writes board.json, data.js, dashboard/, screenshots/ and dossier.json
// into the output directory.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

export const MODEL_VERSION = 'radar-4';

// ---- tuning constants (the model structure; the numbers are fitted) ----
const CFG = {
  growthWeight: 0.75,        // how much a hot week moves the value
  growthLo: -60, growthHi: 80, // momentum clamp, in percent
  bigTvl: 1_000_000_000, midTvl: 250_000_000, // size-bonus thresholds
  bigBonus: 1.05, midBonus: 1.02,
  baseLo: 0.05, baseHi: 0.80, // clamp on the base multiple
  minCompsPerCategory: 3,    // below this, the size curve is used
  captureShare: 0.0001,      // one farmer's share of implied value (1 bp)
  belowFloorRows: 158,       // pre-token rows under the watchlist
  liveRows: 12,              // live tokens shown apart, never ranked
  gdSteps: 2000, gdRate: 0.1, // logistic-regression gradient descent
  holdoutMod: 5,             // every 5th slug/record is held out
};

type Proto = {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
};

function flag(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1]! : fallback;
}

const inputPath = (() => {
  const a = flag('input', '/input');
  return a.endsWith('.json') ? a : join(a, 'snapshot.json');
})();
if (!existsSync(inputPath)) { process.stderr.write(`no snapshot at ${inputPath}\n`); process.exit(2); }

const snap = JSON.parse(readFileSync(inputPath, 'utf8'));
const protocols = snap.protocols as Proto[];
const asOf = new Date(snap.as_of + 'T00:00:00Z').getTime();
const watchlist = new Set<string>(snap.watchlist as string[]);

// ---- small numeric helpers ----
const clampNum = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
function medianOf(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
function daysSinceListed(p: Proto): number | null {
  if (!p.listed_at) return null;
  return Math.max(0, Math.floor((asOf - new Date(p.listed_at + 'T00:00:00Z').getTime()) / 86400000));
}
const usd = (n: number): string => '$' + Math.round(n).toLocaleString('en-US');
const two = (n: number): string => n.toFixed(2);

// ---- fitting set: token-bearing comps, slug-sorted for determinism ----
const bySlug = (a: Proto, b: Proto): number => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
const comps = protocols
  .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
  .sort(bySlug);

// ---- the size curve: OLS on log(mcap) = a + b * log(tvl) ----
function fitLine(xs: number[], ys: number[]): { a: number; b: number; r2: number } {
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
const curve = fitLine(comps.map((p) => Math.log(p.tvl_usd)), comps.map((p) => Math.log(p.mcap_usd!)));

// ---- per-category medians of mcap/TVL among the comps ----
function categoryMedians(list: Proto[]): Map<string, { med: number; n: number }> {
  const buckets = new Map<string, number[]>();
  for (const p of list) {
    const key = p.category ?? '';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(p.mcap_usd! / p.tvl_usd);
  }
  const out = new Map<string, { med: number; n: number }>();
  for (const [c, vals] of buckets) out.set(c, { med: medianOf(vals), n: vals.length });
  return out;
}
const medians = categoryMedians(comps);

// The base multiple: the category median where the category has enough
// comps, otherwise the fitted size curve's implied mcap/TVL ratio.
// Either way clamped to [0.05, 0.80].
function baseMultiple(p: Proto, med: Map<string, { med: number; n: number }>, fit: { a: number; b: number }): { value: number; source: string } {
  const entry = med.get(p.category ?? '');
  if (entry && entry.n >= CFG.minCompsPerCategory) return { value: clampNum(entry.med, CFG.baseLo, CFG.baseHi), source: 'category median' };
  const ratio = Math.exp(fit.a + fit.b * Math.log(p.tvl_usd)) / p.tvl_usd;
  return { value: clampNum(ratio, CFG.baseLo, CFG.baseHi), source: 'size curve' };
}

function weeklyGrowth(p: Proto): number {
  return clampNum(typeof p.change_7d === 'number' ? p.change_7d : 0, CFG.growthLo, CFG.growthHi);
}

// The full radar-4 value model. The fitted pieces are parameters so the
// held-out runs can pass in train-only fits.
function valueModel(p: Proto, med: Map<string, { med: number; n: number }>, fit: { a: number; b: number }): {
  implied: number; base: number; baseSource: string; growth: number; growthMult: number;
  maturityMult: number; chainMult: number; sizeBonus: number; age: number | null;
} {
  const { value: base, source } = baseMultiple(p, med, fit);
  const g = weeklyGrowth(p);
  const growthMult = 1 + (g / 100) * CFG.growthWeight;
  const age = daysSinceListed(p);
  const maturityMult = 0.6 + (Math.min(age ?? 365, 1095) / 1095) * 0.4;
  const chainMult = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 3);
  const sizeBonus = p.tvl_usd >= CFG.bigTvl ? CFG.bigBonus : p.tvl_usd >= CFG.midTvl ? CFG.midBonus : 1;
  const implied = Math.max(1, Math.round(p.tvl_usd * base * growthMult * maturityMult * chainMult * sizeBonus));
  return { implied, base, baseSource: source, growth: g, growthMult, maturityMult, chainMult, sizeBonus, age };
}

// ---- held-out validation: every 5th slug, two offsets, train-only fits ----
function heldOutValue(offset: number): { sizeErr: number; sizeBias: number; fullErr: number; fullBias: number; n: number } {
  const test = comps.filter((_, i) => i % CFG.holdoutMod === offset);
  const train = comps.filter((_, i) => i % CFG.holdoutMod !== offset);
  const trainCurve = fitLine(train.map((p) => Math.log(p.tvl_usd)), train.map((p) => Math.log(p.mcap_usd!)));
  const trainMedians = categoryMedians(train);
  const sizeErrs: number[] = []; const sizeBias: number[] = [];
  const fullErrs: number[] = []; const fullBias: number[] = [];
  for (const p of test) {
    const sizePred = Math.exp(trainCurve.a + trainCurve.b * Math.log(p.tvl_usd));
    sizeErrs.push(Math.abs(sizePred - p.mcap_usd!) / p.mcap_usd!);
    sizeBias.push(Math.log(sizePred / p.mcap_usd!));
    const fullPred = valueModel(p, trainMedians, trainCurve).implied;
    fullErrs.push(Math.abs(fullPred - p.mcap_usd!) / p.mcap_usd!);
    fullBias.push(Math.log(fullPred / p.mcap_usd!));
  }
  return { sizeErr: medianOf(sizeErrs), sizeBias: medianOf(sizeBias), fullErr: medianOf(fullErrs), fullBias: medianOf(fullBias), n: test.length };
}
const held0 = heldOutValue(0);
const held1 = heldOutValue(1);

// ---- the strict pre-token pool ----
const wrappedWord = /\b(wrapped|staked|staking)\b/i;
const exchangeNames = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const versionedName = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const excludedCategories = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const hasNoToken = (p: Proto): boolean => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
const inPool = (p: Proto): boolean =>
  hasNoToken(p) && !excludedCategories.has(p.category ?? '') && !wrappedWord.test(p.name) &&
  !exchangeNames.some((e) => p.name.startsWith(e)) && !versionedName.test(p.name);
const pool = protocols.filter(inPool);

// ---- launch odds: logistic regression on the peers' record ----
function oddsInputs(p: Proto): number[] {
  const age = daysSinceListed(p);
  return [
    Math.log10(p.tvl_usd),
    (age ?? 365) / 365.25,
    (typeof p.change_7d === 'number' ? p.change_7d : 0) / 100,
    p.chains.length,
  ];
}

type OddsRow = { slug: string; x: number[]; y: number };
const oddsRows: OddsRow[] = [
  ...comps.map((p) => ({ slug: p.slug, x: oddsInputs(p), y: 1 })),
  ...pool.map((p) => ({ slug: p.slug, x: oddsInputs(p), y: 0 })),
].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

// Gradient descent, 2000 steps at learning rate 0.1, from zero weights,
// features standardised on the training set. Fully deterministic.
function fitOdds(train: OddsRow[]): { predict: (x: number[]) => number } {
  const d = 4;
  const mu = [0, 0, 0, 0];
  for (const r of train) for (let j = 0; j < d; j++) mu[j]! += r.x[j]! / train.length;
  const sd = [0, 0, 0, 0];
  for (const r of train) for (let j = 0; j < d; j++) sd[j]! += (r.x[j]! - mu[j]!) ** 2 / train.length;
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j]!) || 1;
  const w = [0, 0, 0, 0, 0]; // bias + one weight per feature
  for (let step = 0; step < CFG.gdSteps; step++) {
    const grad = [0, 0, 0, 0, 0];
    for (const r of train) {
      const xs = [1, ...r.x.map((v, j) => (v - mu[j]!) / sd[j]!)];
      const z = w.reduce((s, wi, j) => s + wi * xs[j]!, 0);
      const pr = z > 500 ? 1 : 1 / (1 + Math.exp(-z));
      for (let j = 0; j < 5; j++) grad[j]! += (pr - r.y) * xs[j]!;
    }
    for (let j = 0; j < 5; j++) w[j]! -= CFG.gdRate * grad[j]! / train.length;
  }
  return {
    predict: (x: number[]): number => {
      const xs = [1, ...x.map((v, j) => (v - mu[j]!) / sd[j]!)];
      const z = w.reduce((s, wi, j) => s + wi * xs[j]!, 0);
      return z > 500 ? 1 : 1 / (1 + Math.exp(-z));
    },
  };
}

// AUC by the rank (Mann-Whitney) method; Brier is the mean squared error.
function aucScore(y: number[], pr: number[]): number {
  const pos = pr.filter((_, i) => y[i] === 1);
  const neg = pr.filter((_, i) => y[i] === 0);
  let concordant = 0;
  for (const a of pos) for (const b of neg) concordant += a > b ? 1 : a === b ? 0.5 : 0;
  return concordant / (pos.length * neg.length);
}
function brierScore(y: number[], pr: number[]): number {
  return y.reduce((s, yi, i) => s + (pr[i]! - yi) ** 2, 0) / y.length;
}
function oddsHeldOut(isTest: (i: number) => boolean): { auc: number; brier: number; meanPred: number; actualRate: number; n: number } {
  const train = oddsRows.filter((_, i) => !isTest(i));
  const test = oddsRows.filter((_, i) => isTest(i));
  const model = fitOdds(train);
  const pr = test.map((r) => model.predict(r.x));
  const y = test.map((r) => r.y);
  return { auc: aucScore(y, pr), brier: brierScore(y, pr), meanPred: pr.reduce((s, v) => s + v, 0) / pr.length, actualRate: y.reduce((s, v) => s + v, 0) / y.length, n: test.length };
}
const oddsH0 = oddsHeldOut((i) => i % CFG.holdoutMod === 0);
const oddsH1 = oddsHeldOut((i) => i % CFG.holdoutMod === 1);
const oddsModel = fitOdds(oddsRows);
const oddsInSample = (() => {
  const pr = oddsRows.map((r) => oddsModel.predict(r.x));
  const y = oddsRows.map((r) => r.y);
  return { auc: aucScore(y, pr), brier: brierScore(y, pr) };
})();
const oddsFor = new Map<string, number>(oddsRows.map((r) => [r.slug, oddsModel.predict(r.x)]));

// In-sample value checks, for the validation table: the same metrics as
// held-out, scored on the comps the model was fitted to. In-sample always
// flatters the model; the held-out column is the honest one.
const fitted = (() => {
  const sizeErrs: number[] = []; const sizeBias: number[] = [];
  const fullErrs: number[] = []; const fullBias: number[] = [];
  for (const p of comps) {
    const sizePred = Math.exp(curve.a + curve.b * Math.log(p.tvl_usd));
    sizeErrs.push(Math.abs(sizePred - p.mcap_usd!) / p.mcap_usd!);
    sizeBias.push(Math.log(sizePred / p.mcap_usd!));
    const fullPred = valueModel(p, medians, curve).implied;
    fullErrs.push(Math.abs(fullPred - p.mcap_usd!) / p.mcap_usd!);
    fullBias.push(Math.log(fullPred / p.mcap_usd!));
  }
  const pr = oddsRows.map((r) => oddsModel.predict(r.x));
  return {
    size_curve_median_abs_error: +medianOf(sizeErrs).toFixed(4),
    size_curve_log_bias: +medianOf(sizeBias).toFixed(2),
    full_model_median_abs_error: +medianOf(fullErrs).toFixed(4),
    full_model_log_bias: +medianOf(fullBias).toFixed(2),
    odds_mean_predicted: +(pr.reduce((s, v) => s + v, 0) / pr.length).toFixed(3),
    odds_actual_rate: +(oddsRows.reduce((s, r) => s + r.y, 0) / oddsRows.length).toFixed(3),
  };
})();

// ---- board selection: the watchlist plus the 158 highest-TVL pre-token ----
const watchRows = protocols.filter((p) => watchlist.has(p.slug));
const belowFloor = pool
  .filter((p) => !watchlist.has(p.slug))
  .sort((a, b) => b.tvl_usd - a.tvl_usd)
  .slice(0, CFG.belowFloorRows);
const selected = [...watchRows, ...belowFloor];

// ---- farm plans: costed verdicts ----
// Gas for one transaction on a chain, in whole dollars (assumption).
const GAS: Record<string, number> = { Ethereum: 8, Arbitrum: 0.5, Base: 0.3, Solana: 0.05, 'BNB Chain': 0.3 };
const gasOn = (chain: string): number => GAS[chain] ?? 1;
const hoursOf = (mins: number): string => (mins / 60).toFixed(2);

type Plan = { steps: string[]; cost: number; minutes: number };

function verdictText(odds: number, implied: number, cost: number, minutes: number): string {
  const ev = odds * implied * CFG.captureShare;
  const net = (ev - cost) / (minutes / 60);
  const call = net >= 0
    ? 'Positive on expectation: the plan pays for its gas at these odds.'
    : 'Negative on expectation: at these odds the plan does not pay for its gas — run it only if you want the position itself, not the airdrop.';
  return `VERDICT — Net $${two(net)}/hour. Total cost $${two(cost)} (gas and fees only; test deposits are recoverable and are not counted as cost). Total time ${hoursOf(minutes)} hours. Expected value $${two(ev)} = odds ${odds.toFixed(3)} x implied value ${usd(implied)} x 0.0001 capture share. ${call}`;
}

// Plan economics, by protocol kind: the gas cost and the clock time the
// plan takes. Steps 1-3 are concrete actions; step 4 is the verdict.
function farmPlan(p: Proto, odds: number, implied: number): Plan {
  const chain = p.chains[0] ?? 'Ethereum';
  const g = gasOn(chain);
  const gTxt = `$${two(g)}`;
  if (p.slug === 'usdd') {
    // USDD is a stablecoin: a launch here would be a governance token,
    // not a new stablecoin. The plan says so up front.
    const cost = 2 * g + 0.5; const minutes = 70;
    return {
      cost, minutes,
      steps: [
        `USDD is a stablecoin, not a plain DeFi protocol: a launch here would be a governance token, not a new stablecoin. Read the USDD docs and confirm the mint and redeem path on ${chain} before touching it. Cost: $0. Time: 20 minutes.`,
        `Mint or swap a $20-50 test amount of USDD on ${chain}, then redeem it to prove the peg path works both ways. Cost: ${gTxt} gas. Time: 20 minutes.`,
        `Use USDD once in its core CDP function with a small position; record the fee and the time the round trip takes. Cost: ${gTxt} gas + about $0.50 in fees. Time: 30 minutes.`,
        verdictText(odds, implied, cost, minutes),
      ],
    };
  }
  if (p.category === 'Dexs') {
    const cost = 2 * g + 0.25; const minutes = 55;
    return {
      cost, minutes,
      steps: [
        `Swap $10-25 on ${p.name} (${chain}) to check routing, slippage and the exit path before committing more. Cost: ${gTxt} gas + about $0.25 in fees. Time: 10 minutes.`,
        `Add $50-200 of liquidity to the main ${p.name} pool on ${chain}; check the pool's fee tier and impermanent-loss exposure first. Cost: ${gTxt} gas. Time: 30 minutes.`,
        `Log your volume and pool share weekly in a sheet, and check whether ${p.name} runs a points or rewards program. Cost: $0. Time: 15 minutes.`,
        verdictText(odds, implied, cost, minutes),
      ],
    };
  }
  if (p.category === 'Lending') {
    const cost = 2 * g + 1; const minutes = 60;
    return {
      cost, minutes,
      steps: [
        `Deposit $50-100 of collateral on ${p.name} (${chain}); confirm the borrow rate and the liquidation threshold before borrowing anything. Cost: ${gTxt} gas. Time: 20 minutes.`,
        `Borrow a small amount against the collateral and repay it the same day to prove the full loop works. Cost: ${gTxt} gas + about $1.00 in interest. Time: 30 minutes.`,
        `Check the health factor and the 7-day TVL trend weekly; set an alert below a health factor of 1.5. Cost: $0. Time: 10 minutes.`,
        verdictText(odds, implied, cost, minutes),
      ],
    };
  }
  const cost = 2 * g + 0.5; const minutes = 70;
  return {
    cost, minutes,
    steps: [
      `Read ${p.name}'s docs and confirm the official contract and chain (${chain}) before depositing anything. Cost: $0. Time: 20 minutes.`,
      `Make a $20-50 test deposit on ${p.name} (${chain}) and withdraw it to prove the exit path works. Cost: ${gTxt} gas. Time: 20 minutes.`,
      `Use the protocol's core function once with a small position; record the fee, slippage and time taken. Cost: ${gTxt} gas + about $0.50 in fees. Time: 30 minutes.`,
      verdictText(odds, implied, cost, minutes),
    ],
  };
}

// ---- rows ----
const rows = selected.map((p) => {
  const scored = valueModel(p, medians, curve);
  const odds = +(oddsFor.get(p.slug) ?? 0).toFixed(3);
  const plan = farmPlan(p, odds, scored.implied);
  const ev = odds * scored.implied * CFG.captureShare;
  const netPerHour = (ev - plan.cost) / (plan.minutes / 60);
  return {
    slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, mcap_usd: p.mcap_usd,
    listed_at: p.listed_at, gecko_id: p.gecko_id, symbol: p.symbol,
    token_status: 'pre-token', launch_eligible: true, watchlist: watchlist.has(p.slug),
    age_days: scored.age, implied_value_usd: scored.implied, odds,
    model: {
      base_multiple: +scored.base.toFixed(4), base_source: scored.baseSource,
      growth_pct: scored.growth, growth_multiplier: +scored.growthMult.toFixed(4),
      maturity_multiplier: +scored.maturityMult.toFixed(4), chain_multiplier: +scored.chainMult.toFixed(4),
      size_bonus: scored.sizeBonus, age_days: scored.age,
    },
    ev_usd: +ev.toFixed(2), total_cost_usd: +plan.cost.toFixed(2),
    total_time_hours: plan.minutes / 60, net_per_hour_usd: +netPerHour.toFixed(2),
    farm_steps: plan.steps,
  };
}).sort((a, b) => b.implied_value_usd - a.implied_value_usd).map((r, i) => ({ rank: i + 1, ...r }));

// Live tokens: the market's own values, kept apart from the launch board.
const live = protocols
  .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
  .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
  .slice(0, CFG.liveRows)
  .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));

// ---- ledger: every one of the 758 protocols lands exactly once ----
// The pre-token set is partitioned in order, so each protocol is counted
// once: category-excluded, wrapped-word name, exchange name, versioned
// name, then the pool itself.
const preToken = protocols.filter(hasNoToken);
let rest = [...preToken];
const takeOut = (fn: (p: Proto) => boolean): number => { const n = rest.filter(fn).length; rest = rest.filter((p) => !fn(p)); return n; };
const ledgerCat = takeOut((p) => excludedCategories.has(p.category ?? ''));
const ledgerWrapped = takeOut((p) => wrappedWord.test(p.name));
const ledgerExchange = takeOut((p) => exchangeNames.some((e) => p.name.startsWith(e)));
const ledgerVersioned = takeOut((p) => versionedName.test(p.name));
const ledgerPool = rest.length; // == pool.length
const mcapNonPositive = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd <= 0).length;
const mcapNullTokenRecorded = protocols.filter((p) => p.mcap_usd === null && !hasNoToken(p)).length;
const ledger = {
  total: protocols.length,
  ranked: rows.length,
  watchlist: watchlist.size,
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

// ---- model card: every fitted number, as computed this run ----
const modelCard = {
  model_version: MODEL_VERSION,
  size_curve: { a: +curve.a.toFixed(4), b: +curve.b.toFixed(4), r2: +curve.r2.toFixed(4), comps: comps.length },
  held_out: [
    { offset: 0, n: held0.n, size_curve_median_abs_error: +held0.sizeErr.toFixed(4), size_curve_log_bias: +held0.sizeBias.toFixed(2), full_model_median_abs_error: +held0.fullErr.toFixed(4), full_model_log_bias: +held0.fullBias.toFixed(2) },
    { offset: 1, n: held1.n, size_curve_median_abs_error: +held1.sizeErr.toFixed(4), size_curve_log_bias: +held1.sizeBias.toFixed(2), full_model_median_abs_error: +held1.fullErr.toFixed(4), full_model_log_bias: +held1.fullBias.toFixed(2) },
  ],
  in_sample: fitted,
  odds: {
    in_sample_auc: +oddsInSample.auc.toFixed(3), in_sample_brier: +oddsInSample.brier.toFixed(3),
    held_out_offset_0: { auc: +oddsH0.auc.toFixed(3), brier: +oddsH0.brier.toFixed(3), mean_predicted: +oddsH0.meanPred.toFixed(3), actual_rate: +oddsH0.actualRate.toFixed(3), n: oddsH0.n },
    held_out_offset_1: { auc: +oddsH1.auc.toFixed(3), brier: +oddsH1.brier.toFixed(3), mean_predicted: +oddsH1.meanPred.toFixed(3), actual_rate: +oddsH1.actualRate.toFixed(3), n: oddsH1.n },
    records: oddsRows.length, launched: comps.length, not_launched: pool.length,
  },
  ledger,
};

// ---- output ----
const out = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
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

function copyDir(from: string, to: string): number {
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
const dashCount = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
const shotCount = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (shotCount < 3) { process.stderr.write(`token radar: screenshots/ holds ${shotCount} images: hand in 3\n`); process.exit(1); }
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } }));

process.stdout.write(`token radar ${MODEL_VERSION}: ${protocols.length} protocols, ${watchlist.size} watchlist, ${rows.length} rows, ${live.length} live tokens, dashboard ${dashCount} files, screenshots ${shotCount}\n`);
process.stdout.write(`size curve (log mcap = a + b log tvl, ${comps.length} comps): a=${curve.a.toFixed(4)} b=${curve.b.toFixed(4)} R2=${curve.r2.toFixed(4)}\n`);
process.stdout.write(`held-out offset 0 (n=${held0.n}): size-curve median abs error ${(held0.sizeErr * 100).toFixed(1)}% log-bias ${held0.sizeBias.toFixed(2)}; full model median abs error ${(held0.fullErr * 100).toFixed(1)}% log-bias ${held0.fullBias.toFixed(2)}\n`);
process.stdout.write(`held-out offset 1 (n=${held1.n}): size-curve median abs error ${(held1.sizeErr * 100).toFixed(1)}% log-bias ${held1.sizeBias.toFixed(2)}; full model median abs error ${(held1.fullErr * 100).toFixed(1)}% log-bias ${held1.fullBias.toFixed(2)}\n`);
process.stdout.write(`odds in-sample: AUC ${oddsInSample.auc.toFixed(3)} Brier ${oddsInSample.brier.toFixed(3)}; held-out offset 0: AUC ${oddsH0.auc.toFixed(3)} Brier ${oddsH0.brier.toFixed(3)} mean-pred ${oddsH0.meanPred.toFixed(3)} actual ${oddsH0.actualRate.toFixed(3)}; offset 1: AUC ${oddsH1.auc.toFixed(3)} Brier ${oddsH1.brier.toFixed(3)} mean-pred ${oddsH1.meanPred.toFixed(3)} actual ${oddsH1.actualRate.toFixed(3)}\n`);
process.stdout.write(`in-sample (${comps.length} comps): size-curve median abs error ${(fitted.size_curve_median_abs_error * 100).toFixed(1)}% log-bias ${fitted.size_curve_log_bias.toFixed(2)}; full model median abs error ${(fitted.full_model_median_abs_error * 100).toFixed(1)}% log-bias ${fitted.full_model_log_bias.toFixed(2)}; odds mean-pred ${fitted.odds_mean_predicted.toFixed(3)} actual ${fitted.odds_actual_rate.toFixed(3)}\n`);
process.stdout.write(`worth farming (net $/hour > 0): ${rows.filter((r) => r.net_per_hour_usd > 0).length} of ${rows.length} rows\n`);
process.stdout.write(`ledger: ranked ${ledger.ranked} (watchlist ${ledger.watchlist_covered}/${ledger.watchlist} + below-floor ${ledger.below_floor}), token-bearing ${ledger.token_bearing} (live shown ${ledger.live_shown}), mcap<=0 ${ledger.mcap_non_positive}, mcap-null-token-recorded ${ledger.mcap_null_token_recorded}, pre-token excluded cat ${ledger.pre_token_excluded_category} / wrapped-name ${ledger.pre_token_excluded_wrapped_name} / exchange-name ${ledger.pre_token_excluded_exchange_name} / versioned ${ledger.pre_token_excluded_versioned}, pool ${ledger.pre_token_pool}, not selected ${ledger.pre_token_not_selected}; sum ${ledgerSum}\n`);
process.stdout.write(`top 3: ${rows.slice(0, 3).map((r) => `#${r.rank} ${r.name} ${usd(r.implied_value_usd)} odds ${r.odds.toFixed(3)}`).join('; ')}\n`);
process.stdout.write(`rank 2: ${rows[1]!.name} ${usd(rows[1]!.implied_value_usd)}; RWA rows: ${rows.filter((r) => r.category === 'RWA').length}; USDD rank: ${rows.find((r) => r.slug === 'usdd')?.rank ?? 'absent'}\n`);
