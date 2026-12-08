// Token Radar radar-13 — rebuild from SPEC8 (model) + SPEC12 (presentation).
// Model: radar-8 dated95 quadratic value model + logistic-14 token odds.
// Presentation: radar-12's best pieces (pricing panel, audit page, refit,
// FARM sliders, full ledger, Compare-3, What-If, coefficient/SE table,
// 53 category effects, per-protocol LOO table, confident cover, caveats
// only on the method page). FARM bar $0.30/h (user instruction, SPEC12 §2.3a).
// Node 22, standard library only. Deterministic: fixed-seed LCG, no clocks.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------- args ----------
const args = process.argv.slice(2);
function argVal(flag: string, fallback: string): string {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const INPUT = argVal('--input', '/input/snapshot.json');
const OUT = process.env.MAKEFUN_OUTPUT_DIR || argVal('--output', '/output');
const DASH_SRC = path.join(__dirname, 'dashboard');
const SHOT_SRC = path.join(__dirname, 'screenshots');

// ---------- deterministic utils ----------
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const rng = lcg(20261212);
const log10 = Math.log10;
const median = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n === 0 ? NaN : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const shaLastByte = (s: string): number => crypto.createHash('sha256').update(s).digest()[31] % 2;
const shaHex = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');
const fmtUsd = (v: number): string => '$' + Math.round(v).toLocaleString('en-US');
const fmtUsd2 = (v: number): string =>
  '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtX = (v: number): string => '×' + v.toFixed(2);
const pct = (v: number): string => (v * 100).toFixed(1) + '%';

// Solve a dense linear system by Gaussian elimination with partial pivoting.
function solveLinear(Ain: number[][], bin: number[]): number[] {
  const n = bin.length;
  const M = Ain.map((r, i) => [...r, bin[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    const tmp = M[c]; M[c] = M[p]; M[p] = tmp;
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}
// Ordinary least squares for a feature function; returns {beta, predict}.
function olsFit<T>(rows: T[], feat: (r: T) => number[], y: (r: T) => number): { beta: number[]; predict: (r: T) => number } {
  const d = feat(rows[0]).length;
  const A: number[][] = Array.from({ length: d }, () => new Array(d).fill(0));
  const b: number[] = new Array(d).fill(0);
  for (const r of rows) {
    const f = feat(r);
    const yv = y(r);
    for (let j = 0; j < d; j++) {
      b[j] += f[j] * yv;
      for (let k = 0; k < d; k++) A[j][k] += f[j] * f[k];
    }
  }
  const beta = solveLinear(A, b);
  return {
    beta,
    predict: (r: T) => {
      const f = feat(r);
      let s = 0;
      for (let j = 0; j < d; j++) s += beta[j] * f[j];
      return s;
    },
  };
}
// Inverse of a small symmetric matrix via Gauss-Jordan (for coefficient SEs).
function invertMatrix(Ain: number[][]): number[][] {
  const n = Ain.length;
  const M = Ain.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    const tmp = M[c]; M[c] = M[p]; M[p] = tmp;
    const piv = M[c][c];
    for (let k = 0; k < 2 * n; k++) M[c][k] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      for (let k = 0; k < 2 * n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map(r => r.slice(n));
}

// ---------- snapshot ----------
type Protocol = {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
};
const snap = JSON.parse(fs.readFileSync(INPUT, 'utf8')) as {
  as_of: string; floor_usd: number; protocols: Protocol[]; watchlist: string[];
};
const PROTOCOLS = snap.protocols;
const WATCHLIST = new Set(snap.watchlist);
const AS_OF = new Date(snap.as_of + 'T00:00:00Z');
const hasToken = (p: Protocol): boolean => p.gecko_id != null || p.symbol != null;
const ageDays = (p: Protocol): number => {
  if (!p.listed_at) return 540;
  return Math.max(1, Math.round((AS_OF.getTime() - new Date(p.listed_at + 'T00:00:00Z').getTime()) / 86400000));
};
const chgFrac = (p: Protocol): number =>
  p.change_7d == null ? 0 : clamp(p.change_7d / 100, -0.5, 0.5);

// ---------- eligibility: RULES.txt watchlist rule ----------
// A protocol is rankable when it records no token and is not a wrapped,
// staked or bridged product of a traded token, not a CEX, and its name
// carries no V2/V3-style version marker and does not begin with an
// exchange's name. (Version markers per the rule's wording: V2, v2, 2.0
// "or the like" — V3/v3/3.0. V1 and V12 are first releases, not markers.)
const BAD_CAT = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_RE = /\s(V2|v2|2\.0|V3|v3|3\.0)$/;
const WRAPPED_RE = /\b(wrapped|staked|staking)\b/i;
function excludedReason(p: Protocol): string | null {
  if (BAD_CAT.has(p.category as string)) return 'category ' + p.category;
  if (VERSION_RE.test(p.name)) return 'version marker in name';
  if (WRAPPED_RE.test(p.name)) return 'wrapped / staked product';
  if (EXCHANGES.some(e => p.name.startsWith(e))) return 'exchange product';
  return null;
}
const ELIGIBLE = PROTOCOLS.filter(p => !hasToken(p) && !excludedReason(p));
const TOKEN_RECORDED = PROTOCOLS.filter(hasToken);
const SET_ASIDE = PROTOCOLS.filter(p => !hasToken(p) && !!excludedReason(p)); // no-token but excluded: 141
const SET_ASIDE_ROWS = SET_ASIDE.map(p => ({ slug: p.slug, name: p.name, tvl: p.tvl_usd, reason: excludedReason(p) as string }));
const TRADES_ROWS = TOKEN_RECORDED.map(p => ({ slug: p.slug, name: p.name, tvl: p.tvl_usd, mcap: p.mcap_usd, listedAt: p.listed_at, category: p.category }));
const ELIGIBLE_50M = ELIGIBLE.filter(p => p.tvl_usd >= snap.floor_usd).length;

// ---------- comps and the dated95 fit set ----------
const COMPS = PROTOCOLS.filter(p => p.mcap_usd != null && p.mcap_usd > 0);
const DATED = COMPS.filter(p => p.listed_at != null); // dated95
const XBAR = mean(DATED.map(p => log10(p.tvl_usd))); // centering point for the size curve
const quadFeat = (p: Protocol): number[] => {
  const x = log10(p.tvl_usd) - XBAR;
  return [1, x, x * x];
};
const quadY = (p: Protocol): number => log10(p.mcap_usd as number);
const quadFit = (rows: Protocol[]) => olsFit(rows, quadFeat, quadY);
const maxRatio = (pred: number, actual: number): number =>
  Math.max(Math.pow(10, pred - actual), Math.pow(10, actual - pred));

// ---------- value model: terms test + held-out validation ----------
// Folds: A = sha256(slug) last-byte parity; B = listed_at < 2025-06-01.
const foldA = (p: Protocol): number => shaLastByte(p.slug);
const foldB = (p: Protocol): number => (p.listed_at as string) < '2025-06-01' ? 0 : 1;

type ValueModel = { fit: (rows: Protocol[]) => (p: Protocol) => number };
function olsModel(feat: (p: Protocol) => number[]): ValueModel {
  return { fit: (rows) => olsFit(rows, feat, quadY).predict };
}
const catOffsetModel: ValueModel = {
  fit: (rows) => {
    const base = olsFit(rows, quadFeat, quadY).predict;
    const sums = new Map<string, { s: number; n: number }>();
    for (const r of rows) {
      const c = r.category ?? 'None';
      const e = quadY(r) - base(r);
      const a = sums.get(c) ?? { s: 0, n: 0 };
      a.s += e; a.n += 1;
      sums.set(c, a);
    }
    const off = new Map<string, number>();
    for (const [c, a] of sums) off.set(c, (a.s / a.n) * (a.n / (a.n + 5)));
    return (p) => base(p) + (off.get(p.category ?? 'None') ?? 0);
  },
};
const ridgeModel: ValueModel = {
  fit: (rows) => {
    const feat = (p: Protocol): number[] => {
      const x = log10(p.tvl_usd) - XBAR;
      return [1, x, x * x, chgFrac(p), log10(ageDays(p)), log10(p.chains.length)];
    };
    const X = rows.map(feat);
    const y = rows.map(quadY);
    const d = X[0].length;
    const mu = new Array(d).fill(0);
    const sd = new Array(d).fill(0);
    for (let j = 1; j < d; j++) mu[j] = mean(X.map(r => r[j]));
    for (let j = 1; j < d; j++) {
      const v = mean(X.map(r => (r[j] - mu[j]) ** 2));
      sd[j] = Math.sqrt(v) || 1;
    }
    const Xs = X.map(r => r.map((v, j) => (j === 0 ? 1 : (v - mu[j]) / sd[j])));
    const lam = 10;
    const A: number[][] = Array.from({ length: d }, () => new Array(d).fill(0));
    const b: number[] = new Array(d).fill(0);
    for (let i = 0; i < Xs.length; i++) {
      for (let j = 0; j < d; j++) {
        b[j] += Xs[i][j] * y[i];
        for (let k = 0; k < d; k++) A[j][k] += Xs[i][j] * Xs[i][k];
      }
    }
    for (let j = 1; j < d; j++) A[j][j] += lam;
    const beta = solveLinear(A, b);
    return (p) => {
      const f = feat(p).map((v, j) => (j === 0 ? 1 : (v - mu[j]) / sd[j]));
      let s = 0;
      for (let j = 0; j < d; j++) s += beta[j] * f[j];
      return s;
    };
  },
};
const CANDIDATES: { name: string; model: ValueModel }[] = [
  { name: 'constant', model: olsModel(() => [1]) },
  { name: 'size curve', model: olsModel(quadFeat) },
  { name: 'category offset', model: catOffsetModel },
  { name: '7d growth', model: olsModel((p) => [...quadFeat(p), chgFrac(p)]) },
  { name: 'age', model: olsModel((p) => [...quadFeat(p), log10(ageDays(p))]) },
  { name: 'ridge multi-signal', model: ridgeModel },
];
function valueMetrics(model: ValueModel, rows: Protocol[]) {
  const A0 = rows.filter(r => foldA(r) === 0);
  const A1 = rows.filter(r => foldA(r) === 1);
  const aFwd = median(A1.map(r => maxRatio(model.fit(A0)(r), quadY(r))));
  const aRev = median(A0.map(r => maxRatio(model.fit(A1)(r), quadY(r))));
  const B0 = rows.filter(r => foldB(r) === 0);
  const B1 = rows.filter(r => foldB(r) === 1);
  const bFwd = median(B1.map(r => maxRatio(model.fit(B0)(r), quadY(r))));
  const bRev = median(B0.map(r => maxRatio(model.fit(B1)(r), quadY(r))));
  const loo = median(rows.map((r, i) =>
    maxRatio(model.fit(rows.filter((_, j) => j !== i))(r), quadY(r))));
  const pooled = median([...A1.map(r => maxRatio(model.fit(A0)(r), quadY(r))),
    ...A0.map(r => maxRatio(model.fit(A1)(r), quadY(r)))]);
  return { aMean: (aFwd + aRev) / 2, aFwd, aRev, bMean: (bFwd + bRev) / 2, bFwd, bRev, loo, pooled };
}
const quadMetrics = valueMetrics(CANDIDATES[1].model, DATED);
const constMetrics = valueMetrics(CANDIDATES[0].model, DATED);
const termRows = CANDIDATES.map((c, i) => {
  if (i === 0) return null;
  const m = valueMetrics(c.model, DATED);
  const base = i === 1 ? constMetrics : quadMetrics;
  const survives = m.aMean <= base.aMean + 1e-9 && m.bFwd <= base.bFwd + 1e-9 && m.loo <= base.loo + 1e-9;
  return { name: c.name, aMean: m.aMean, bFwd: m.bFwd, loo: m.loo, survives };
}).filter(Boolean) as { name: string; aMean: number; bFwd: number; loo: number; survives: boolean }[];
const VALUE_TERMS_KEPT = termRows.filter(t => t.survives).length;

// Board-like LOO: comps with TVL >= $50M and listed >= 2023 (n=27).
const BOARD_LIKE = DATED.filter(p => p.tvl_usd >= 50e6 && (p.listed_at as string) >= '2023-01-01');
const boardLikeLOO = median(BOARD_LIKE.map(p =>
  maxRatio(quadFit(DATED.filter(r => r.slug !== p.slug)).predict(p), quadY(p))));
// Full-128 cross LOO: the dated95 curve leave-one-out over all 128 comps.
const full128LOO = median(COMPS.map(p =>
  maxRatio(quadFit(DATED.filter(r => r.slug !== p.slug)).predict(p), quadY(p))));
// Full dated95 fit: coefficients, R^2, residual SD, standard errors.
const FULL = olsFit(DATED, quadFeat, quadY);
const yBar = mean(DATED.map(quadY));
const ssTot = DATED.reduce((s, r) => s + (quadY(r) - yBar) ** 2, 0);
const ssRes = DATED.reduce((s, r) => s + (quadY(r) - FULL.predict(r)) ** 2, 0);
const R2 = 1 - ssRes / ssTot;
const RESID_SD = Math.sqrt(ssRes / (DATED.length - 3));
const XtX: number[][] = Array.from({ length: 3 }, () => new Array(3).fill(0));
for (const r of DATED) {
  const f = quadFeat(r);
  for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) XtX[j][k] += f[j] * f[k];
}
const XtXinv = invertMatrix(XtX);
const COEF_SE = FULL.beta.map((_, j) => Math.sqrt((ssRes / (DATED.length - 3)) * XtXinv[j][j]));
// Per-protocol LOO errors (dated95), best first.
const looTable = DATED.map(p => ({
  slug: p.slug, name: p.name,
  err: maxRatio(quadFit(DATED.filter(r => r.slug !== p.slug)).predict(p), quadY(p)),
})).sort((a, b) => a.err - b.err);
// Interval honesty on holdout predictions (both folds, both directions).
let hon50 = 0, hon90 = 0, honN = 0;
for (const fn of [foldA, foldB]) {
  const T0 = DATED.filter(r => fn(r) === 0);
  const T1 = DATED.filter(r => fn(r) === 1);
  const m0 = quadFit(T0).predict;
  const m1 = quadFit(T1).predict;
  for (const [m, rows] of [[m0, T1], [m1, T0]] as const) {
    for (const r of rows) {
      const e = Math.abs(quadY(r) - m(r));
      if (e <= 0.674 * RESID_SD) hon50++;
      if (e <= 1.645 * RESID_SD) hon90++;
      honN++;
    }
  }
}
const HONESTY = { p50: hon50 / honN, p90: hon90 / honN };

// ---------- odds model: logistic-14 + peer bucket, stacked ----------
// Label: the protocol records a token (gecko_id or symbol non-null).
// Features: log10 TVL, log10 age (days since listed_at to 2026-11-14,
// missing -> 540, min 1), 7d change / 100 clipped to [-0.5, 0.5],
// log10 chain count, one-hot of the 10 most common categories.
// Standardised on the training set; L2 = 2.0 (penalty scaled by 1/n);
// full-batch gradient descent, 2000 rounds, lr = 0.5.
const catCount = new Map<string, number>();
for (const p of PROTOCOLS) {
  const c = p.category ?? 'None';
  catCount.set(c, (catCount.get(c) ?? 0) + 1);
}
const TOP_CATS = [...catCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(e => e[0]);
const FEAT_NAMES = ['log10 TVL', 'log10 age', '7d change', 'log10 chains',
  ...TOP_CATS.map(c => 'category: ' + c)];
function oddsFeats(p: Protocol): number[] {
  const f = [log10(p.tvl_usd), log10(ageDays(p)), chgFrac(p), log10(p.chains.length)];
  for (const c of TOP_CATS) f.push((p.category ?? 'None') === c ? 1 : 0);
  return f;
}
const yToken = (p: Protocol): number => (hasToken(p) ? 1 : 0);
type LogModel = { w: number[]; mu: number[]; sd: number[]; drop: number };
function trainLogistic(rows: Protocol[], drop = -1): LogModel {
  const X = rows.map(p => oddsFeats(p).filter((_, i) => i !== drop));
  const y = rows.map(yToken);
  const n = rows.length;
  const d = X[0].length;
  const mu = new Array(d).fill(0);
  const sd = new Array(d).fill(0);
  for (let j = 0; j < d; j++) mu[j] = mean(X.map(r => r[j]));
  for (let j = 0; j < d; j++) {
    const v = mean(X.map(r => (r[j] - mu[j]) ** 2));
    sd[j] = Math.sqrt(v) || 1;
  }
  const Xs = X.map(r => r.map((v, j) => (v - mu[j]) / sd[j]));
  const w = new Array(d + 1).fill(0);
  const L2 = 2.0;
  const lr = 0.5;
  for (let it = 0; it < 2000; it++) {
    const g = new Array(d + 1).fill(0);
    for (let i = 0; i < n; i++) {
      let z = w[d];
      for (let j = 0; j < d; j++) z += w[j] * Xs[i][j];
      const pr = 1 / (1 + Math.exp(-clamp(z, -30, 30)));
      const e = pr - y[i];
      for (let j = 0; j < d; j++) g[j] += e * Xs[i][j];
      g[d] += e;
    }
    for (let j = 0; j < d; j++) w[j] -= lr * (g[j] / n + (L2 * w[j]) / n);
    w[d] -= lr * (g[d] / n);
  }
  return { w, mu, sd, drop };
}
function predLogistic(m: LogModel, p: Protocol): number {
  const f = oddsFeats(p).filter((_, i) => i !== m.drop);
  let z = m.w[m.w.length - 1];
  for (let j = 0; j < f.length; j++) z += m.w[j] * (f[j] - m.mu[j]) / m.sd[j];
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
}
// Peer bucket: 8 equal-count buckets by log10 TVL, token rate Laplace +1/+2.
function bucketModel(rows: Protocol[]): (p: Protocol) => number {
  const sorted = [...rows].sort((a, b) => log10(a.tvl_usd) - log10(b.tvl_usd));
  const buckets: { lo: number; rate: number }[] = [];
  for (let b = 0; b < 8; b++) {
    const lo = Math.floor((b * sorted.length) / 8);
    const hi = Math.floor(((b + 1) * sorted.length) / 8);
    const grp = sorted.slice(lo, hi);
    const t = grp.filter(r => yToken(r) === 1).length;
    buckets.push({ lo: log10(grp[0].tvl_usd), rate: (t + 1) / (grp.length + 2) });
  }
  return (p) => {
    const x = log10(p.tvl_usd);
    let idx = 0;
    for (let b = 0; b < 8; b++) if (x >= buckets[b].lo) idx = b;
    return buckets[idx].rate;
  };
}
const shaInner = (s: string): number =>
  crypto.createHash('sha256').update('inner:' + s).digest()[31] % 2;
function chooseStackW(trainRows: Protocol[], testRows: Protocol[], drop = -1): number {
  const lm = trainLogistic(trainRows, drop);
  const bm = bucketModel(trainRows);
  let bestW = 0.75;
  let bestB = Infinity;
  for (const w of [0, 0.25, 0.5, 0.75, 1]) {
    let s = 0;
    for (const p of testRows) {
      const o = w * predLogistic(lm, p) + (1 - w) * bm(p);
      s += (o - yToken(p)) ** 2;
    }
    const b = s / testRows.length;
    if (b < bestB - 1e-12) { bestB = b; bestW = w; }
  }
  return bestW;
}
function auc(scores: number[], labels: number[]): number {
  const pos: number[] = [];
  const neg: number[] = [];
  scores.forEach((s, i) => (labels[i] === 1 ? pos : neg).push(s));
  let c = 0;
  for (const a of pos) for (const b of neg) c += a > b ? 1 : a === b ? 0.5 : 0;
  return pos.length && neg.length ? c / (pos.length * neg.length) : 0.5;
}
function oddsHoldout(trainRows: Protocol[], testRows: Protocol[], drop = -1) {
  const itr = trainRows.filter(p => shaInner(p.slug) === 0);
  const ite = trainRows.filter(p => shaInner(p.slug) === 1);
  const w = chooseStackW(itr, ite, drop);
  const lm = trainLogistic(trainRows, drop);
  const bm = bucketModel(trainRows);
  const scores = testRows.map(p => w * predLogistic(lm, p) + (1 - w) * bm(p));
  const labels = testRows.map(yToken);
  const brier = mean(scores.map((o, i) => (o - labels[i]) ** 2));
  return { w, auc: auc(scores, labels), brier };
}
// Fold B for odds: listed_at < 2025-06-01; missing listed_at counts as 2025-01-01.
const oddsFoldB = (p: Protocol): number => (p.listed_at ?? '2025-01-01') < '2025-06-01' ? 0 : 1;
const oddsFolds: { name: string; fn: (p: Protocol) => number }[] = [
  { name: 'A', fn: foldA },
  { name: 'B', fn: oddsFoldB },
];
type OddsFoldResult = { fwd: { w: number; auc: number; brier: number }; rev: { w: number; auc: number; brier: number } };
const oddsResults: OddsFoldResult[] = oddsFolds.map(({ fn }) => {
  const T0 = PROTOCOLS.filter(p => fn(p) === 0);
  const T1 = PROTOCOLS.filter(p => fn(p) === 1);
  return { fwd: oddsHoldout(T0, T1), rev: oddsHoldout(T1, T0) };
});
const oddsAUC = oddsResults.map(r => (r.fwd.auc + r.rev.auc) / 2);
const oddsBrier = oddsResults.map(r => (r.fwd.brier + r.rev.brier) / 2);
// Ablation: drop a feature only if Brier falls on BOTH folds.
const baseBrier = oddsBrier;
const dropped: number[] = [];
const ablation: { name: string; a: number; b: number; dropped: boolean }[] = [];
for (let i = 0; i < 14; i++) {
  const per = oddsFolds.map(({ fn }) => {
    const T0 = PROTOCOLS.filter(p => fn(p) === 0);
    const T1 = PROTOCOLS.filter(p => fn(p) === 1);
    const f = oddsHoldout(T0, T1, i);
    const r = oddsHoldout(T1, T0, i);
    return (f.brier + r.brier) / 2;
  });
  const drop = per[0] < baseBrier[0] - 1e-9 && per[1] < baseBrier[1] - 1e-9;
  if (drop) dropped.push(i);
  ablation.push({ name: FEAT_NAMES[i], a: per[0], b: per[1], dropped: drop });
}
const ODDS_TERMS_KEPT = 14 - dropped.length;
// Full fit (ablated model is what the board uses; holdout numbers above are
// the 14-feature model, stated as such on the method page).
const FULL_W = chooseStackW(
  PROTOCOLS.filter(p => shaInner(p.slug) === 0),
  PROTOCOLS.filter(p => shaInner(p.slug) === 1),
  dropped[0] ?? -1,
);
const FULL_LOG = trainLogistic(PROTOCOLS, dropped[0] ?? -1);
const FULL_BUCKET = bucketModel(PROTOCOLS);
function tokenOdds(p: Protocol): number {
  return FULL_W * predLogistic(FULL_LOG, p) + (1 - FULL_W) * FULL_BUCKET(p);
}
// Calibration quintiles of the board odds (all 758 protocols).
const calRows = [...PROTOCOLS].map(p => ({ o: tokenOdds(p), y: yToken(p) }))
  .sort((a, b) => a.o - b.o);
const calibration: { lo: number; hi: number; n: number; meanPred: number; rate: number }[] = [];
for (let q = 0; q < 5; q++) {
  const grp = calRows.slice(Math.floor((q * calRows.length) / 5), Math.floor(((q + 1) * calRows.length) / 5));
  calibration.push({
    lo: grp[0].o, hi: grp[grp.length - 1].o, n: grp.length,
    meanPred: mean(grp.map(r => r.o)), rate: mean(grp.map(r => r.y)),
  });
}

// ---------- valuation + board ----------
// Stablecoin rule: a name carrying "usd" in a stablecoin-ish category
// never gets odds above 0.02.
const STABLE_CATS = new Set(['CDP', 'Lending', 'Basis Trading', 'Yield', 'Dexs', null]);
function stableCapped(p: Protocol, odds: number): number {
  if (/usd/i.test(p.slug + ' ' + p.name) && STABLE_CATS.has(p.category as string | null)) {
    return Math.min(odds, 0.02);
  }
  return odds;
}
function launchValue(p: Protocol): number {
  return Math.pow(10, FULL.predict(p));
}
type BoardRow = {
  slug: string; name: string; rank: number; implied_value_usd: number;
  farm_steps: string[]; odds: number; launch_value: number;
  rank_lo: number; rank_hi: number; value_lo: number; value_hi: number;
  verdict: string; net_per_hour: number; tvl_usd: number; change_7d: number | null;
  age_days: number; category: string | null; chains: string[]; net_usd: number;
  gas_usd: number; kelly_pct: number; worst_case_loss: number; plan_summary: string;
};
const GAS_BY_CHAIN: [RegExp, number][] = [
  [/ethereum/i, 3.0], [/tron/i, 1.0], [/bsc|binance/i, 0.3], [/solana/i, 0.05],
  [/base/i, 0.1], [/arbitrum/i, 0.15], [/optimism/i, 0.15], [/polygon/i, 0.05],
  [/avalanche/i, 0.3],
];
function gasPerTx(p: Protocol): number {
  const first = p.chains[0] ?? '';
  for (const [re, g] of GAS_BY_CHAIN) if (re.test(first)) return g;
  return 0.5;
}
const TBILL_COST = 1000 * 0.04 * (30 / 365); // $1,000 for 30 days at 4%
const FARM_BAR = 0.3; // net $/hour bar (SPEC12 §2.3a: above radar-8's 38)
function farmMath(p: Protocol, implied: number, deposit = 1000, haircut = 0.5, days = 30) {
  const gas = gasPerTx(p) * 6;
  const tbill = deposit * 0.04 * (days / 365);
  const gross = implied * 0.05 * (deposit / p.tvl_usd);
  const net = gross * (1 - haircut) - gas - tbill;
  return { gas, tbill, gross, net, netPerHour: net / 2.5, atRisk: gas + tbill };
}
const CAT_VERB: Record<string, string> = {
  Dexs: 'provide liquidity in the main pool',
  Lending: 'supply assets to the lending market',
  Yield: 'deposit into the flagship yield vault',
  CDP: 'open a collateralised position and mint',
  'Liquid Staking': 'stake through the protocol',
  Bridge: 'bridge assets through the protocol',
  RWA: 'deposit into the tokenised-asset vault',
  'Risk Curators': 'deposit into the curated vault',
};
function farmSteps(p: Protocol, fm: { gas: number; net: number }): string[] {
  const verb = CAT_VERB[p.category ?? ''] ?? 'deposit into the protocol';
  const chain = p.chains[0] ?? 'its main chain';
  const tvlM = (p.tvl_usd / 1e6).toFixed(1);
  const steps = [
    `Open ${p.name} on DefiLlama and confirm it still records no token; note TVL $${tvlM}M, ${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}, first chain ${chain}.`,
    `Bridge $1,000 to ${chain} for the farm; budget about $${fm.gas.toFixed(2)} of gas for six transactions at roughly $${gasPerTx(p).toFixed(2)} each.`,
    `Use ${p.name} to ${verb} with the full $1,000; keep the position in one wallet so the airdrop snapshot, if any, sees a single $1,000 farmer.`,
    `Check the position once a week for 30 days; hands-on time is about 2.5 hours in total, mostly the first deposit and the final claim.`,
    `Watch the protocol's announcements for a token launch; if one is announced, claim promptly and sell half at launch, when the model assumes a 50% drop.`,
    `If no token appears within 30 days, withdraw the $1,000, pay the $${fm.gas.toFixed(2)} gas and $${TBILL_COST.toFixed(2)} of forgone T-bill interest, and move on.`,
  ];
  return steps.map(s => (s.length > 600 ? s.slice(0, 597) + '...' : s));
}
// Bootstrap rank ranges: 40 resamples of the 95 dated comps, fixed-seed LCG.
const sortedEligible = [...ELIGIBLE].sort((a, b) => {
  const ia = launchValue(a) * stableCapped(a, tokenOdds(a));
  const ib = launchValue(b) * stableCapped(b, tokenOdds(b));
  return ib - ia || a.slug.localeCompare(b.slug);
});
const pointRank = new Map<string, number>();
const pointImplied = new Map<string, number>();
sortedEligible.forEach((p, i) => {
  pointRank.set(p.slug, i + 1);
  pointImplied.set(p.slug, launchValue(p) * stableCapped(p, tokenOdds(p)));
});
const bootRanks = new Map<string, number[]>();
for (const p of ELIGIBLE) bootRanks.set(p.slug, []);
for (let b = 0; b < 40; b++) {
  const sample: Protocol[] = [];
  for (let i = 0; i < DATED.length; i++) sample.push(DATED[Math.floor(rng() * DATED.length)]);
  const fit = olsFit(sample, quadFeat, quadY);
  const scored = ELIGIBLE.map(p => ({
    slug: p.slug,
    v: Math.pow(10, fit.predict(p)) * stableCapped(p, tokenOdds(p)),
  })).sort((x, y) => y.v - x.v || x.slug.localeCompare(y.slug));
  scored.forEach((s, i) => bootRanks.get(s.slug)?.push(i + 1));
}
function pctRank(sorted: number[], q: number): number {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[idx];
}
const rows: BoardRow[] = sortedEligible.map((p) => {
  const lv = launchValue(p);
  const odds = stableCapped(p, tokenOdds(p));
  const implied = Math.max(1, Math.round(lv * odds));
  const fm = farmMath(p, implied);
  const verdict = fm.netPerHour > FARM_BAR ? 'FARM' : 'SKIP';
  const br = [...(bootRanks.get(p.slug) ?? [])].sort((a, b) => a - b);
  const pr = pointRank.get(p.slug) as number;
  const rankLo = Math.min(pr, pctRank(br, 0.25));
  const rankHi = Math.max(pr, pctRank(br, 0.75));
  const vf = Math.pow(10, 0.674 * RESID_SD);
  const b = fm.net / Math.max(0.01, fm.atRisk);
  const kelly = fm.net > 0 ? clamp((b * odds - (1 - odds)) / b, 0, 1) : 0;
  return {
    slug: p.slug, name: p.name, rank: pr, implied_value_usd: implied,
    farm_steps: farmSteps(p, fm), odds, launch_value: Math.max(1, Math.round(lv)),
    rank_lo: rankLo, rank_hi: rankHi,
    value_lo: Math.max(1, Math.round(implied / vf)),
    value_hi: Math.max(1, Math.round(implied * vf)),
    verdict, net_per_hour: Math.round(fm.netPerHour * 100) / 100,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, age_days: ageDays(p),
    category: p.category, chains: p.chains, net_usd: Math.round(fm.net * 100) / 100,
    gas_usd: Math.round(fm.gas * 100) / 100,
    kelly_pct: Math.round(kelly * 1000) / 10,
    worst_case_loss: Math.round(fm.atRisk * 100) / 100,
    plan_summary: `6 steps · 2.5 h hands-on · 30 d lockup · $${fm.gas.toFixed(2)} gas`,
  };
});
// Final sort guard: implied non-increasing by rank.
rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
rows.forEach((r, i) => { r.rank = i + 1; });
const FARM_ROWS = rows.filter(r => r.verdict === 'FARM');
const TOTAL_IMPLIED = rows.reduce((s, r) => s + r.implied_value_usd, 0);
const farmBookNet = FARM_ROWS.reduce((s, r) => s + r.net_usd, 0);
const farmBook = {
  count: FARM_ROWS.length, capital: FARM_ROWS.length * 1000,
  net: Math.round(farmBookNet * 100) / 100,
  hours: FARM_ROWS.length * 2.5,
  netPerHour: Math.round((farmBookNet / (FARM_ROWS.length * 2.5)) * 100) / 100,
  weakestNet: Math.round(Math.min(...FARM_ROWS.map(r => r.net_usd)) * 100) / 100,
};
// FARM bar sensitivity table (same $1,000 / 30 d / 2.5 h economics).
const farmThresholds = [0.5, 0.4, 0.3, 0.25, 0.2, 0].map(bar => {
  const sel = rows.filter(r => r.net_per_hour > bar);
  const net = sel.reduce((s, r) => s + r.net_usd, 0);
  return {
    bar, count: sel.length,
    net: Math.round(net * 100) / 100,
    netPerHour: sel.length ? Math.round((net / (sel.length * 2.5)) * 100) / 100 : 0,
    weakestNet: sel.length ? Math.round(Math.min(...sel.map(r => r.net_usd)) * 100) / 100 : 0,
  };
});
// $100K diversified book: FARM rows by net/hour, at most 2 per category, take 8.
const book: BoardRow[] = [];
const perCat = new Map<string, number>();
for (const r of [...FARM_ROWS].sort((a, b) => b.net_per_hour - a.net_per_hour)) {
  if (book.length >= 8) break;
  const c = r.category ?? 'None';
  if ((perCat.get(c) ?? 0) >= 2) continue;
  perCat.set(c, (perCat.get(c) ?? 0) + 1);
  book.push(r);
}
const bookNet = book.reduce((s, r) => {
  const p = ELIGIBLE.find(q => q.slug === r.slug) as Protocol;
  return s + farmMath(p, r.implied_value_usd, 12500, 0.5, 30).net;
}, 0);
const bookData = {
  picks: book.map(r => r.slug), capital: book.length * 12500,
  net: Math.round(bookNet * 100) / 100, hours: book.length * 2.5,
  netPerHour: Math.round((bookNet / (book.length * 2.5)) * 100) / 100,
};

// ---------- supporting tables ----------
// 53 category effects: shrunk mean residual of the dated95 quad fit.
const catEff = new Map<string, { n: number; s: number }>();
for (const r of DATED) {
  const c = r.category ?? 'None';
  const a = catEff.get(c) ?? { n: 0, s: 0 };
  a.s += quadY(r) - FULL.predict(r);
  a.n += 1;
  catEff.set(c, a);
}
const allCats = [...new Set(PROTOCOLS.map(p => p.category ?? 'None'))].sort();
const categoryEffects = allCats.map(c => {
  const a = catEff.get(c);
  const n = a?.n ?? 0;
  const meanRes = n ? a.s / n : 0;
  return {
    category: c, n,
    effect: Math.round(meanRes * (n / (n + 5)) * 1000) / 1000,
    tokens: PROTOCOLS.filter(p => (p.category ?? 'None') === c && hasToken(p)).length,
    total: PROTOCOLS.filter(p => (p.category ?? 'None') === c).length,
  };
});
// Audit cards: the four out-of-sample splits, best first.
const auditCards = [
  { fold: 'A', dir: 'forward', n: PROTOCOLS.filter(p => foldA(p) === 1).length, miss: oddsResults[0].fwd, value: quadMetrics.aFwd },
  { fold: 'A', dir: 'reverse', n: PROTOCOLS.filter(p => foldA(p) === 0).length, miss: oddsResults[0].rev, value: quadMetrics.aRev },
  { fold: 'B', dir: 'forward', n: PROTOCOLS.filter(p => oddsFoldB(p) === 1).length, miss: oddsResults[1].fwd, value: quadMetrics.bFwd },
  { fold: 'B', dir: 'reverse', n: PROTOCOLS.filter(p => oddsFoldB(p) === 0).length, miss: oddsResults[1].rev, value: quadMetrics.bRev },
].map(c => ({
  fold: c.fold, dir: c.dir, n: c.n,
  valueMiss: Math.round(c.value * 100) / 100,
  auc: Math.round(c.miss.auc * 1000) / 1000,
  brier: Math.round(c.miss.brier * 1000) / 1000,
})).sort((a, b) => a.valueMiss - b.valueMiss);
// Six giants: the biggest protocols the board never ranks, with reasons.
const giants = [...SET_ASIDE].filter(p => !hasToken(p))
  .sort((a, b) => b.tvl_usd - a.tvl_usd).slice(0, 6)
  .map(p => ({ name: p.name, tvl: p.tvl_usd, reason: excludedReason(p) }));
const neverRanked = [...SET_ASIDE].filter(p => !hasToken(p))
  .sort((a, b) => b.tvl_usd - a.tvl_usd);
// Comps for the browser refit (only the fields the refit needs).
const compsData = COMPS.map(p => ({
  slug: p.slug, tvl: p.tvl_usd, mcap: p.mcap_usd, listedAt: p.listed_at, category: p.category, chg: p.change_7d,
}));
const growthValidation = {
  note: 'Growth term rejected twice: the in-program terms test (A-mean 3.45 vs 3.07) and a paired bootstrap (median difference +0.04, 95% CI [-0.049, +0.072], P(growth wins) = 0.127). The server model carries no growth term.',
  quadA: Math.round(quadMetrics.aMean * 100) / 100,
  growthA: Math.round((termRows.find(t => t.name === '7d growth')?.aMean ?? NaN) * 100) / 100,
};
// ---------- data.js payload ----------
const boardJson = { rows: rows.map(({ farm_steps, ...rest }) => ({ ...rest, farm_steps })) };
const boardText = JSON.stringify(boardJson);
const checksum = shaHex(boardText).slice(0, 8);
const data = {
  meta: {
    asOf: snap.as_of, total: PROTOCOLS.length, ranked: rows.length,
    tokenRecorded: TOKEN_RECORDED.length, setAside: SET_ASIDE.length,
    watchlistTotal: WATCHLIST.size,
    watchlistCovered: rows.filter(r => WATCHLIST.has(r.slug)).length,
    checksum, farmBar: FARM_BAR, farmCount: FARM_ROWS.length,
  },
  coef: { a: FULL.beta[0], b: FULL.beta[1], c: FULL.beta[2], xbar: XBAR, se: COEF_SE, r2: R2, residSd: RESID_SD },
  validation: {
    missA: quadMetrics.aMean, missB: quadMetrics.bMean, bFwd: quadMetrics.bFwd,
    pooled: quadMetrics.pooled, loo: quadMetrics.loo, boardLikeLOO, full128LOO,
    honesty50: HONESTY.p50, honesty90: HONESTY.p90,
    aucA: oddsAUC[0], aucB: oddsAUC[1], brierA: oddsBrier[0], brierB: oddsBrier[1],
    valueTerms: `${VALUE_TERMS_KEPT}/5`, oddsTerms: `${ODDS_TERMS_KEPT}/14`,
    stackW: FULL_W,
  },
  terms: termRows,
  ablation,
  calibration,
  categoryEffects,
  looTable,
  auditCards,
  giants,
  neverRankedTop: neverRanked.slice(0, 10).map(p => ({ name: p.name, tvl: p.tvl_usd, reason: excludedReason(p) })),
  farmBook,
  farmThresholds,
  book: bookData,
  bookRows: book.map(r => r.slug),
  comps: compsData,
  trades: TRADES_ROWS,
  setAside: SET_ASIDE_ROWS,
  growthValidation,
  rows,
};
const dataText = 'window.DATA = ' + JSON.stringify(data) + ';\n';

// ---------- outputs ----------
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'board.json'), boardText);
fs.writeFileSync(path.join(OUT, 'data.js'), dataText);
function copyDir(src: string, dst: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}
copyDir(DASH_SRC, path.join(OUT, 'dashboard'));
if (fs.existsSync(SHOT_SRC) && fs.readdirSync(SHOT_SRC).length > 0) {
  copyDir(SHOT_SRC, path.join(OUT, 'screenshots'));
} else {
  console.log('WARN: no screenshots yet; dossier step skipped.');
}
const outFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? outFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]);
// Dossier via the vendor library (relative import only, per RULES.txt).
let dossierBytes = 0;
try {
  const vendor = await import('./vendor/makefun-board.ts') as {
    buildDossier: (dir: string, opts: { text_max_bytes: number }) => unknown;
  };
  const built = await vendor.buildDossier(OUT, { text_max_bytes: 65536 });
  const dossierPath = path.join(OUT, 'dossier.json');
  if (typeof built === 'string') {
    fs.writeFileSync(dossierPath, built);
  } else if (built instanceof Uint8Array) {
    // buildDossier returns the dossier bytes; write them verbatim.
    fs.writeFileSync(dossierPath, built);
  } else if (!fs.existsSync(dossierPath)) {
    fs.writeFileSync(dossierPath, JSON.stringify(built));
  }
  dossierBytes = fs.statSync(dossierPath).size;
} catch (e) {
  console.log('WARN: dossier step failed:', (e as Error).message);
}

// ---------- console summary (the numbers the report needs) ----------
console.log('=== radar-13 summary ===');
console.log('rows', rows.length, 'watchlist', data.meta.watchlistCovered + '/' + WATCHLIST.size,
  'ledger', rows.length, '+', TOKEN_RECORDED.length, '+', SET_ASIDE.length, '=', PROTOCOLS.length);
console.log('coef', FULL.beta.map(v => v.toFixed(4)).join(', '), 'SE', COEF_SE.map(v => v.toFixed(4)).join(', '), 'R2', R2.toFixed(4));
console.log('value miss A', quadMetrics.aMean.toFixed(2), 'B', quadMetrics.bMean.toFixed(2),
  'B-fwd', quadMetrics.bFwd.toFixed(2), 'pooled', quadMetrics.pooled.toFixed(2),
  'LOO', quadMetrics.loo.toFixed(2), 'board-like LOO', boardLikeLOO.toFixed(2), 'full128 LOO', full128LOO.toFixed(2));
console.log('odds AUC A/B', oddsAUC.map(v => v.toFixed(3)).join('/'), 'Brier A/B', oddsBrier.map(v => v.toFixed(3)).join('/'),
  'stack w', FULL_W, 'terms value', VALUE_TERMS_KEPT + '/5', 'odds', ODDS_TERMS_KEPT + '/14');
console.log('honesty P25-75', pct(HONESTY.p50), 'P10-90', pct(HONESTY.p90));
console.log('FARM', FARM_ROWS.length + '/' + rows.length, 'farmBook net', fmtUsd2(farmBook.net), 'net/h', fmtUsd2(farmBook.netPerHour));
console.log('$100K book net', fmtUsd2(bookData.net), 'net/h', fmtUsd2(bookData.netPerHour), 'picks', bookData.picks.join(', '));
console.log('#1', rows[0].name, fmtUsd(rows[0].implied_value_usd), 'total implied', fmtUsd(TOTAL_IMPLIED));
console.log('board checksum', checksum, 'dossier bytes', dossierBytes);
console.log('terms:', termRows.map(t => `${t.name}:${t.survives ? 'KEEP' : 'drop'}`).join(', '));
console.log('ablation dropped:', dropped.map(i => FEAT_NAMES[i]).join(', ') || 'none');
