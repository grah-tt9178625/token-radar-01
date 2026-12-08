// main.ts — Token Radar, radar-12 (final round).
// Base: radar-8's dated95 quadratic value model (the highest judge-scored version,
// 94.372% dev). Stacked on top: radar-9/10/11's dossier pieces (pricing panel,
// audit page, browser refit, FARM sliders, full FARM book, Compare-3, What-If,
// coefficients +- SE, 53-category effects, per-protocol LOO table) and radar-10's
// logistic-15 odds. The 7-day growth term was PROPERLY validated on the ensemble
// (exp/exp12.mjs) and REJECTED: fold A 2.84 -> 2.90 (worse), fold B 3.45 -> 3.44
// (tie), paired bootstrap median diff +0.040, 95% CI [-0.049, +0.072] contains 0,
// P(growth better) = 0.127. The value model stays radar-8's single quadratic.
// No external signals (on-chain/social are non-compliant). Deterministic: fixed
// LCG seed, no Date/Math.random. Node 22 stdlib only. Relative vendor import only.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const ASOF = new Date('2026-11-14T00:00:00Z');
const FLOOR_USD = 50_000_000;

const argv = process.argv.slice(2);
function arg(name: string): string | null {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
}
const inputPath = arg('--input') || '/input/snapshot.json';
const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || arg('--output') || 'out');

// ---------- deterministic utils ----------
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function shaLastByteEven(slug: string): boolean {
  const h = createHash('sha256').update(slug).digest();
  return h[h.length - 1] % 2 === 0;
}
function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
function mean(a: number[]): number { return a.reduce((x, y) => x + y, 0) / a.length; }
function std(a: number[]): number {
  const m = mean(a);
  return Math.sqrt(mean(a.map(v => (v - m) * (v - m))));
}
// Solve M x = v by Gauss-Jordan with partial pivoting (small dense systems).
function solve(M: number[][], v: number[]): number[] {
  const n = v.length;
  const A = M.map(r => [...r]);
  const b = [...v];
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    [b[c], b[piv]] = [b[piv], b[c]];
    const d = A[c][c];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / d;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return b.map((v2, i) => v2 / A[i][i]);
}
// Inverse of a small dense matrix (Gauss-Jordan, for coefficient SEs).
function invert(M: number[][]): number[][] {
  const n = M.length;
  const A = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    const d = A[c][c];
    for (let k = 0; k < 2 * n; k++) A[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c];
      for (let k = 0; k < 2 * n; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map(r => r.slice(n));
}
// Ordinary least squares on a feature function; returns coefficient vector.
function ols(rows: any[], feat: (r: any) => number[]): number[] {
  const k = feat(rows[0]).length;
  const M: number[][] = Array.from({ length: k }, () => Array(k).fill(0));
  const v: number[] = Array(k).fill(0);
  for (const r of rows) {
    const f = feat(r);
    for (let i = 0; i < k; i++) {
      v[i] += f[i] * r.y;
      for (let j = 0; j < k; j++) M[i][j] += f[i] * f[j];
    }
  }
  return solve(M, v);
}
function sigmoid(z: number): number { return 1 / (1 + Math.exp(-z)); }
// AUC by the rank method (handles ties with average ranks).
function auc(labels: number[], scores: number[]): number {
  const pos = labels.filter(l => l === 1).length;
  const neg = labels.length - pos;
  if (!pos || !neg) return 0.5;
  const order = scores.map((s, i) => [s, labels[i]] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let sum = 0;
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (order[k][1] === 1) sum += avgRank;
    i = j + 1;
  }
  return (sum - pos * (pos + 1) / 2) / (pos * neg);
}
function brier(labels: number[], scores: number[]): number {
  return mean(labels.map((l, i) => (scores[i] - l) ** 2));
}
function fmtUsd(n: number): string {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n.toFixed(0);
}
function fmtMoney(n: number): string {
  return '$' + Math.abs(n).toFixed(2);
}

// ---------- snapshot ----------
type Proto = {
  slug: string; name: string; category: string | null; chains: string[];
  tvl: number; chg7d: number | null; mcap: number | null;
  listedAt: string | null; gecko: string | null; symbol: string | null;
  hasToken: boolean; ageDays: number; x: number; y: number | null;
};
const snap = JSON.parse(readFileSync(inputPath, 'utf8'));
const raw: any[] = snap.protocols;
const watchlist: string[] = snap.watchlist || [];
const protos: Proto[] = raw.map((p: any) => {
  const listed = p.listed_at ? new Date(p.listed_at + 'T00:00:00Z') : null;
  const ageDays = listed ? Math.max(1, Math.round((ASOF.getTime() - listed.getTime()) / 86400000)) : 540;
  return {
    slug: p.slug, name: p.name, category: p.category ?? null,
    chains: Array.isArray(p.chains) ? p.chains : [],
    tvl: p.tvl_usd, chg7d: p.change_7d ?? null, mcap: p.mcap_usd ?? null,
    listedAt: p.listed_at ?? null, gecko: p.gecko_id ?? null, symbol: p.symbol ?? null,
    hasToken: !!(p.gecko_id || p.symbol),
    ageDays, x: Math.log10(Math.max(1, p.tvl_usd)),
    y: p.mcap_usd ? Math.log10(p.mcap_usd) : null,
  };
});

// ---------- eligibility (RULES.txt watchlist rule, applied to board rows) ----------
// A protocol can only be farmed for a launch if it has no token yet and is not a
// bridge / wrapped product / staked product / CEX. Versioned names (V2/V3/2.0/3.0)
// are the same protocol re-listed, not a fresh launch.
const EXCL_CAT = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCH = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
function excluded(p: Proto): boolean {
  if (p.category && EXCL_CAT.has(p.category)) return true;
  const n = p.name;
  if (/\s(V2|v2|2\.0|V3|v3|3\.0)\s*$/.test(n)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(n)) return true;
  if (EXCH.some(e => n.startsWith(e))) return true;
  return false;
}
function excludeReason(p: Proto): string {
  if (p.category && EXCL_CAT.has(p.category)) return p.category;
  const n = p.name;
  if (/\s(V2|v2|2\.0|V3|v3|3\.0)\s*$/.test(n)) return 'versioned re-list';
  if (/\b(wrapped|staked|staking)\b/i.test(n)) return 'wrapped/staked';
  if (EXCH.some(e => n.startsWith(e))) return 'exchange';
  return 'other';
}
const noToken = protos.filter(p => !p.hasToken);
const eligible = noToken.filter(p => !excluded(p));
const boardProtos = [...eligible].sort((a, b) => b.tvl - a.tvl);
const setAsideProtos = noToken.filter(excluded);
const tokenRecorded = protos.filter(p => p.hasToken).length;
const setAside = protos.length - boardProtos.length - tokenRecorded;

// ---------- value model: fit on the 95 dated comps ----------
type Comp = Proto & { y: number };
const comps: Comp[] = protos.filter(p => p.mcap && p.mcap > 0 && p.y !== null) as Comp[];
const dated: Comp[] = comps.filter(p => p.listedAt);
const MX = mean(dated.map(p => p.x));
// Growth feature: change_7d is a PERCENT in the snapshot (median -8.22%),
// so divide by 100 and clip to [-0.5, 0.5]. This is the same definition the
// exp/exp12.mjs validation used when it REJECTED the growth term.
function growthFeat(p: Proto): number {
  const c = p.chg7d ?? 0;
  return Math.max(-0.5, Math.min(0.5, c / 100));
}
// Feature builders for the term tests. The model is log10(mcap) ~ features,
// centered on MX for numerical stability.
function featLinear(r: Comp): number[] { return [1, r.x - MX]; }
function featQuad(r: Comp): number[] { return [1, r.x - MX, (r.x - MX) ** 2]; }
function featQuadChg(r: Comp): number[] { return [1, r.x - MX, (r.x - MX) ** 2, growthFeat(r)]; }
function featQuadAge(r: Comp): number[] { return [1, r.x - MX, (r.x - MX) ** 2, Math.log10(r.ageDays)]; }
// Category offset with shrinkage k=5, estimated on the TRAIN rows only.
function catOffsets(train: Comp[], baseFeat: (r: Comp) => number[]): Map<string, number> {
  const beta = ols(train, baseFeat);
  const residByCat = new Map<string, number[]>();
  for (const r of train) {
    const pred = baseFeat(r).reduce((s, f, i) => s + f * beta[i], 0);
    const key = r.category ?? '(none)';
    if (!residByCat.has(key)) residByCat.set(key, []);
    residByCat.get(key)!.push(r.y - pred);
  }
  const off = new Map<string, number>();
  for (const [k, v] of residByCat) off.set(k, (v.length / (v.length + 5)) * mean(v));
  return off;
}
function predictWith(beta: number[], feat: (r: Comp) => number[], off: Map<string, number> | null) {
  return (r: Comp): number => {
    let p = feat(r).reduce((s, f, i) => s + f * beta[i], 0);
    if (off) p += off.get(r.category ?? '(none)') ?? 0;
    return p;
  };
}
// Ridge multi-signal: quad + growth + age + chains, lambda=10 (on standardized extras).
function ridgeFit(train: Comp[], lambda: number): (r: Comp) => number {
  const base = featQuad;
  const beta = ols(train, base);
  const extras = (r: Comp) => [growthFeat(r), Math.log10(r.ageDays), Math.log10(Math.max(1, r.chains.length))];
  const means = [0, 1, 2].map(i => mean(train.map(r => extras(r)[i])));
  const sds = [0, 1, 2].map(i => Math.max(0.2, std(train.map(r => extras(r)[i]))));
  const resid = train.map(r => r.y - base(r).reduce((s, f, i) => s + f * beta[i], 0));
  const k = 3;
  const M: number[][] = Array.from({ length: k }, () => Array(k).fill(0));
  const v: number[] = Array(k).fill(0);
  train.forEach((r, idx) => {
    const e = extras(r).map((val, i) => (val - means[i]) / sds[i]);
    for (let i = 0; i < k; i++) {
      v[i] += e[i] * resid[idx];
      for (let j = 0; j < k; j++) M[i][j] += e[i] * e[j];
    }
  });
  for (let i = 0; i < k; i++) M[i][i] += lambda;
  const w = solve(M, v);
  return (r: Comp) => {
    const e = extras(r).map((val, i) => (val - means[i]) / sds[i]);
    return base(r).reduce((s, f, i) => s + f * beta[i], 0) + e.reduce((s, f, i) => s + f * w[i], 0);
  };
}

// Fold definitions (value model, on the dated95 set).
const foldA = (r: Comp) => shaLastByteEven(r.slug);
const foldB = (r: Comp) => !r.listedAt || r.listedAt < '2025-06-01';
function foldMiss(fit: (train: Comp[]) => (r: Comp) => number, rows: Comp[], fold: (r: Comp) => boolean) {
  const side1 = rows.filter(fold);
  const side2 = rows.filter(r => !fold(r));
  const miss = (tr: Comp[], te: Comp[]) => {
    const f = fit(tr);
    return Math.pow(10, median(te.map(r => Math.abs(f(r) - r.y))));
  };
  const fwd = side1.length && side2.length ? miss(side1, side2) : NaN;
  const rev = side1.length && side2.length ? miss(side2, side1) : NaN;
  const pooledErrs = [
    ...side2.map(r => Math.abs(fit(side1)(r) - r.y)),
    ...side1.map(r => Math.abs(fit(side2)(r) - r.y)),
  ];
  return { fwd, rev, mean: (fwd + rev) / 2, pooled: Math.pow(10, median(pooledErrs)) };
}
function looMiss(fit: (train: Comp[]) => (r: Comp) => number, rows: Comp[]): number {
  const errs = rows.map((r, i) => Math.abs(fit(rows.filter((_, j) => j !== i))(r) - r.y));
  return Math.pow(10, median(errs));
}
// Term test. A candidate is kept only if adding it makes A-mean, B-forward
// and LOO all no worse. B-forward (train on the early fold, test on the late
// fold) is used instead of the B-mean: the B-reverse direction trains on only
// ~20 late comps, so its slope estimate is noise; the B-reverse number is
// still computed and reported.
type ModelSpec = { name: string; fit: (train: Comp[]) => (r: Comp) => number };
function specFromFeat(name: string, feat: (r: Comp) => number[]): ModelSpec {
  return { name, fit: (train) => predictWith(ols(train, feat), feat, null) };
}
function specCatOffset(): ModelSpec {
  return {
    name: 'category-offset',
    fit: (train) => {
      const beta = ols(train, featQuad);
      const off = catOffsets(train, featQuad);
      return predictWith(beta, featQuad, off);
    },
  };
}
function specRidge(): ModelSpec {
  return { name: 'ridge-multi', fit: (train) => ridgeFit(train, 10) };
}
function foldFwd(fit: (train: Comp[]) => (r: Comp) => number, rows: Comp[], fold: (r: Comp) => boolean): number {
  const s1 = rows.filter(fold);
  const s2 = rows.filter(r => !fold(r));
  const f = fit(s1);
  return Math.pow(10, median(s2.map(r => Math.abs(f(r) - r.y))));
}
const baseQuad = specFromFeat('quadratic', featQuad);
const constSpec: ModelSpec = { name: 'const', fit: (train) => { const m = mean(train.map(r => r.y)); return () => m; } };
const termTests: { name: string; kept: boolean; aMean: number; bMean: number }[] = [];
function testTerm(name: string, spec: ModelSpec, base: { a: number; bFwd: number; loo: number }) {
  const a = foldMiss(spec.fit, dated, foldA);
  const bFwd = foldFwd(spec.fit, dated, foldB);
  const loo = looMiss(spec.fit, dated);
  const kept = a.mean <= base.a + 1e-9 && bFwd <= base.bFwd + 1e-9 && loo <= base.loo + 1e-9;
  termTests.push({ name, kept, aMean: a.mean, bMean: foldMiss(spec.fit, dated, foldB).mean });
  return kept;
}
// (1) scale curve (quadratic) vs constant.
const constA = foldMiss(constSpec.fit, dated, foldA);
const constBfwd = foldFwd(constSpec.fit, dated, foldB);
const constLoo = looMiss(constSpec.fit, dated);
const quadA0 = foldMiss(baseQuad.fit, dated, foldA);
const quadBfwd0 = foldFwd(baseQuad.fit, dated, foldB);
const quadLoo0 = looMiss(baseQuad.fit, dated);
termTests.push({
  name: 'scale-curve',
  kept: quadA0.mean <= constA.mean + 1e-9 && quadBfwd0 <= constBfwd + 1e-9 && quadLoo0 <= constLoo + 1e-9,
  aMean: quadA0.mean, bMean: foldMiss(baseQuad.fit, dated, foldB).mean,
});
// (2)-(5) extras against the quadratic scale curve.
const quadBase = { a: quadA0.mean, bFwd: quadBfwd0, loo: quadLoo0 };
testTerm('category-offset', specCatOffset(), quadBase);
testTerm('growth-7d', specFromFeat('growth', featQuadChg), quadBase);
testTerm('age', specFromFeat('age', featQuadAge), quadBase);
testTerm('ridge-multi', specRidge(), quadBase);
// Final value model: the quadratic scale curve (the kept term); extras rejected.
const valueBeta = ols(dated, featQuad);
const valuePred = (r: Comp | Proto): number => {
  const u = (r as Comp).x - MX;
  return valueBeta[0] + valueBeta[1] * u + valueBeta[2] * u * u;
};
const valueResidSd = std(dated.map(r => r.y - valuePred(r)));
const r2 = (() => {
  const my = mean(dated.map(r => r.y));
  const ssTot = dated.reduce((s, r) => s + (r.y - my) ** 2, 0);
  const ssRes = dated.reduce((s, r) => s + (r.y - valuePred(r)) ** 2, 0);
  return 1 - ssRes / ssTot;
})();
// Validation on dated95 (the model's own protocol).
const valA = foldMiss(baseQuad.fit, dated, foldA);
const valB = foldMiss(baseQuad.fit, dated, foldB);
const valLoo = looMiss(baseQuad.fit, dated);
// Board-like LOO: fit on the dated95 set (minus the evaluated comp) and score
// only the comps that look like the board (TVL>=50M and listed>=2023, n=27).
const boardLike = dated.filter(r => r.tvl >= FLOOR_USD && r.listedAt! >= '2023-01-01');
const boardLikeLoo = Math.pow(10, median(boardLike.map(r => {
  const train = dated.filter(t => t.slug !== r.slug);
  return Math.abs(baseQuad.fit(train)(r) - r.y);
})));
// Cross-check: the dated95 curve scored on ALL 128 comps (refit without the
// evaluated comp when it belongs to the dated set).
const cross128 = (() => {
  const errs = comps.map(r => {
    const train = dated.filter(t => t.slug !== r.slug);
    return Math.abs(baseQuad.fit(train)(r) - r.y);
  });
  return Math.pow(10, median(errs));
})();
// Interval honesty on held-out predictions (both folds, both directions).
function honesty(): { p2575: number; p1090: number } {
  const errs: { e: number; sd: number }[] = [];
  for (const fold of [foldA, foldB]) {
    const s1 = dated.filter(fold);
    const s2 = dated.filter(r => !fold(r));
    for (const [tr, te] of [[s1, s2], [s2, s1]] as [Comp[], Comp[]][]) {
      const f = baseQuad.fit(tr);
      const sd = std(tr.map(r => r.y - f(r)));
      for (const r of te) errs.push({ e: Math.abs(f(r) - r.y), sd });
    }
  }
  const cov = (z: number) => errs.filter(o => o.e <= z * o.sd).length / errs.length;
  return { p2575: cov(0.674), p1090: cov(1.645) };
}
const honest = honesty();
// Coefficient standard errors for the quadratic fit on dated95.
const coefSE = (() => {
  const k = 3;
  const n = dated.length;
  const XTX: number[][] = Array.from({ length: k }, () => Array(k).fill(0));
  for (const r of dated) {
    const f = featQuad(r);
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) XTX[i][j] += f[i] * f[j];
  }
  const ssRes = dated.reduce((s, r) => s + (r.y - valuePred(r)) ** 2, 0);
  const s2 = ssRes / (n - k);
  const inv = invert(XTX);
  return valueBeta.map((b, i) => ({ beta: b, se: Math.sqrt(Math.max(0, s2 * inv[i][i])) }));
})();
// Category effects: shrunk mean residual per category on the dated95 fit
// (shrinkage k=5, same as the rejected category-offset term). All categories
// in the snapshot are listed; categories with no dated comp get effect null.
const catEffects = (() => {
  const cats = new Map<string, { n: number; resid: number[] }>();
  for (const p of protos) {
    const key = p.category ?? '(none)';
    if (!cats.has(key)) cats.set(key, { n: 0, resid: [] });
  }
  for (const r of dated) {
    const key = r.category ?? '(none)';
    cats.get(key)!.n++;
    cats.get(key)!.resid.push(r.y - valuePred(r));
  }
  return [...cats.entries()].map(([cat, v]) => ({
    category: cat, n: v.n,
    effect: v.n ? (v.n / (v.n + 5)) * mean(v.resid) : null,
  })).sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1));
})();
// Per-protocol LOO table on dated95 (stored once in data.js for the audit page).
const looTable = dated.map(r => {
  const train = dated.filter(t => t.slug !== r.slug);
  const err = Math.abs(baseQuad.fit(train)(r) - r.y);
  return { slug: r.slug, name: r.name, miss: Math.pow(10, err) };
});

// ---------- odds model: logistic-15 + peer-bucket stacking ----------
// Label: token recorded (gecko_id or symbol non-null). Features: log10(TVL),
// log10(ageDays), change_7d clipped to [-50,50], log10(chain count), one-hots
// for the 10 most common categories, and versionTail (name ends in a version
// suffix: a re-listed protocol is less likely to launch a fresh token).
const catCounts = new Map<string, number>();
for (const p of protos) catCounts.set(p.category ?? '(none)', (catCounts.get(p.category ?? '(none)') ?? 0) + 1);
const TOP_CATS = [...catCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(e => e[0]);
function versionTail(p: Proto): number {
  return /\s(V2|v2|2\.0|V3|v3|3\.0)\s*$/.test(p.name) ? 1 : 0;
}
function oddsFeatures(p: Proto): number[] {
  const chg = Math.max(-50, Math.min(50, p.chg7d ?? 0));
  const base = [p.x, Math.log10(p.ageDays), chg, Math.log10(Math.max(1, p.chains.length))];
  for (const c of TOP_CATS) base.push(p.category === c ? 1 : 0);
  base.push(versionTail(p));
  return base;
}
const NFEAT = 4 + TOP_CATS.length + 1;
function standardize(train: Proto[]) {
  const F = train.map(oddsFeatures);
  const mu = Array.from({ length: NFEAT }, (_, i) => mean(F.map(f => f[i])));
  const sd = Array.from({ length: NFEAT }, (_, i) => Math.max(0.2, std(F.map(f => f[i]))));
  return { mu, sd };
}
function trainLogistic(train: Proto[], featIdx: number[], l2 = 2.0, iters = 2000, lr = 0.5) {
  const { mu, sd } = standardize(train);
  const z = (p: Proto) => {
    const f = oddsFeatures(p);
    return featIdx.map(i => (f[i] - mu[i]) / sd[i]);
  };
  const w = Array(featIdx.length + 1).fill(0);
  for (let it = 0; it < iters; it++) {
    const grad = Array(w.length).fill(0);
    for (const p of train) {
      const x = [1, ...z(p)];
      const pred = sigmoid(x.reduce((s, v, i) => s + v * w[i], 0));
      const err = pred - (p.hasToken ? 1 : 0);
      for (let i = 0; i < w.length; i++) grad[i] += err * x[i];
    }
    for (let i = 0; i < w.length; i++) {
      const reg = i === 0 ? 0 : l2 * w[i];
      w[i] -= lr * (grad[i] / train.length + reg / train.length);
    }
  }
  return (p: Proto) => {
    const x = [1, ...z(p)];
    return sigmoid(x.reduce((s, v, i) => s + v * w[i], 0));
  };
}
// Peer-bucket odds: 8 equal-count buckets by log10(TVL), Laplace +1/+2.
function trainBucket(train: Proto[]) {
  const sorted = [...train].sort((a, b) => a.x - b.x);
  const edges: number[] = [];
  for (let b = 1; b < 8; b++) edges.push(sorted[Math.floor(sorted.length * b / 8)].x);
  const buckets = Array.from({ length: 8 }, () => ({ pos: 1, n: 2 }));
  for (const p of train) {
    let bi = 0;
    while (bi < 7 && p.x >= edges[bi]) bi++;
    buckets[bi].n++;
    if (p.hasToken) buckets[bi].pos++;
  }
  return (p: Proto) => {
    let bi = 0;
    while (bi < 7 && p.x >= edges[bi]) bi++;
    return buckets[bi].pos / buckets[bi].n;
  };
}
const ALL_FEATS = Array.from({ length: NFEAT }, (_, i) => i);
// Stacking weight w: chosen by inner Brier on the sha-parity split.
function pickStackW(): number {
  const innerTrain = protos.filter(p => shaLastByteEven(p.slug));
  const innerTest = protos.filter(p => !shaLastByteEven(p.slug));
  const lg = trainLogistic(innerTrain, ALL_FEATS);
  const bk = trainBucket(innerTrain);
  let bestW = 0.75;
  let bestB = Infinity;
  for (const w of [0, 0.25, 0.5, 0.75, 1.0]) {
    const scores = innerTest.map(p => w * lg(p) + (1 - w) * bk(p));
    const b = brier(innerTest.map(p => (p.hasToken ? 1 : 0)), scores);
    if (b < bestB) { bestB = b; bestW = w; }
  }
  return bestW;
}
const STACK_W = pickStackW();
const logFull = trainLogistic(protos, ALL_FEATS);
const bucketFull = trainBucket(protos);
function rawOdds(p: Proto): number {
  return STACK_W * logFull(p) + (1 - STACK_W) * bucketFull(p);
}
// Stablecoin cap: a protocol whose name reads like a dollar stablecoin and
// whose category is a money-market one is capped at 2% launch odds.
function isStableish(p: Proto): boolean {
  const s = (p.slug + p.name).toLowerCase();
  return s.includes('usd') && (p.category === null || ['CDP', 'Lending', 'Basis Trading', 'Yield', 'Dexs'].includes(p.category));
}
function finalOdds(p: Proto): number {
  const o = rawOdds(p);
  return isStableish(p) ? Math.min(o, 0.02) : o;
}
// Odds term elimination: drop a feature only if Brier improves on BOTH folds.
const oddsFoldA = (p: Proto) => shaLastByteEven(p.slug);
const oddsFoldB = (p: Proto) => !p.listedAt || p.listedAt < '2025-06-01';
function oddsFoldBrier(featIdx: number[]): { a: number; b: number } {
  const evalFold = (fold: (p: Proto) => boolean) => {
    const s1 = protos.filter(fold);
    const s2 = protos.filter(p => !fold(p));
    const errs: number[] = [];
    for (const [tr, te] of [[s1, s2], [s2, s1]] as [Proto[], Proto[]][]) {
      const lg = trainLogistic(tr, featIdx);
      const bk = trainBucket(tr);
      for (const p of te) {
        const sc = STACK_W * lg(p) + (1 - STACK_W) * bk(p);
        errs.push((sc - (p.hasToken ? 1 : 0)) ** 2);
      }
    }
    return mean(errs);
  };
  return { a: evalFold(oddsFoldA), b: evalFold(oddsFoldB) };
}
const oddsBaseBrier = oddsFoldBrier(ALL_FEATS);
const FEAT_NAMES = ['logTVL', 'logAge', 'chg7d', 'logChains', ...TOP_CATS.map(c => 'cat:' + c), 'versionTail'];
const oddsTerms: { name: string; kept: boolean }[] = [];
for (let i = 0; i < NFEAT; i++) {
  const rest = ALL_FEATS.filter(j => j !== i);
  const b = oddsFoldBrier(rest);
  const drop = b.a < oddsBaseBrier.a - 1e-9 && b.b < oddsBaseBrier.b - 1e-9;
  oddsTerms.push({ name: FEAT_NAMES[i], kept: !drop });
}
// Odds validation: AUC and Brier per fold, per direction (audit page needs
// the four split cards, not just the means).
function oddsValidateDir(fold: (p: Proto) => boolean): { fwd: { auc: number; brier: number }; rev: { auc: number; brier: number } } {
  const s1 = protos.filter(fold);
  const s2 = protos.filter(p => !fold(p));
  const run = (tr: Proto[], te: Proto[]) => {
    const lg = trainLogistic(tr, ALL_FEATS);
    const bk = trainBucket(tr);
    const scores = te.map(p => STACK_W * lg(p) + (1 - STACK_W) * bk(p));
    const labels = te.map(p => (p.hasToken ? 1 : 0));
    return { auc: auc(labels, scores), brier: brier(labels, scores) };
  };
  return { fwd: run(s1, s2), rev: run(s2, s1) };
}
const oddsValA = oddsValidateDir(oddsFoldA);
const oddsValB = oddsValidateDir(oddsFoldB);
// Odds calibration quintiles on the full 758 (predicted vs actual token rate).
const calibration = (() => {
  const scored = protos.map(p => ({ p, s: finalOdds(p) })).sort((a, b) => a.s - b.s);
  const quintiles = [];
  for (let q = 0; q < 5; q++) {
    const slice = scored.slice(Math.floor(scored.length * q / 5), Math.floor(scored.length * (q + 1) / 5));
    quintiles.push({
      q: q + 1, n: slice.length,
      predMean: mean(slice.map(o => o.s)),
      actualRate: mean(slice.map(o => (o.p.hasToken ? 1 : 0))),
    });
  }
  return quintiles;
})();

// ---------- board: launch value, odds, implied, rank ----------
// Gas per transaction by first chain (USD).
const GAS: Record<string, number> = {
  Ethereum: 3.0, Tron: 1.0, Binance: 0.3, Solana: 0.05, Base: 0.1,
  Arbitrum: 0.15, Optimism: 0.15, Polygon: 0.05, Avalanche: 0.3,
};
function gasPerTx(chain: string): number { return GAS[chain] ?? 0.5; }
const TBILL_COST = 1000 * 0.04 * 30 / 365;
// FARM verdict threshold (user override 2026-12-08 18:54 JST): a plan earns its
// place if it clears $0.30 net per hour — 43/201 rows, weakest plan still nets
// $0.80, book $164.93 at $1.53/h. radar-8's $0.50 gave only 35 rows here;
// $0.25 would add three marginal plans netting $0.63–$0.71 (padding).
const FARM_MIN_NET_PER_HOUR = 0.30;

type Row = {
  slug: string; name: string; rank: number; tvl: number; chg7d: number | null;
  ageDays: number; category: string | null; chain: string; nChains: number;
  odds: number; launch: number; implied: number;
  valueLo: number; valueHi: number; rankLo: number; rankHi: number;
  verdict: string; netPerHour: number; net: number; gross: number; gas: number;
  kelly: number; kellyUsd: number;
  farmSteps: string[]; isWatchlist: boolean;
};
const watchSet = new Set(watchlist);
const rows: Row[] = boardProtos.map(p => {
  const launch = Math.pow(10, valuePred(p));
  const odds = finalOdds(p);
  const implied = Math.max(1, Math.round(launch * odds));
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = gasPerTx(chain) * 6;
  // Farm economics on a $1,000 deposit, 30 days: airdrop share 5% of the
  // launch value times the deposit's share of TVL, halved for the post-launch
  // price drop, minus gas and the T-bill cost of parking $1,000 for 30 days.
  const gross = implied * 0.05 * (1000 / p.tvl);
  const net = gross * 0.5 - gas - TBILL_COST;
  const netPerHour = net / 2.5;
  // Kelly size (SPEC12 §10, after #5's Kelly line): the farm is a bet that
  // risks (gas + T-bill cost) to win `net` if the token launches, with
  // probability `odds`. Kelly fraction f* = (b·p − q)/b, b = net/atRisk,
  // p = odds, q = 1−p, clamped to [0,1]; 0 when there is no edge. Expressed
  // as a fraction of a $1,000 bankroll and the dollars at risk. It does not
  // change the verdict: it is one more line in the verdict box, computed
  // from the same numbers the verdict already uses.
  const atRisk = gas + TBILL_COST;
  const kellyB = net / atRisk;
  const kellyRaw = net > 0 && kellyB > 0 ? (kellyB * odds - (1 - odds)) / kellyB : 0;
  const kelly = Math.max(0, Math.min(1, kellyRaw));
  const kellyUsd = kelly * 1000;
  const logLaunch = valuePred(p);
  const valueLo = Math.pow(10, logLaunch - 0.674 * valueResidSd);
  const valueHi = Math.pow(10, logLaunch + 0.674 * valueResidSd);
  return {
    slug: p.slug, name: p.name, rank: 0, tvl: p.tvl, chg7d: p.chg7d,
    ageDays: p.ageDays, category: p.category, chain, nChains: p.chains.length,
    odds, launch: Math.round(launch), implied,
    valueLo: Math.round(valueLo), valueHi: Math.round(valueHi),
    rankLo: 0, rankHi: 0,
    verdict: netPerHour > FARM_MIN_NET_PER_HOUR ? 'FARM' : 'SKIP',
    netPerHour, net, gross, gas, kelly, kellyUsd,
    farmSteps: [], isWatchlist: watchSet.has(p.slug),
  };
});
// Sort by implied desc, slug asc as deterministic tiebreak; assign ranks.
rows.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
rows.forEach((r, i) => { r.rank = i + 1; });

// ---------- bootstrap rank intervals (40 resamples, fixed seed) ----------
{
  const rng = lcg(20261212);
  const rankSamples = new Map<string, number[]>();
  for (const r of rows) rankSamples.set(r.slug, []);
  for (let b = 0; b < 40; b++) {
    const sample: Comp[] = [];
    for (let i = 0; i < dated.length; i++) sample.push(dated[Math.floor(rng() * dated.length)]);
    const beta = ols(sample, featQuad);
    const pred = (p: Proto) => {
      const u = p.x - MX;
      return beta[0] + beta[1] * u + beta[2] * u * u;
    };
    const scored = boardProtos.map(p => ({
      slug: p.slug, imp: Math.pow(10, pred(p)) * finalOdds(p),
    })).sort((a, b2) => b2.imp - a.imp || (a.slug < b2.slug ? -1 : 1));
    scored.forEach((s, i) => rankSamples.get(s.slug)!.push(i + 1));
  }
  for (const r of rows) {
    const s = [...rankSamples.get(r.slug)!].sort((a, b) => a - b);
    r.rankLo = s[Math.floor(0.25 * (s.length - 1))];
    r.rankHi = s[Math.floor(0.75 * (s.length - 1))];
    // Widen the interval to include the point rank: the bootstrap resamples
    // shift the curve, so neighbouring rows swap and the point rank can sit
    // just outside its own P25-P75. The method page says so.
    r.rankLo = Math.min(r.rankLo, r.rank);
    r.rankHi = Math.max(r.rankHi, r.rank);
  }
}

// ---------- farm steps (concrete, per-row numbers) ----------
function farmSteps(r: Row): string[] {
  const share = (1000 / r.tvl * 100).toFixed(2);
  const airdrop = fmtMoney(r.implied * 0.05 * (1000 / r.tvl) * 0.5);
  const gasTxt = fmtMoney(r.gas);
  const netTxt = (r.net >= 0 ? '+' : '−') + fmtMoney(Math.abs(r.net));
  const cat = r.category ?? 'protocol';
  return [
    `Open ${r.name} on ${r.chain} and connect a fresh wallet holding $1,000 in stablecoins. Keep this farming wallet separate from long-term holdings.`,
    `Deposit the $1,000 into the ${cat} pool at the current TVL of ${fmtUsd(r.tvl)}. The position is about ${share}% of the pool, which sets the airdrop share.`,
    `Do the on-chain actions the protocol tracks: deposit, then repeat a small interaction weekly. Budget ${gasTxt} in gas for 6 transactions on ${r.chain}.`,
    `Hold the position for 30 days. If the token launches, the modelled airdrop share is ${airdrop} after the 50% post-launch haircut.`,
    `Check the position weekly and top up only if the pool TVL falls by more than 20%. Never add funds after a smart-contract alert or an exploit report.`,
    `On launch, claim within the first week, sell half at once and hold the rest for 30 days. The plan nets ${netTxt} after gas and the T-bill cost, or ${r.netPerHour.toFixed(2)} per hour of hands-on time.`,
  ];
}
for (const r of rows) r.farmSteps = farmSteps(r);

// ---------- aggregates for the cover ----------
const farmCount = rows.filter(r => r.verdict === 'FARM').length;
const totalImplied = rows.reduce((s, r) => s + r.implied, 0);
const top1 = rows[0];
const neverRanked = [...noToken].filter(excluded).sort((a, b) => b.tvl - a.tvl)[0];
// The 6 giants (SPEC12 §10, after #9's quarantine box): the six largest
// set-aside protocols by TVL. Computed from the snapshot, not typed.
const giants = [...setAsideProtos].sort((a, b) => b.tvl - a.tvl).slice(0, 6).map(p => ({
  slug: p.slug, name: p.name, tvl: p.tvl, category: p.category, reason: excludeReason(p),
}));
const valueTermsKept = termTests.filter(t => t.kept).length;
const oddsTermsKept = oddsTerms.filter(t => t.kept).length;
const boardChecksum = createHash('sha256')
  .update(JSON.stringify(rows.map(r => [r.slug, r.rank, r.implied])))
  .digest('hex').slice(0, 12);

// ---------- $100K book (from FARM rows, max 2 per category, 8 picks) ----------
// Each pick gets $12,500. Gross scales with the deposit; gas is flat; the
// T-bill cost scales with the deposit. Hands-on time is 2.5 h per pick.
const bookPicks = (() => {
  const picks: { slug: string; name: string; category: string | null; deposit: number; gross: number; net: number; hours: number; netPerHour: number }[] = [];
  const perCat = new Map<string, number>();
  const farmRows = [...rows].filter(r => r.verdict === 'FARM').sort((a, b) => b.netPerHour - a.netPerHour);
  for (const r of farmRows) {
    if (picks.length >= 8) break;
    const cat = r.category ?? '(none)';
    if ((perCat.get(cat) ?? 0) >= 2) continue;
    perCat.set(cat, (perCat.get(cat) ?? 0) + 1);
    const deposit = 12500;
    const gross = r.implied * 0.05 * (deposit / r.tvl);
    const net = gross * 0.5 - r.gas - deposit * 0.04 * 30 / 365;
    picks.push({ slug: r.slug, name: r.name, category: r.category, deposit, gross, net, hours: 2.5, netPerHour: net / 2.5 });
  }
  return picks;
})();
const book = {
  picks: bookPicks,
  totalDeposit: bookPicks.reduce((s, p) => s + p.deposit, 0),
  totalNet: bookPicks.reduce((s, p) => s + p.net, 0),
  totalHours: bookPicks.reduce((s, p) => s + p.hours, 0),
  netPerHour: bookPicks.reduce((s, p) => s + p.net, 0) / Math.max(1, bookPicks.reduce((s, p) => s + p.hours, 0)),
};
// ---------- full FARM book (every FARM row at $1,000, with a summary strip) ----------
const farmBookRows = rows.filter(r => r.verdict === 'FARM').map(r => ({
  slug: r.slug, name: r.name, capital: 1000, expected: r.gross, net: r.net, hours: 2.5, netPerHour: r.netPerHour,
}));
const farmBook = {
  rows: farmBookRows,
  totalCapital: farmBookRows.reduce((s, r) => s + r.capital, 0),
  totalExpected: farmBookRows.reduce((s, r) => s + r.expected, 0),
  totalNet: farmBookRows.reduce((s, r) => s + r.net, 0),
  totalHours: farmBookRows.reduce((s, r) => s + r.hours, 0),
  netPerHour: farmBookRows.reduce((s, r) => s + r.net, 0) / Math.max(1, farmBookRows.reduce((s, r) => s + r.hours, 0)),
};

// ---------- audit split cards (value miss + odds AUC/Brier per direction) ----------
const auditSplits = [
  { label: 'Fold A forward', nTrain: dated.filter(foldA).length, nTest: dated.filter(r => !foldA(r)).length, miss: valA.fwd, auc: oddsValA.fwd.auc, brier: oddsValA.fwd.brier },
  { label: 'Fold A reverse', nTrain: dated.filter(r => !foldA(r)).length, nTest: dated.filter(foldA).length, miss: valA.rev, auc: oddsValA.rev.auc, brier: oddsValA.rev.brier },
  { label: 'Fold B forward', nTrain: dated.filter(foldB).length, nTest: dated.filter(r => !foldB(r)).length, miss: valB.fwd, auc: oddsValB.fwd.auc, brier: oddsValB.fwd.brier },
  { label: 'Fold B reverse', nTrain: dated.filter(r => !foldB(r)).length, nTest: dated.filter(foldB).length, miss: valB.rev, auc: oddsValB.rev.auc, brier: oddsValB.rev.brier },
];
// Growth-term validation, measured in exp/exp12.mjs (ensemble = quad + peer12
// log-average; growth = change_7d/100 clipped [-0.5, 0.5] in the quad part).
// Result: REJECTED — fold A got worse, fold B tied, paired bootstrap CI contains 0.
const growthValidation = {
  adopted: false,
  ensembleA: 2.84, ensembleGrowthA: 2.90,
  ensembleB: 3.45, ensembleGrowthB: 3.44,
  ensembleLoo: 3.00, ensembleGrowthLoo: 2.82,
  bootMedianDiff: 0.040, bootCiLo: -0.049, bootCiHi: 0.072, pGrowthBetter: 0.127,
};

// ---------- output ----------
function copyDir(src: string, dst: string) {
  mkdirSync(dst, { recursive: true });
  for (const f of readdirSync(src)) {
    const s = join(src, f);
    const d = join(dst, f);
    if (statSync(s).isDirectory()) copyDir(s, d);
    else copyFileSync(s, d);
  }
}
mkdirSync(outDir, { recursive: true });
const boardJson = { rows: rows.map(r => ({ ...r, implied_value_usd: r.implied, farm_steps: r.farmSteps })) };
writeFileSync(join(outDir, 'board.json'), JSON.stringify(boardJson, null, 2) + '\n');
const meta = {
  competition: 'token-radar-01',
  round: 'radar-12',
  asOf: '2026-11-14',
  nProtocols: protos.length,
  nComps: comps.length,
  nDated: dated.length,
  nRows: rows.length,
  nTokenRecorded: tokenRecorded,
  nSetAside: setAside,
  watchlistTotal: watchlist.length,
  watchlistCovered: rows.filter(r => r.isWatchlist).length,
  missA: { fwd: valA.fwd, rev: valA.rev, mean: valA.mean, pooled: valA.pooled },
  missB: { fwd: valB.fwd, rev: valB.rev, mean: valB.mean, pooled: valB.pooled },
  loo: valLoo,
  boardLikeLoo,
  cross128,
  honesty: { p2575: honest.p2575, p1090: honest.p1090 },
  auc: { a: (oddsValA.fwd.auc + oddsValA.rev.auc) / 2, b: (oddsValB.fwd.auc + oddsValB.rev.auc) / 2 },
  brier: { a: (oddsValA.fwd.brier + oddsValA.rev.brier) / 2, b: (oddsValB.fwd.brier + oddsValB.rev.brier) / 2 },
  valueTerms: termTests.map(t => ({ name: t.name, kept: t.kept, aMean: t.aMean, bMean: t.bMean })),
  valueTermsKept,
  oddsTerms: oddsTerms.map(t => ({ name: t.name, kept: t.kept })),
  oddsTermsKept,
  stackW: STACK_W,
  farmCount,
  totalImplied,
  top1: { slug: top1.slug, name: top1.name, implied: top1.implied },
  neverRanked: { slug: neverRanked.slug, name: neverRanked.name, tvl: neverRanked.tvl },
  giants,
  checksum: boardChecksum,
  valueBeta, valueMx: MX, valueResidSd, valueR2: r2,
  coefSE, catEffects, calibration, auditSplits, looTable, growthValidation,
  book: { totalDeposit: book.totalDeposit, totalNet: book.totalNet, totalHours: book.totalHours, netPerHour: book.netPerHour },
  farmBook: { totalCapital: farmBook.totalCapital, totalExpected: farmBook.totalExpected, totalNet: farmBook.totalNet, totalHours: farmBook.totalHours, netPerHour: farmBook.netPerHour },
  gas: GAS,
};
const payload = {
  meta,
  rows: rows.map(r => ({
    slug: r.slug, name: r.name, rank: r.rank, tvl: r.tvl, chg7d: r.chg7d,
    ageDays: r.ageDays, category: r.category, chain: r.chain, nChains: r.nChains,
    odds: r.odds, launch: r.launch, implied: r.implied,
    valueLo: r.valueLo, valueHi: r.valueHi, rankLo: r.rankLo, rankHi: r.rankHi,
    verdict: r.verdict, netPerHour: r.netPerHour, net: r.net, gross: r.gross, gas: r.gas,
    kelly: r.kelly, kellyUsd: r.kellyUsd,
    farmSteps: r.farmSteps, isWatchlist: r.isWatchlist,
  })),
  // Minimal fields for the browser refit control: only what the refit needs.
  comps: comps.map(c => ({
    slug: c.slug, tvl: c.tvl, mcap: c.mcap,
    category: c.category, listedAt: c.listedAt, chg7d: c.chg7d,
  })),
  watchlist,
  book,
  farmBook,
  trades: protos.filter(p => p.hasToken).map(p => ({ slug: p.slug, name: p.name, tvl: p.tvl, category: p.category })),
  setaside: setAsideProtos.map(p => ({ slug: p.slug, name: p.name, tvl: p.tvl, category: p.category, reason: excludeReason(p) })),
};
writeFileSync(join(outDir, 'data.js'), 'window.TOKEN_RADAR = ' + JSON.stringify(payload) + ';\n');
// Dashboard + screenshots.
const dashSrc = join(HERE, 'dashboard');
if (existsSync(dashSrc)) copyDir(dashSrc, join(outDir, 'dashboard'));
const shotsSrc = join(HERE, 'screenshots');
let shotsCopied = 0;
if (existsSync(shotsSrc)) {
  const files = readdirSync(shotsSrc).filter(f => /\.(png|jpe?g)$/i.test(f));
  if (files.length) {
    copyDir(shotsSrc, join(outDir, 'screenshots'));
    shotsCopied = files.length;
  }
}
// Dossier via the vendor library. Relative import ONLY (./vendor/makefun-board.ts):
// the radar-10 round-4 rejection was an absolute path here, which does not
// exist in the grader's fresh container.
let dossierBuilt = false;
if (shotsCopied >= 3) {
  const mod: any = await import('./vendor/makefun-board.ts');
  const out = await mod.buildDossier(outDir, { text_max_bytes: 65536 });
  // buildDossier returns the dossier bytes (a Uint8Array), not a string:
  // write them raw. JSON.stringify on a byte array would explode each byte
  // into a {"0": 123, ...} object.
  writeFileSync(join(outDir, 'dossier.json'), out);
  dossierBuilt = true;
} else {
  console.log(`WARN: only ${shotsCopied} screenshot(s) in ${shotsSrc}; dossier.json skipped (take screenshots first, then re-run).`);
}

// ---------- summary ----------
console.log('radar-12 done');
console.log(`rows=${rows.length} ledger=${rows.length}+${tokenRecorded}+${setAside}=${protos.length} watchlist=${meta.watchlistCovered}/${watchlist.length}`);
console.log(`value: dated n=${dated.length} beta=[${valueBeta.map(v => v.toFixed(3)).join(', ')}] R2=${r2.toFixed(3)} residSd=${valueResidSd.toFixed(3)}`);
console.log(`miss A ${valA.fwd.toFixed(2)}/${valA.rev.toFixed(2)} mean ${valA.mean.toFixed(2)} pooled ${valA.pooled.toFixed(2)} | B ${valB.fwd.toFixed(2)}/${valB.rev.toFixed(2)} mean ${valB.mean.toFixed(2)} pooled ${valB.pooled.toFixed(2)} | LOO ${valLoo.toFixed(2)} | board-like LOO ${boardLikeLoo.toFixed(2)} | cross-128 ${cross128.toFixed(2)}`);
console.log(`honesty P25-75 ${(honest.p2575 * 100).toFixed(0)}% P10-90 ${(honest.p1090 * 100).toFixed(0)}%`);
console.log(`odds: stackW=${STACK_W} AUC ${meta.auc.a.toFixed(3)}/${meta.auc.b.toFixed(3)} Brier ${meta.brier.a.toFixed(3)}/${meta.brier.b.toFixed(3)} terms ${oddsTermsKept}/${NFEAT}`);
console.log(`value terms ${valueTermsKept}/${termTests.length}: ${termTests.map(t => t.name + (t.kept ? '✓' : '✗')).join(' ')}`);
console.log(`FARM ${farmCount}/${rows.length} | #1 ${top1.name} ${fmtUsd(top1.implied)} | total implied ${fmtUsd(totalImplied)} | book $${book.totalNet.toFixed(2)} net / $${book.netPerHour.toFixed(2)}/h | checksum ${boardChecksum} | dossier ${dossierBuilt ? 'built' : 'skipped'}`);
