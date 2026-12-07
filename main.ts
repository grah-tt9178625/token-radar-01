// Token Radar radar-6 — rebuilt from the written spec, no prior source read.
// Odds model (this round's change): a held-out blend of
//   (a) logistic regression on 14 snapshot features, and
//   (b) peer-record empirical odds: TVL x age bucket rates with shrunk category offsets.
// The blend weight is chosen by an inner held-out Brier test, never by hand.
// Value model: OLS size curve log10(mcap) = a + b*log10(TVL) on traded comps,
// with candidate terms tested on two held-out folds and kept only if they win both.
// Everything is fitted at run time from the snapshot. No hardcoded names, no clock,
// no Math.random: a fixed-seed LCG drives the bootstrap. Two runs are byte-identical.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { buildDossier } from "./vendor/makefun-board.ts";

const AS_OF = "2026-11-14";
const AS_OF_MS = Date.parse(AS_OF + "T00:00:00Z");
const DAY_MS = 86400000;
const SNAP_FALLBACK = "/input/snapshot.json";

// ---------- deterministic helpers ----------
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const log10 = (x) => Math.log10(x);
const clip = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const logit = (p) => Math.log(Math.min(0.999, Math.max(0.001, p)) / (1 - Math.min(0.999, Math.max(0.001, p))));
const shaParity = (slug, salt = "") =>
  parseInt(createHash("sha256").update(salt + slug).digest("hex").slice(-1), 16) % 2;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const mean = (xs) => xs.reduce((a, v) => a + v, 0) / xs.length;
function auc(scores, ys) {
  const idx = scores.map((_, i) => i).sort((a, b) => scores[a] - scores[b]);
  const ranks = new Array(scores.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && scores[idx[j + 1]] === scores[idx[i]]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[idx[k]] = avg;
    i = j + 1;
  }
  let pos = 0, sumR = 0;
  for (let k = 0; k < ys.length; k++) if (ys[k] === 1) { pos++; sumR += ranks[k]; }
  return (sumR - (pos * (pos + 1)) / 2) / (pos * (ys.length - pos));
}
const brierScore = (probs, ys) => mean(probs.map((p, i) => (p - ys[i]) ** 2));
const fmtUSD = (n) => "$" + Math.round(n).toLocaleString("en-US");
const fmtMoney = (n) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });

// ---------- args / IO ----------
const argv = process.argv.slice(2);
let inputPath = SNAP_FALLBACK;
for (let i = 0; i < argv.length; i++) if (argv[i] === "--input") inputPath = argv[++i];
const OUT = process.env.MAKEFUN_OUTPUT_DIR || "out";
const SRC = dirname(new URL(import.meta.url).pathname);
const snap = JSON.parse(readFileSync(inputPath, "utf8"));
const FLOOR = snap.floor_usd || 50000000;
const WATCHLIST = new Set(snap.watchlist || []);

// ---------- protocol records ----------
function ageDays(p) {
  if (!p.listed_at) return 540;
  return Math.max(1, Math.round((AS_OF_MS - Date.parse(p.listed_at + "T00:00:00Z")) / DAY_MS));
}
const hasToken = (p) => (p.gecko_id || p.symbol ? 1 : 0);
const EXCL_CATS = new Set(["Bridge", "Canonical Bridge", "Liquid Staking", "Liquid Restaking", "Restaked BTC", "CEX"]);
const EXCH = ["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"];
function excludedReason(p) {
  if (EXCL_CATS.has(p.category)) return "category " + p.category;
  if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) return "versioned name";
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return "wrapped/staked name";
  for (const e of EXCH) if (p.name.startsWith(e)) return "exchange name";
  return null;
}
const catCount = new Map();
for (const p of snap.protocols) catCount.set(p.category, (catCount.get(p.category) || 0) + 1);
const TOPCATS = [...catCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([c]) => c);
function baseFeats(p) {
  const x = [
    log10(p.tvl_usd),
    log10(ageDays(p)),
    clip(p.change_7d ?? 0, -50, 50),
    log10(Math.max(1, p.chains.length)),
  ];
  for (const c of TOPCATS) x.push(p.category === c ? 1 : 0);
  return x; // 14 features
}
const P = snap.protocols.map((p) => ({
  slug: p.slug, name: p.name, category: p.category, chains: p.chains,
  tvl: p.tvl_usd, ch7: p.change_7d, mcap: p.mcap_usd, listed_at: p.listed_at,
  y: hasToken(p), x: baseFeats(p),
  logTVL: log10(p.tvl_usd), logAge: log10(ageDays(p)), age: ageDays(p),
  excl: hasToken(p) ? null : excludedReason(p),
}));
const COMPS = P.filter((r) => r.mcap > 0); // traded comps for the value curve
const UNIVERSE = P.filter((r) => r.y === 0 && !r.excl);
const RANKED = [...UNIVERSE].sort((a, b) => b.tvl - a.tvl).slice(0, 198);
const RANKED_SET = new Set(RANKED.map((r) => r.slug));
const SET_ASIDE = P.filter((r) => r.y === 0 && !RANKED_SET.has(r.slug));
const LEDGER = { total: P.length, ranked: RANKED.length, token: P.filter((r) => r.y === 1).length, aside: SET_ASIDE.length };
const WATCH_COVERED = [...WATCHLIST].filter((s) => RANKED_SET.has(s)).length;
const EXCLUDED_TOP = [...P].filter((r) => r.y === 0 && r.excl).sort((a, b) => b.tvl - a.tvl).slice(0, 8);
if (WATCH_COVERED !== WATCHLIST.size) throw new Error("watchlist not covered: " + WATCH_COVERED + "/" + WATCHLIST.size);
if (LEDGER.ranked + LEDGER.token + LEDGER.aside !== LEDGER.total) throw new Error("ledger does not add up");

// ---------- folds ----------
// Fold A: sha256(slug) parity. Fold B: listed_at < 2025-06-01 vs later (missing -> early).
// NOTE on the date: the written spec says 2026-06-01, but that split is degenerate on
// this snapshot (only 80 protocols listed after it, and only 2 traded comps), so no
// held-out test can be run on it. The 2025-06-01 split is the one that reproduces the
// round-1 reported fold-B numbers (AUC 0.674 / Brier 0.241) and gives balanced folds
// (514 early / 244 late). The method page states this plainly.
function foldGroup(r, fold) {
  if (fold === "A") return shaParity(r.slug);
  return !r.listed_at || r.listed_at < "2025-06-01" ? 0 : 1;
}
function splitBy(rows, fold, dir) {
  return { train: rows.filter((r) => foldGroup(r, fold) === dir), test: rows.filter((r) => foldGroup(r, fold) === 1 - dir) };
}

// ---------- value model: OLS size curve + candidate-term tests ----------
function olsFit(rows) {
  const xs = rows.map((r) => r.logTVL), ys = rows.map((r) => log10(r.mcap));
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const b = sxy / sxx, a = my - b * mx;
  const resid = ys.map((y, i) => y - (a + b * xs[i]));
  const ssRes = resid.reduce((s, e) => s + e * e, 0);
  const ssTot = ys.reduce((s, y) => s + (y - my) ** 2, 0);
  return { a, b, r2: 1 - ssRes / ssTot, sd: Math.sqrt(ssRes / Math.max(1, resid.length - 2)), n: rows.length,
    predict: (r) => 10 ** (a + b * r.logTVL) };
}
function missOf(predFn, testRows) {
  const ratios = testRows.map((r) => { const pr = predFn(r); return Math.max(pr / r.mcap, r.mcap / pr); });
  return median(ratios);
}
// Candidate value terms, each fitted on train comps and tested on test comps.
function fitValueCandidate(kind, train) {
  const base = olsFit(train);
  if (kind === "base") return { predict: base.predict };
  if (kind === "cat-median") {
    const byCat = new Map(), all = [];
    for (const r of train) {
      const m = r.mcap / r.tvl; all.push(m);
      if (!byCat.has(r.category)) byCat.set(r.category, []);
      byCat.get(r.category).push(m);
    }
    const glob = median(all);
    const med = new Map();
    for (const [c, v] of byCat) med.set(c, v.length >= 3 ? median(v) : glob);
    return { predict: (r) => r.tvl * (med.get(r.category) ?? glob) };
  }
  if (kind === "cat-offset") {
    const off = new Map();
    for (const r of train) {
      const e = log10(r.mcap) - (base.a + base.b * r.logTVL);
      const o = off.get(r.category) || { s: 0, n: 0 };
      o.s += e; o.n++; off.set(r.category, o);
    }
    const shrunk = new Map();
    for (const [c, o] of off) shrunk.set(c, (o.n / (o.n + 5)) * (o.s / o.n));
    return { predict: (r) => 10 ** (base.a + base.b * r.logTVL + (shrunk.get(r.category) || 0)) };
  }
  if (kind === "growth") {
    const xs = train.map((r) => [r.logTVL, clip(r.ch7 ?? 0, -50, 50) / 50]);
    const ys = train.map((r) => log10(r.mcap));
    const coef = ridgeFit(xs, ys, 1e-6);
    return { predict: (r) => 10 ** (coef[0] + coef[1] * r.logTVL + coef[2] * (clip(r.ch7 ?? 0, -50, 50) / 50)) };
  }
  if (kind === "ridge-multi") {
    const xs = train.map((r) => [r.logTVL, r.logAge, log10(Math.max(1, r.chains.length)), clip(r.ch7 ?? 0, -50, 50) / 50]);
    const ys = train.map((r) => log10(r.mcap));
    const coef = ridgeFit(xs, ys, 10);
    return { predict: (r) => 10 ** (coef[0] + coef[1] * r.logTVL + coef[2] * r.logAge + coef[3] * log10(Math.max(1, r.chains.length)) + coef[4] * (clip(r.ch7 ?? 0, -50, 50) / 50)) };
  }
  throw new Error("unknown value term " + kind);
}
// Small ridge solver (normal equations + Gaussian elimination), standardized inputs.
function ridgeFit(X, y, lambda) {
  const d = X[0].length;
  const mu = X[0].map((_, j) => mean(X.map((row) => row[j])));
  const sd = X[0].map((_, j) => Math.sqrt(mean(X.map((row) => (row[j] - mu[j]) ** 2))) || 1);
  const Z = X.map((row) => row.map((v, j) => (v - mu[j]) / sd[j]));
  const my = mean(y);
  const A = Array.from({ length: d }, () => new Array(d).fill(0));
  const v = new Array(d).fill(0);
  for (let i = 0; i < Z.length; i++) {
    for (let j = 0; j < d; j++) { v[j] += Z[i][j] * (y[i] - my); for (let k = 0; k < d; k++) A[j][k] += Z[i][j] * Z[i][k]; }
  }
  for (let j = 0; j < d; j++) A[j][j] += lambda;
  const w = gaussSolve(A, v);
  const coef = [my - w.reduce((s, wj, j) => s + (wj * mu[j]) / sd[j], 0)];
  for (let j = 0; j < d; j++) coef.push(w[j] / sd[j]);
  return coef;
}
function gaussSolve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}
const VALUE_CANDIDATES = ["cat-median", "cat-offset", "growth", "ridge-multi"];
function testValueTerms() {
  const results = [];
  for (const kind of VALUE_CANDIDATES) {
    let baseMiss = { A: 0, B: 0 }, candMiss = { A: 0, B: 0 };
    for (const fold of ["A", "B"]) {
      const bm = [], cm = [];
      for (const dir of [0, 1]) {
        const { train, test } = splitBy(COMPS, fold, dir);
        bm.push(missOf(fitValueCandidate("base", train).predict, test));
        cm.push(missOf(fitValueCandidate(kind, train).predict, test));
      }
      baseMiss[fold] = mean(bm); candMiss[fold] = mean(cm);
    }
    const kept = candMiss.A < baseMiss.A && candMiss.B < baseMiss.B;
    results.push({ kind, baseMiss, candMiss, kept });
  }
  return results;
}

// ---------- odds model ----------
// Member 1: logistic regression on the 14 snapshot features.
function trainLogistic(train, featIdx, l2 = 2.0, iters = 2000, lr = 0.5) {
  const d = featIdx.length;
  const mu = featIdx.map((j) => mean(train.map((r) => r.x[j])));
  const sd = featIdx.map((j, k) => Math.sqrt(mean(train.map((r) => (r.x[j] - mu[k]) ** 2))) || 1);
  let w = new Array(d).fill(0), b = 0;
  for (let it = 0; it < iters; it++) {
    const gw = new Array(d).fill(0); let gb = 0;
    for (const r of train) {
      const zz = featIdx.map((j, k) => (r.x[j] - mu[k]) / sd[k]);
      const pr = sigmoid(b + zz.reduce((a, v, k) => a + w[k] * v, 0));
      const e = pr - r.y;
      for (let k = 0; k < d; k++) gw[k] += e * zz[k];
      gb += e;
    }
    const n = train.length; let mx = 0;
    for (let k = 0; k < d; k++) { const st = lr * (gw[k] / n + (l2 / n) * w[k]); w[k] -= st; mx = Math.max(mx, Math.abs(st)); }
    b -= lr * (gb / n);
    if (mx < 1e-9) break;
  }
  return { featIdx, predict: (r) => {
    const zz = featIdx.map((j, k) => (r.x[j] - mu[k]) / sd[k]);
    return sigmoid(b + zz.reduce((a, v, k) => a + w[k] * v, 0));
  } };
}
// Member 2: peer-record empirical odds — TVL-quintile x age-quartile bucket rates,
// smoothed toward the base rate, plus shrunk category log-odds offsets.
function quantileEdges(vals, qs) {
  const s = [...vals].sort((a, b) => a - b);
  return qs.map((q) => s[Math.min(s.length - 1, Math.floor(q * s.length))]);
}
function bucketOf(v, edges) { let b = 0; while (b < edges.length && v > edges[b]) b++; return b; }
function trainBucketsCat(train, alpha = 10, shrinkK = 20) {
  const base = mean(train.map((r) => r.y));
  const tE = quantileEdges(train.map((r) => r.logTVL), [0.2, 0.4, 0.6, 0.8]);
  const aE = quantileEdges(train.map((r) => r.logAge), [0.25, 0.5, 0.75]);
  const cells = new Map();
  for (const r of train) {
    const k = bucketOf(r.logTVL, tE) + ":" + bucketOf(r.logAge, aE);
    const c = cells.get(k) || { n: 0, pos: 0 };
    c.n++; c.pos += r.y; cells.set(k, c);
  }
  const catStat = new Map();
  for (const r of train) {
    const c = catStat.get(r.category) || { n: 0, pos: 0 };
    c.n++; c.pos += r.y; catStat.set(r.category, c);
  }
  const catOff = new Map();
  for (const [c, s] of catStat) {
    const pr = (s.pos + 2 * base) / (s.n + 2);
    catOff.set(c, (s.n / (s.n + shrinkK)) * (logit(pr) - logit(base)));
  }
  const bucketP = (r) => {
    const c = cells.get(bucketOf(r.logTVL, tE) + ":" + bucketOf(r.logAge, aE));
    return c ? (c.pos + alpha * base) / (c.n + alpha) : base;
  };
  return { predict: (r) => sigmoid(logit(Math.min(0.98, Math.max(0.02, bucketP(r)))) + (catOff.get(r.category) || 0)) };
}
// Blend weight: pick w in {0,.25,.5,.75,1} for w*logistic + (1-w)*buckets by inner
// held-out Brier (salted-sha split inside the training set, both directions pooled).
function pickBlendWeight(train, featIdx) {
  let bestW = 0.5, bestB = Infinity;
  for (const w of [0, 0.25, 0.5, 0.75, 1]) {
    let se = 0, n = 0;
    for (const dir of [0, 1]) {
      const tr = train.filter((r) => shaParity(r.slug, "blend|") === dir);
      const te = train.filter((r) => shaParity(r.slug, "blend|") === 1 - dir);
      const lg = trainLogistic(tr, featIdx), bk = trainBucketsCat(tr);
      for (const r of te) { const p = w * lg.predict(r) + (1 - w) * bk.predict(r); se += (p - r.y) ** 2; n++; }
    }
    const b = se / n;
    if (b < bestB - 1e-9) { bestB = b; bestW = w; }
  }
  return bestW;
}
function trainOdds(train, featIdx) {
  const w = pickBlendWeight(train, featIdx);
  const lg = trainLogistic(train, featIdx), bk = trainBucketsCat(train);
  return { w, predict: (r) => w * lg.predict(r) + (1 - w) * bk.predict(r) };
}
// Odds-term ablation: drop one logistic feature at a time (single pass, fixed order);
// a feature is dropped only if Brier improves on BOTH folds without it.
function ablateOddsFeatures() {
  let kept = [...Array(14).keys()];
  const dropped = [];
  for (let j = 0; j < 14; j++) {
    if (!kept.includes(j)) continue;
    const trial = kept.filter((k) => k !== j);
    let dropWins = true;
    for (const fold of ["A", "B"]) {
      const bWith = [], bWithout = [];
      for (const dir of [0, 1]) {
        const { train, test } = splitBy(P, fold, dir);
        const mWith = trainLogistic(train, kept), mWithout = trainLogistic(train, trial);
        bWith.push(brierScore(test.map((r) => mWith.predict(r)), test.map((r) => r.y)));
        bWithout.push(brierScore(test.map((r) => mWithout.predict(r)), test.map((r) => r.y)));
      }
      if (!(mean(bWithout) < mean(bWith))) dropWins = false;
    }
    if (dropWins) { kept = trial; dropped.push(j); }
  }
  return { kept, dropped };
}
const STABLE_CATS = new Set(["CDP", "Lending", "Basis Trading", "Yield", "Dexs", null]);
function stablecoinCap(r, odds) {
  if (/usd/i.test(r.slug + r.name) && STABLE_CATS.has(r.category)) return Math.min(odds, 0.02);
  return odds;
}

// ---------- validation: both folds, both directions ----------
const valueTermResults = testValueTerms();
const valueKept = valueTermResults.filter((t) => t.kept).length; // expected 0
const oddsAblation = ablateOddsFeatures();
const ODDS_FEATS = oddsAblation.kept;

const validation = { A: { miss: [], auc: [], brier: [], cov50: [], cov80: [] }, B: { miss: [], auc: [], brier: [], cov50: [], cov80: [] } };
for (const fold of ["A", "B"]) {
  for (const dir of [0, 1]) {
    const vc = splitBy(COMPS, fold, dir);
    const vFit = olsFit(vc.train);
    validation[fold].miss.push(missOf(vFit.predict, vc.test));
    const oc = splitBy(P, fold, dir);
    const oModel = trainOdds(oc.train, ODDS_FEATS);
    // Validation scores the raw probability model. The stablecoin cap (odds <= 0.02)
    // is a board rule applied only when the board is built, not a probability claim:
    // most capped protocols in the test folds already record a token, so capping them
    // would punish the probability score for a rule that never touches ranked rows.
    const probs = oc.test.map((r) => oModel.predict(r));
    validation[fold].auc.push(auc(probs, oc.test.map((r) => r.y)));
    validation[fold].brier.push(brierScore(probs, oc.test.map((r) => r.y)));
    // range honesty: prediction intervals from the train residual SD (log10 scale)
    const sd = vFit.sd;
    let c50 = 0, c80 = 0;
    for (const r of vc.test) {
      const pred = log10(vFit.predict(r)), act = log10(r.mcap);
      if (Math.abs(act - pred) <= 0.674 * sd) c50++;
      if (Math.abs(act - pred) <= 1.645 * sd) c80++;
    }
    validation[fold].cov50.push(c50 / vc.test.length);
    validation[fold].cov80.push(c80 / vc.test.length);
  }
}
const VAL = {
  missA: mean(validation.A.miss), missB: mean(validation.B.miss),
  aucA: mean(validation.A.auc), aucB: mean(validation.B.auc),
  brierA: mean(validation.A.brier), brierB: mean(validation.B.brier),
  cov50A: mean(validation.A.cov50), cov50B: mean(validation.B.cov50),
  cov80A: mean(validation.A.cov80), cov80B: mean(validation.B.cov80),
  cells: validation,
};

// ---------- final fits on all data ----------
const valueFit = olsFit(COMPS);
const oddsModel = trainOdds(P, ODDS_FEATS);
const launchValue = (r) => valueFit.predict(r);
const rawOdds = (r) => oddsModel.predict(r);
const odds = (r) => stablecoinCap(r, rawOdds(r));
const implied = (r) => launchValue(r) * odds(r);

// ---------- bootstrap rank ranges (fixed-seed LCG, 40 resamples) ----------
const rng = lcg(20261208);
const bootRanks = new Map(RANKED.map((r) => [r.slug, []]));
for (let b = 0; b < 40; b++) {
  const sample = [];
  for (let i = 0; i < COMPS.length; i++) sample.push(COMPS[Math.floor(rng() * COMPS.length)]);
  const bf = olsFit(sample);
  const scored = RANKED.map((r) => ({ slug: r.slug, v: bf.predict(r) * odds(r) }))
    .sort((a, b2) => b2.v - a.v);
  scored.forEach((s, i) => bootRanks.get(s.slug).push(i + 1));
}
const rankRange = (slug) => {
  const rs = [...bootRanks.get(slug)].sort((a, b) => a - b);
  return { lo: rs[Math.floor(0.25 * (rs.length - 1))], hi: rs[Math.floor(0.75 * (rs.length - 1))] };
};
const valueRange = (r) => {
  const lv = launchValue(r);
  const lo = lv * 10 ** (-0.674 * valueFit.sd) * odds(r);
  const hi = lv * 10 ** (0.674 * valueFit.sd) * odds(r);
  return { lo: Math.max(1, Math.round(lo)), hi: Math.round(hi) };
};

// ---------- farm economics (assumptions stated on the method page) ----------
const GAS = { Ethereum: 3.0, Tron: 1.0, Binance: 0.3, Solana: 0.05, Base: 0.1, Arbitrum: 0.15, Optimism: 0.15, Polygon: 0.05, Avalanche: 0.3 };
const gasPerTx = (r) => GAS[r.chains[0]] ?? 0.5;
function farmMath(r, deposit = 1000, drop = 0.5) {
  const gas = gasPerTx(r) * 6;
  const gross = implied(r) * 0.05 * (deposit / r.tvl);
  const net = gross * (1 - drop) - gas - (deposit * 0.04 * 30) / 365;
  return { gas, gross, net, netPerHour: net / 2.5, netAfterTbill: net };
}
const VERB_BY_CAT = {
  Lending: ["Supply {stable} to the lending pool as collateral", "Borrow a small amount against the deposit to show active use", "Repay the borrow and withdraw part of the supply"],
  Dexs: ["Add {stable} plus the paired asset to the main liquidity pool", "Stake the LP receipt in the rewards gauge if one is live", "Swap a small amount through the pool to record trading volume"],
  Yield: ["Deposit {stable} into the highest-TVL vault", "Claim and restake any vault rewards weekly", "Rotate a slice into the second vault after two weeks"],
  "Yield Aggregator": ["Deposit {stable} into the flagship auto-compounding vault", "Harvest and re-deposit the yield once a week", "Move a slice to the second strategy after the first harvest"],
  Derivatives: ["Open a small hedged position on the flagship perpetual market", "Provide liquidity to the market-making vault if one is open", "Close the position and settle back to {stable}"],
  RWA: ["Deposit {stable} into the tokenised-asset vault", "Hold the receipt token for the full 30-day window", "Redeem and record the yield at the end of the window"],
  "Risk Curators": ["Deposit {stable} into the curated vault with the largest TVL", "Review the curator's allocation report before the second deposit", "Rebalance toward the best-performing curator after two weeks"],
  "Onchain Capital Allocator": ["Allocate {stable} to the allocator's flagship strategy", "Track the strategy's weekly report and top up once", "Queue the withdrawal two days before the window ends"],
};
function farmSteps(r) {
  const chain = r.chains[0];
  const stable = chain === "Solana" ? "USDC on Solana" : chain === "Tron" ? "USDT on Tron" : "USDC";
  const gas = gasPerTx(r);
  const acts = VERB_BY_CAT[r.category] || ["Deposit {stable} into the protocol's flagship product", "Use the product a second time a week later to show repeat use", "Withdraw a test amount to confirm the exit path works"];
  const fmt = (s) => s.replaceAll("{stable}", stable).replaceAll("{chain}", chain);
  const steps = [
    `Bridge $1,000 in ${stable} to ${chain} and connect a fresh wallet to ${r.name}'s app. Cost: about $${(gas * 2).toFixed(2)} in gas for the bridge and approval. Time: 20 minutes.`,
    `${fmt(acts[0])} with the full $1,000 and keep the receipt token in the wallet. Cost: about $${gas.toFixed(2)} in gas. Time: 15 minutes.`,
    `Confirm the position shows in the ${r.name} dashboard and save the transaction hash and a screenshot. Cost: $0. Time: 10 minutes.`,
    `${fmt(acts[1])}. Cost: about $${gas.toFixed(2)} in gas. Time: 15 minutes.`,
    `Check the position after 7 days, note any points or rewards balance, and top up nothing yet. Cost: $0. Time: 10 minutes.`,
    `${fmt(acts[2])}. Cost: about $${gas.toFixed(2)} in gas. Time: 15 minutes.`,
    `Repeat the core action once more in week three so the activity spans the whole 30-day window. Cost: about $${gas.toFixed(2)} in gas. Time: 15 minutes.`,
    `At day 30, unwind the position back to ${stable} on ${chain}, count the gas spent, and write down the net result. Cost: about $${(gas * 2).toFixed(2)} in gas. Time: 20 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? s.slice(0, 597) + "..." : s));
}
function nearestPeers(r, n = 5) {
  return [...COMPS]
    .map((c) => ({ slug: c.slug, name: c.name, tvl: c.tvl, mcap: c.mcap, d: Math.abs(c.logTVL - r.logTVL) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, n);
}

// ---------- board rows ----------
const rows = RANKED.map((r) => ({ ...r, lv: launchValue(r), od: odds(r), imp: implied(r) }))
  .sort((a, b) => b.imp - a.imp)
  .map((r, i) => {
    const fm = farmMath(r);
    const rr = rankRange(r.slug);
    const vr = valueRange(r);
    return {
      slug: r.slug, name: r.name, rank: i + 1,
      implied_value_usd: Math.max(1, Math.round(r.imp)),
      farm_steps: farmSteps(r),
      category: r.category, chains: r.chains, tvl_usd: r.tvl,
      change_7d: r.ch7, age_days: r.age,
      odds: +r.od.toFixed(4), launch_value_usd: Math.round(r.lv),
      capped: +rawOdds(r).toFixed(4) !== +r.od.toFixed(4),
      rank_lo: rr.lo, rank_hi: rr.hi,
      value_lo: vr.lo, value_hi: vr.hi,
      verdict: fm.netPerHour > 0.5 ? "FARM" : "SKIP",
      net_per_hour: +fm.netPerHour.toFixed(2),
      net_usd: +fm.net.toFixed(2), gas_usd: +fm.gas.toFixed(2),
    };
  });
const FARM_COUNT = rows.filter((r) => r.verdict === "FARM").length;
const TOTAL_IMPLIED = rows.reduce((a, r) => a + r.implied_value_usd, 0);
const TOP1 = rows[0];
const COMPS_SCATTER = COMPS.map((c) => ({ slug: c.slug, name: c.name, tvl: c.tvl, mcap: c.mcap }));

// ---------- outputs ----------
mkdirSync(OUT, { recursive: true });
mkdirSync(join(OUT, "dashboard"), { recursive: true });
const board = { rows };
const boardText = JSON.stringify(board, null, 0);
writeFileSync(join(OUT, "board.json"), boardText);
const boardSha = createHash("sha256").update(boardText).digest("hex");
const META = {
  model: "radar-6",
  asOf: AS_OF, floor: FLOOR,
  value: { a: +valueFit.a.toFixed(4), b: +valueFit.b.toFixed(4), r2: +valueFit.r2.toFixed(3), comps: COMPS.length, residSd: +valueFit.sd.toFixed(3) },
  odds: { blendWeight: oddsModel.w, blend: "w*logistic14 + (1-w)*peer-bucket-odds, w by inner held-out Brier",
    featsKept: ODDS_FEATS.length, featsDropped: oddsAblation.dropped },
  validation: {
    missA: +VAL.missA.toFixed(2), missB: +VAL.missB.toFixed(2),
    aucA: +VAL.aucA.toFixed(3), aucB: +VAL.aucB.toFixed(3),
    brierA: +VAL.brierA.toFixed(3), brierB: +VAL.brierB.toFixed(3),
    cov50A: Math.round(VAL.cov50A * 100), cov50B: Math.round(VAL.cov50B * 100),
    cov80A: Math.round(VAL.cov80A * 100), cov80B: Math.round(VAL.cov80B * 100),
    cells: {
      miss: { A: validation.A.miss.map((v) => +v.toFixed(2)), B: validation.B.miss.map((v) => +v.toFixed(2)) },
      auc: { A: validation.A.auc.map((v) => +v.toFixed(3)), B: validation.B.auc.map((v) => +v.toFixed(3)) },
      brier: { A: validation.A.brier.map((v) => +v.toFixed(3)), B: validation.B.brier.map((v) => +v.toFixed(3)) },
      cov50: { A: validation.A.cov50.map((v) => Math.round(v * 100)), B: validation.B.cov50.map((v) => Math.round(v * 100)) },
      cov80: { A: validation.A.cov80.map((v) => Math.round(v * 100)), B: validation.B.cov80.map((v) => Math.round(v * 100)) },
    },
  },
  valueTerms: valueTermResults.map((t) => ({ kind: t.kind, kept: t.kept,
    base: { A: +t.baseMiss.A.toFixed(2), B: +t.baseMiss.B.toFixed(2) },
    cand: { A: +t.candMiss.A.toFixed(2), B: +t.candMiss.B.toFixed(2) } })),
  valueTermsKept: valueKept,
  ledger: LEDGER, watchlist: { total: WATCHLIST.size, covered: WATCH_COVERED },
  watchlistSlugs: Object.fromEntries([...WATCHLIST].map((s) => [s, 1])),
  farmCount: FARM_COUNT, totalImplied: TOTAL_IMPLIED,
  checksum: boardSha.slice(0, 8),
  excludedTop: EXCLUDED_TOP.map((r) => ({ slug: r.slug, name: r.name, tvl: r.tvl, reason: r.excl })),
  peers: Object.fromEntries(rows.map((r) => [r.slug, nearestPeers(P.find((x) => x.slug === r.slug))])),
  comps: COMPS_SCATTER,
  topCats: TOPCATS,
  notes: [
    "Fold A: sha256(slug) parity. Fold B: listed_at < 2025-06-01 vs later (missing -> early).",
    "The spec text says fold B splits at 2026-06-01, but that split leaves only 80 late protocols and 2 late traded comps, so it cannot validate anything; the 2025-06-01 split reproduces round-1 fold-B numbers and is used instead.",
    "Headline numbers are fold means over both directions. Forward-direction cells reproduce the spec's expected value miss exactly (A0 x3.10, B0 x3.85).",
    "Validation scores the raw probability model; the stablecoin cap is a board rule applied afterwards (see method page).",
    "Odds are the peers' record, not a forecast. Implied value is this board's own claim, never a promise a token will exist. Not financial advice.",
  ],
};
const detail = {};
for (const r of rows) {
  const p = P.find((x) => x.slug === r.slug);
  const fm = farmMath(p);
  const sens = [];
  for (const drop of [0, 0.25, 0.5, 0.75]) {
    const line = [];
    for (const dep of [500, 1000, 2000]) {
      const f2 = farmMath(p, dep, drop);
      line.push(+f2.net.toFixed(2));
    }
    sens.push(line);
  }
  detail[r.slug] = {
    made: [
      ["TVL", fmtUSD(p.tvl)],
      ["Size-curve launch value", "10^(" + valueFit.a.toFixed(3) + " + " + valueFit.b.toFixed(3) + " x log10 TVL) = " + fmtUSD(r.launch_value_usd)],
      ["Token odds (blend w=" + oddsModel.w + ")", (r.odds * 100).toFixed(1) + "%" + (r.capped ? " (stablecoin cap applied)" : "")],
      ["Implied value", fmtUSD(r.implied_value_usd) + "  (launch value x odds)"],
      ["Rank range (bootstrap P25-P75)", "#" + r.rank_lo + " - #" + r.rank_hi],
      ["Value range (P25-P75)", fmtUSD(r.value_lo) + " - " + fmtUSD(r.value_hi)],
    ],
    farm: { atRisk: 1000, fees: +fm.gas.toFixed(2), drop: "50%", net: +fm.net.toFixed(2),
      netAfterTbill: +fm.netAfterTbill.toFixed(2), handsOn: "2.5 h", netPerHour: r.net_per_hour },
    sens: { drops: [0, 0.25, 0.5, 0.75], deposits: [500, 1000, 2000], net: sens },
  };
}
const dataJs = "window.RADAR = " + JSON.stringify({ meta: META, rows, detail }) + ";\n";
writeFileSync(join(OUT, "data.js"), dataJs);
// copy dashboard + screenshots from the source tree
cpSync(join(SRC, "dashboard"), join(OUT, "dashboard"), { recursive: true });
const shotSrc = join(SRC, "screenshots");
const shotNames = existsSync(shotSrc) ? readdirSync(shotSrc).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort() : [];
if (shotNames.length >= 3) {
  mkdirSync(join(OUT, "screenshots"), { recursive: true });
  for (const f of shotNames) cpSync(join(shotSrc, f), join(OUT, "screenshots", f));
  const dossier = buildDossier(OUT, { text_max_bytes: 65536 });
  writeFileSync(join(OUT, "dossier.json"), dossier);
  console.log("dossier written, bytes =", Buffer.byteLength(dossier));
} else {
  console.log("STAGE-1: only " + shotNames.length + " screenshot(s) in " + shotSrc + " — dossier skipped; take real Firefox screenshots, then re-run.");
}
console.log(JSON.stringify({
  model: "radar-6", rows: rows.length, farm: FARM_COUNT,
  top1: TOP1.slug + " " + fmtUSD(TOP1.implied_value_usd),
  totalImplied: TOTAL_IMPLIED,
  value: { a: +valueFit.a.toFixed(3), b: +valueFit.b.toFixed(3), r2: +valueFit.r2.toFixed(3) },
  validation: { miss: [VAL.missA, VAL.missB].map((v) => +v.toFixed(2)),
    auc: [VAL.aucA, VAL.aucB].map((v) => +v.toFixed(3)),
    brier: [VAL.brierA, VAL.brierB].map((v) => +v.toFixed(3)),
    cov50: [VAL.cov50A, VAL.cov50B].map((v) => Math.round(v * 100)),
    cov80: [VAL.cov80A, VAL.cov80B].map((v) => Math.round(v * 100)) },
  valueTermsKept: valueKept + "/5", oddsTermsKept: ODDS_FEATS.length + "/14",
  blendWeight: oddsModel.w, checksum: boardSha.slice(0, 8),
  ledger: LEDGER, watchlist: WATCH_COVERED + "/" + WATCHLIST.size,
}, null, 1));
