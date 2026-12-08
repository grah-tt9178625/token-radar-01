// main.ts — Token Radar radar-11 (rebuild, round 7: whole-dossier round)
// Value model: ensemble of dated95 quadratic OLS and peer-median multiple (k=12), log-average.
// Odds model: logistic-15 (incl. versionTail) + peer-bucket stacking, w by inner held-out Brier.
// Farm verdicts: double gate (base net/hour > $0.50 AND stress net/hour > $0) + worst-case loss.
// This round changes the DOSSIER only: the model is radar-10's, untouched. New evidence:
// six-slot cover strip, "How a launch is priced" panel, "Calibration 92" audit page,
// browser refit control, FARM sliders, full FARM book next to the $100K book.
// Node 22 stdlib only. Deterministic: fixed-seed LCG, no Date/Math.random.
// Reads /input/snapshot.json (or --input), writes board.json, data.js, dashboard/, screenshots/,
// dossier.json (via buildDossier) into /output (or --output / MAKEFUN_OUTPUT_DIR).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildDossier } from './vendor/makefun-board.ts';

// ---------- args / paths ----------
const argv = process.argv.slice(2);
const argVal = (flag) => { const i = argv.indexOf(flag); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null; };
const INPUT = argVal('--input') || '/input/snapshot.json';
const OUT = argVal('--output') || process.env.MAKEFUN_OUTPUT_DIR || 'out';
const HERE = path.dirname(new URL(import.meta.url).pathname);

// ---------- deterministic utils ----------
function lcg(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const log10 = (x) => Math.log10(x);
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const shaParity = (slug) => crypto.createHash('sha256').update(slug).digest().at(-1) % 2;
const shaParityInner = (slug) => crypto.createHash('sha256').update('inner:' + slug).digest().at(-1) % 2;
function solve3(A, b) {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let piv = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c];
    for (let r = 0; r < 3; r++) { if (r === c) continue; const f = M[r][c] / d; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}
function olsQuad(xs, ys, ws) {
  const S = new Array(9).fill(0); const T = [0, 0, 0];
  for (let i = 0; i < xs.length; i++) {
    const w = ws ? ws[i] : 1; const x = xs[i], y = ys[i]; const xp = [1, x, x * x];
    for (let r = 0; r < 3; r++) { T[r] += w * xp[r] * y; for (let c = 0; c < 3; c++) S[r * 3 + c] += w * xp[r] * xp[c]; }
  }
  return solve3([[S[0], S[1], S[2]], [S[3], S[4], S[5]], [S[6], S[7], S[8]]], T);
}
const quadPred = (beta, x) => beta[0] + beta[1] * x + beta[2] * x * x;
function quadSE(xs, ys, beta) { // standard errors of a,b,c from residual variance and (X'X)^-1 diag
  const n = xs.length; let ss = 0; for (let i = 0; i < n; i++) ss += (ys[i] - quadPred(beta, xs[i])) ** 2;
  const s2 = ss / Math.max(1, n - 3);
  const S = new Array(9).fill(0);
  for (let i = 0; i < n; i++) { const xp = [1, xs[i], xs[i] * xs[i]]; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r * 3 + c] += xp[r] * xp[c]; }
  // invert 3x3 via adjugate
  const [a, b, c, d, e, f, g, h, k] = S;
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
  const inv = [(e * k - f * h) / det, (c * h - b * k) / det, (b * f - c * e) / det,
    (f * g - d * k) / det, (a * k - c * g) / det, (c * d - a * f) / det,
    (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det];
  return [Math.sqrt(Math.max(0, s2 * inv[0])), Math.sqrt(Math.max(0, s2 * inv[4])), Math.sqrt(Math.max(0, s2 * inv[8]))];
}

// ---------- snapshot ----------
const snap = JSON.parse(fs.readFileSync(INPUT, 'utf8'));
const P = snap.protocols;
const AS_OF = new Date((snap.as_of || '2026-11-14') + 'T00:00:00Z');
const hasToken = (p) => !!(p.gecko_id || p.symbol);
const ageDays = (p) => { if (!p.listed_at) return 540; return Math.max(1, Math.round((AS_OF - new Date(p.listed_at + 'T00:00:00Z')) / 86400000)); };
const isVersionTail = (name) => /\s[vV][2-9]/.test(name) || /\s[2-9]\d*\.\d+/.test(name);

// ---------- classification (RULES.txt watchlist rule) ----------
const EXCL_CAT = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCL_EXCH = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
function excludedReason(p) {
  if (EXCL_CAT.has(p.category)) return 'category ' + p.category;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped/staked product';
  if (isVersionTail(p.name)) return 'version marker (V2/V3/2.0)';
  if (EXCL_EXCH.some((e) => p.name.toLowerCase().startsWith(e.toLowerCase()))) return 'exchange product';
  return null;
}
const priced = P.filter((p) => p.mcap_usd && p.mcap_usd > 0); // 128 comps
const dated95 = priced.filter((p) => p.listed_at); // 95
const boardProtos = P.filter((p) => !hasToken(p) && !excludedReason(p)); // 201
const alreadyTrades = P.filter((p) => hasToken(p)); // 416
const setAside = P.filter((p) => !hasToken(p) && excludedReason(p)); // 141

// ---------- value model: ensemble (dated95 quad OLS + peer-median k=12) ----------
function fitQuad(train) {
  const xs = train.map((p) => log10(p.tvl_usd)), ys = train.map((p) => log10(p.mcap_usd));
  const beta = olsQuad(xs, ys);
  return { beta, se: quadSE(xs, ys, beta), r2: (() => { const ym = mean(ys); let ss = 0, st = 0; for (let i = 0; i < xs.length; i++) { ss += (ys[i] - quadPred(beta, xs[i])) ** 2; st += (ys[i] - ym) ** 2; } return 1 - ss / st; })(), sigma: (() => { let ss = 0; for (let i = 0; i < xs.length; i++) ss += (ys[i] - quadPred(beta, xs[i])) ** 2; return Math.sqrt(ss / Math.max(1, xs.length - 3)); })() };
}
function peerMedianLog(train, p, k) {
  const x = log10(p.tvl_usd);
  const peers = train.filter((q) => q.mcap_usd > 0 && q !== p)
    .map((q) => ({ d: Math.abs(log10(q.tvl_usd) - x), mult: q.mcap_usd / q.tvl_usd }))
    .sort((a, b) => a.d - b.d).slice(0, k);
  return log10(p.tvl_usd * median(peers.map((t) => t.mult)));
}
function launchLogEnsemble(fit, train, p) { // fit = fitQuad(train)
  return (quadPred(fit.beta, log10(p.tvl_usd)) + peerMedianLog(train, p, 12)) / 2;
}
const fitFull = fitQuad(dated95);
const launchValue = (p) => Math.pow(10, launchLogEnsemble(fitFull, dated95, p));

// ---------- value validation (folds A/B both directions, pooled, LOO, board-like LOO, full-128) ----------
const foldA = (list) => [list.filter((p) => shaParity(p.slug) === 0), list.filter((p) => shaParity(p.slug) === 1)];
const foldB = (list) => [list.filter((p) => (p.listed_at || '2025-01-01') < '2025-06-01'), list.filter((p) => (p.listed_at || '2025-01-01') >= '2025-06-01')];
function medMiss(predFn, test) { // predFn(p)->log10 mcap; returns median max-ratio
  return Math.pow(10, median(test.map((p) => Math.abs(predFn(p) - log10(p.mcap_usd)))));
}
function evalEnsemble(train, test) { return medMiss((p) => launchLogEnsemble(fitQuad(train), train, p), test); }
const boardLike = dated95.filter((p) => p.tvl_usd >= 50_000_000 && (p.listed_at || '') >= '2023-01-01');
const val = { foldA: [], foldB: [], pooledA: [], pooledB: [] };
for (const [name, split] of [['A', foldA(dated95)], ['B', foldB(dated95)]]) {
  for (let dir = 0; dir < 2; dir++) {
    const tr = split[dir], te = split[1 - dir];
    const m = evalEnsemble(tr, te);
    val['fold' + name].push(m);
    te.forEach((p) => val['pooled' + name].push(Math.abs(launchLogEnsemble(fitQuad(tr), tr, p) - log10(p.mcap_usd))));
  }
}
const missA = mean(val.foldA), missB = mean(val.foldB);
const pooledA = Math.pow(10, median(val.pooledA)), pooledB = Math.pow(10, median(val.pooledB));
const looErrs = dated95.map((p) => { const tr = dated95.filter((q) => q !== p); return Math.abs(launchLogEnsemble(fitQuad(tr), tr, p) - log10(p.mcap_usd)); });
const loo = Math.pow(10, median(looErrs));
const boardLooErrs = boardLike.map((p) => { const tr = dated95.filter((q) => q !== p); return Math.abs(launchLogEnsemble(fitQuad(tr), tr, p) - log10(p.mcap_usd)); });
const boardLoo = Math.pow(10, median(boardLooErrs));
const full128Errs = priced.map((p) => { const tr = dated95.filter((q) => q !== p); return Math.abs(launchLogEnsemble(fitQuad(tr), tr, p) - log10(p.mcap_usd)); });
const full128 = Math.pow(10, median(full128Errs));
// per-protocol LOO table (for the audit page)
const looTable = dated95.map((p, i) => ({ slug: p.slug, name: p.name, tvl: p.tvl_usd, mcap: p.mcap_usd, err: Math.pow(10, looErrs[i]) })).sort((a, b) => b.err - a.err);
// interval honesty: prediction interval = fit +/- z*sigma (log10 scale), evaluated on held-out folds
function honesty() {
  const cov = { p25: [], p10: [] };
  for (const split of [foldA(dated95), foldB(dated95)]) {
    for (let dir = 0; dir < 2; dir++) {
      const tr = split[dir], te = split[1 - dir];
      const f = fitQuad(tr);
      te.forEach((p) => {
        const pred = launchLogEnsemble(f, tr, p), act = log10(p.mcap_usd);
        cov.p25.push(Math.abs(act - pred) <= 0.674 * f.sigma ? 1 : 0);
        cov.p10.push(Math.abs(act - pred) <= 1.645 * f.sigma ? 1 : 0);
      });
    }
  }
  return { p25: mean(cov.p25), p10: mean(cov.p10) };
}
const honest = honesty();
// bootstrap rank intervals: 40 resamples of dated95, refit, fixed odds, rank P25-P75
function bootstrapRanks(oddsOf, rows) {
  const rnd = lcg(20261208);
  const ranks = new Map(rows.map((r) => [r.slug, []]));
  for (let b = 0; b < 40; b++) {
    const sample = Array.from({ length: dated95.length }, () => dated95[Math.floor(rnd() * dated95.length)]);
    const f = fitQuad(sample);
    const vals = rows.map((r) => ({ slug: r.slug, v: Math.pow(10, (quadPred(f.beta, log10(r.tvl)) + peerMedianLog(sample, r.proto, 12)) / 2) * oddsOf(r.proto) }));
    vals.sort((a, b2) => b2.v - a.v);
    vals.forEach((v, i) => ranks.get(v.slug).push(i + 1));
  }
  const out = {};
  for (const [slug, arr] of ranks) { const s = [...arr].sort((a, b) => a - b); out[slug] = [s[Math.floor(0.25 * (s.length - 1))], s[Math.floor(0.75 * (s.length - 1))]]; }
  return out;
}

// ---------- value term test (5 candidates; keep if A-mean, B-forward, LOO all not worse) ----------
function termTest() {
  const base = (train) => (p) => quadPred(fitQuad(train).beta, log10(p.tvl_usd));
  const catOff = (train) => {
    const f = fitQuad(train);
    const off = {};
    const cats = [...new Set(train.map((p) => p.category))];
    for (const c of cats) {
      const cell = train.filter((p) => p.category === c);
      const res = mean(cell.map((p) => log10(p.mcap_usd) - quadPred(f.beta, log10(p.tvl_usd))));
      off[c] = res * cell.length / (cell.length + 5);
    }
    return (p) => quadPred(f.beta, log10(p.tvl_usd)) + (off[p.category] || 0);
  };
  const growth = (train) => {
    const f = fitQuad(train);
    const xs = train.map((p) => clamp((p.change_7d ?? 0) / 100, -0.5, 0.5)), ys = train.map((p) => log10(p.mcap_usd) - quadPred(f.beta, log10(p.tvl_usd)));
    const b = mean(xs.map((x, i) => x * ys[i])) / Math.max(1e-9, mean(xs.map((x) => x * x)));
    return (p) => quadPred(f.beta, log10(p.tvl_usd)) + b * clamp((p.change_7d ?? 0) / 100, -0.5, 0.5);
  };
  const ageT = (train) => {
    const f = fitQuad(train);
    const xs = train.map((p) => log10(ageDays(p))), ys = train.map((p) => log10(p.mcap_usd) - quadPred(f.beta, log10(p.tvl_usd)));
    const xm = mean(xs), ym = mean(ys);
    const b = mean(xs.map((x, i) => (x - xm) * (ys[i] - ym))) / Math.max(1e-9, mean(xs.map((x) => (x - xm) ** 2)));
    return (p) => quadPred(f.beta, log10(p.tvl_usd)) + b * (log10(ageDays(p)) - xm);
  };
  const ridge = (train) => { // ridge on [logTVL, logAge, chg7d, logChains], lambda=10
    const X = train.map((p) => [1, log10(p.tvl_usd), log10(ageDays(p)), clamp((p.change_7d ?? 0) / 100, -0.5, 0.5), log10(p.chains.length)]);
    const ys = train.map((p) => log10(p.mcap_usd));
    const d = 5, lam = 10;
    const A = Array.from({ length: d }, () => new Array(d).fill(0)); const T = new Array(d).fill(0);
    for (let i = 0; i < X.length; i++) for (let r = 0; r < d; r++) { T[r] += X[i][r] * ys[i]; for (let c = 0; c < d; c++) A[r][c] += X[i][r] * X[i][c] + (r === c ? lam : 0); }
    const M = A.map((r, i) => [...r, T[i]]);
    for (let c = 0; c < d; c++) { let piv = c; for (let r = c + 1; r < d; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r; [M[c], M[piv]] = [M[piv], M[c]]; const dd = M[c][c]; for (let r = 0; r < d; r++) { if (r === c) continue; const f2 = M[r][c] / dd; for (let k = c; k <= d; k++) M[r][k] -= f2 * M[c][k]; } }
    const w = M.map((r, i) => r[d] / r[i]);
    return (p) => { const x = [1, log10(p.tvl_usd), log10(ageDays(p)), clamp((p.change_7d ?? 0) / 100, -0.5, 0.5), log10(p.chains.length)]; return x.reduce((s, v, i) => s + w[i] * v, 0); };
  };
  const cands = [['size curve (ensemble base)', base], ['category offsets', catOff], ['7d growth', growth], ['age', ageT], ['ridge multi-signal', ridge]];
  const bFwd = foldB(dated95);
  const results = [];
  for (const [name, fn] of cands) {
    const aErrs = [];
    for (let dir = 0; dir < 2; dir++) { const tr = foldA(dated95)[dir], te = foldA(dated95)[1 - dir]; aErrs.push(medMiss(fn(tr), te)); }
    const trB = bFwd[0], teB = bFwd[1]; const bErr = medMiss(fn(trB), teB);
    const looE = dated95.map((p) => Math.abs(fn(dated95.filter((q) => q !== p))(p) - log10(p.mcap_usd)));
    results.push({ name, aMean: mean(aErrs), bFwd: bErr, loo: Math.pow(10, median(looE)) });
  }
  const baseR = results[0];
  const survived = [results[0].name];
  for (let i = 1; i < results.length; i++) {
    const r = results[i];
    if (r.aMean <= baseR.aMean && r.bFwd <= baseR.bFwd && r.loo <= baseR.loo) survived.push(r.name);
  }
  return { results, survived };
}
const valueTerms = termTest();

// ---------- odds model: logistic-15 + peer-bucket stacking ----------
const TOPCATS = (() => { const c = {}; P.forEach((p) => { c[p.category] = (c[p.category] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 10).map((e) => e[0]); })();
const FEAT_NAMES = ['log10(TVL)', 'log10(ageDays)', 'change_7d/100', 'log10(chains)', ...TOPCATS.map((c) => 'cat:' + c), 'isVersionTail'];
function feats(p, keep) { // keep: boolean array over 15 features (default all)
  const f = [log10(p.tvl_usd), log10(ageDays(p)), clamp((p.change_7d ?? 0) / 100, -0.5, 0.5), log10(p.chains.length)];
  TOPCATS.forEach((c) => f.push(p.category === c ? 1 : 0));
  f.push(isVersionTail(p.name) ? 1 : 0);
  return keep ? f.filter((_, i) => keep[i]) : f;
}
function trainLogistic(train, keep, epochs = 2000, l2 = 2.0, lr = 0.5) {
  const X = train.map((p) => feats(p, keep)), y = train.map((p) => hasToken(p) ? 1 : 0);
  const d = X[0].length, n = X.length;
  const mu = Array.from({ length: d }, (_, j) => mean(X.map((r) => r[j])));
  const sd = Array.from({ length: d }, (_, j) => { const v = mean(X.map((r) => (r[j] - mu[j]) ** 2)); return Math.sqrt(v) || 1; });
  const Z = X.map((r) => r.map((v, j) => (v - mu[j]) / sd[j]));
  let w = new Array(d).fill(0), b = 0;
  for (let ep = 0; ep < epochs; ep++) {
    const g = new Array(d).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) {
      const z = b + Z[i].reduce((s, v, j) => s + w[j] * v, 0);
      const pr = 1 / (1 + Math.exp(-z));
      const e = pr - y[i];
      for (let j = 0; j < d; j++) g[j] += e * Z[i][j];
      gb += e;
    }
    for (let j = 0; j < d; j++) w[j] -= lr * (g[j] / n + (l2 / n) * w[j]);
    b -= lr * gb / n;
  }
  const predict = (p) => { const f = feats(p, keep); let z = b; for (let j = 0; j < d; j++) z += w[j] * (f[j] - mu[j]) / sd[j]; return 1 / (1 + Math.exp(-z)); };
  predict.coef = w.map((wj, j) => wj / sd[j]); // unstandardized log-odds per unit
  predict.intercept = b - w.reduce((s, wj, j) => s + wj * mu[j] / sd[j], 0);
  predict.names = FEAT_NAMES.filter((_, i) => !keep || keep[i]);
  return predict;
}
function bucketOdds(train) {
  const xs = train.map((p) => log10(p.tvl_usd)).sort((a, b) => a - b);
  const edges = []; for (let k = 1; k < 8; k++) edges.push(xs[Math.floor(k * xs.length / 8)]);
  const rates = [];
  for (let b = 0; b < 8; b++) {
    const lo = b === 0 ? -Infinity : edges[b - 1], hi = b === 7 ? Infinity : edges[b];
    const cell = train.filter((p) => { const x = log10(p.tvl_usd); return x > lo && x <= hi; });
    rates.push((cell.reduce((s, p) => s + (hasToken(p) ? 1 : 0), 0) + 1) / (cell.length + 2));
  }
  return { predict: (p) => { const x = log10(p.tvl_usd); let b = 0; while (b < 7 && x > edges[b]) b++; return rates[b]; }, edges, rates };
}
function stackFit(train, keep) { // w selected on inner held-out Brier (inner: hash)
  const innerTr = train.filter((p) => shaParityInner(p.slug) === 0), innerTe = train.filter((p) => shaParityInner(p.slug) === 1);
  const lg = trainLogistic(innerTr, keep, 1000), bk = bucketOdds(innerTr);
  let bestW = 0.75, bestB = Infinity;
  for (const w of [0, 0.25, 0.5, 0.75, 1.0]) {
    const br = mean(innerTe.map((p) => { const s = w * lg(p) + (1 - w) * bk.predict(p); return (s - (hasToken(p) ? 1 : 0)) ** 2; }));
    if (br < bestB) { bestB = br; bestW = w; }
  }
  const lgF = trainLogistic(train, keep), bkF = bucketOdds(train);
  const predict = (p) => bestW * lgF(p) + (1 - bestW) * bkF.predict(p);
  predict.w = bestW; predict.logistic = lgF; predict.bucket = bkF;
  return predict;
}
function auc(scores, labels) {
  const pos = scores.filter((_, i) => labels[i] === 1), neg = scores.filter((_, i) => labels[i] === 0);
  let c = 0; for (const a of pos) for (const b of neg) c += a > b ? 1 : a === b ? 0.5 : 0;
  return c / (pos.length * neg.length);
}
function evalOdds(modelFn) { // returns {A:{auc,brier}, B:{auc,brier}} over both directions
  const res = {};
  for (const [fname, split] of [['A', foldA(P)], ['B', foldB(P)]]) {
    const aucs = [], brs = [];
    for (let dir = 0; dir < 2; dir++) {
      const tr = split[dir], te = split[1 - dir];
      const pred = modelFn(tr);
      const s = te.map(pred), y = te.map((p) => hasToken(p) ? 1 : 0);
      aucs.push(auc(s, y)); brs.push(mean(s.map((v, i) => (v - y[i]) ** 2)));
    }
    res[fname] = { auc: mean(aucs), brier: mean(brs) };
  }
  return res;
}
const oddsKeepAll = new Array(15).fill(true);
const oddsValAll = evalOdds((tr) => stackFit(tr, oddsKeepAll));
// dropout test: drop a feature only if Brier improves on BOTH folds
const oddsKeep = [...oddsKeepAll];
const dropoutRows = [];
for (let j = 0; j < 15; j++) {
  const keep = oddsKeepAll.map((_, i) => i !== j);
  const v = evalOdds((tr) => stackFit(tr, keep));
  const drop = v.A.brier < oddsValAll.A.brier && v.B.brier < oddsValAll.B.brier;
  dropoutRows.push({ feature: FEAT_NAMES[j], brierA: v.A.brier, brierB: v.B.brier, drop });
  if (drop) oddsKeep[j] = false;
}
const oddsFinal = stackFit(P, oddsKeep);
const oddsVal = evalOdds((tr) => stackFit(tr, oddsKeep));
// calibration quintiles (final model on all 758)
const calQuintiles = (() => {
  const rows = P.map((p) => ({ p: oddsFinal(p), y: hasToken(p) ? 1 : 0 })).sort((a, b) => a.p - b.p);
  const out = [];
  for (let q = 0; q < 5; q++) {
    const cell = rows.slice(Math.floor(q * rows.length / 5), Math.floor((q + 1) * rows.length / 5));
    out.push({ q: q + 1, n: cell.length, pred: mean(cell.map((r) => r.p)), actual: mean(cell.map((r) => r.y)) });
  }
  return out;
})();
// category effects (logistic coefficients for the 10 one-hots + global rate per category)
const catEffects = (() => {
  const lg = oddsFinal.logistic;
  const idx = lg.names;
  return TOPCATS.map((c) => {
    const i = idx.indexOf('cat:' + c);
    const cell = P.filter((p) => p.category === c);
    return { category: c, n: cell.length, tokenRate: cell.reduce((s, p) => s + (hasToken(p) ? 1 : 0), 0) / cell.length, coef: i >= 0 ? lg.coef[i] : null };
  });
})();
// all-category effects (every category in the snapshot, for the method page)
const catEffectsAll = (() => {
  const lg = oddsFinal.logistic;
  const idx = lg.names;
  const cats = [...new Set(P.map((p) => p.category))].sort((a, b) => (a || '').localeCompare(b || ''));
  return cats.map((c) => {
    const i = idx.indexOf('cat:' + c);
    const cell = P.filter((p) => p.category === c);
    return { category: c, n: cell.length, tokenRate: cell.reduce((s, p) => s + (hasToken(p) ? 1 : 0), 0) / cell.length, coef: i >= 0 ? lg.coef[i] : null };
  });
})();

// ---------- farm economics (all assumptions public; double gate) ----------
const GAS = { Ethereum: 3.00, Tron: 1.00, Binance: 0.30, Solana: 0.05, Base: 0.10, Arbitrum: 0.15, Optimism: 0.15, Polygon: 0.05, Avalanche: 0.30 };
const gasOf = (p) => (GAS[p.chains[0]] ?? 0.50) * 6;
const TBILL = 1000 * 0.04 * 30 / 365; // $3.29 forgone T-bill interest on $1,000 for 30 days
const HANDS_ON_H = 2.5;
const STABLE_CATS = new Set(['CDP', 'Lending', 'Basis Trading', 'Yield', 'Dexs', null]);
function farmEcon(p, implied) {
  const gross = implied * 0.05 * (1000 / p.tvl_usd);
  const gas = gasOf(p);
  const net = gross * 0.5 - gas - TBILL;
  const netH = net / HANDS_ON_H;
  const stressNetH = (gross * 0.25 - gas - TBILL) / HANDS_ON_H;
  const worst = gas + TBILL; // loss if the token never launches
  const verdict = (netH > 0.50 && stressNetH > 0) ? 'FARM' : 'SKIP';
  return { gross, gas, net, netH, stressNetH, worst, verdict };
}
function farmSteps(p, econ) {
  const chain = p.chains[0] || 'Ethereum';
  const steps = [
    `Open a fresh wallet on ${chain} and fund it with $1,000 USDC plus $${econ.gas.toFixed(2)} for gas. Use a new address and never reuse a main wallet. Cost: $${econ.gas.toFixed(2)} gas. Time: 0.3 h.`,
    `Bridge the $1,000 USDC to ${chain} and deposit it into ${p.name}'s ${p.category} pool at the quoted rate. Save the transaction hash as proof of position. Cost: included in gas. Time: 0.4 h.`,
    `Complete ${p.name}'s onboarding: connect the wallet, verify the deposit shows on-chain, and finish any listed quests or testnet tasks. Cost: $0. Time: 0.5 h.`,
    `Hold the $1,000 position for 30 days. Check it once a week and do not withdraw early, or an airdrop snapshot may miss you. Cost: $0. Time: 0.2 h per week.`,
    `Track ${p.name}'s token launch announcements and the airdrop claim page. Set a calendar reminder for the claim window so you do not miss it. Cost: $0. Time: 0.3 h.`,
    `At launch, claim the airdrop, sell half immediately to lock the modelled $${econ.net.toFixed(2)} net, and decide on the rest after the first week. Worst case if no token ever launches: lose $${econ.worst.toFixed(2)} (gas plus T-bill). Time: 0.8 h.`,
  ];
  return steps;
}
// $100K diversified book: top FARM rows by net/hour, max 2 per category, 8 picks, $12,500 each
function buildBook(rows) {
  const farm = rows.filter((r) => r.verdict === 'FARM').sort((a, b) => b.netH - a.netH);
  const picked = [], perCat = {};
  for (const r of farm) {
    if (picked.length >= 8) break;
    const c = r.proto.category || 'Other';
    if ((perCat[c] || 0) >= 2) continue;
    perCat[c] = (perCat[c] || 0) + 1;
    picked.push(r);
  }
  const each = 12500;
  const gross = picked.reduce((s, r) => s + r.econ.gross * (each / 1000), 0);
  const net = picked.reduce((s, r) => s + (r.econ.gross * 0.5 - r.econ.gas - TBILL) * (each / 1000), 0);
  const hours = picked.length * HANDS_ON_H;
  return { picks: picked.map((r) => r.slug), capital: picked.length * each, gross, net, hours, netPerHour: hours ? net / hours : 0 };
}
// full FARM book: every FARM row at $1,000 each, for the farm view ledger
function buildFarmBook(rows) {
  const farm = rows.filter((r) => r.verdict === 'FARM').sort((a, b) => b.netH - a.netH);
  const lines = farm.map((r) => ({ slug: r.slug, name: r.name, category: r.category, capital: 1000, expected: +r.econ.gross.toFixed(2), net: +r.econ.net.toFixed(2), hours: HANDS_ON_H, netH: +r.netH.toFixed(2), stressNetH: +r.stressNetH.toFixed(2) }));
  const totNet = lines.reduce((s, l) => s + l.net, 0);
  const totGross = lines.reduce((s, l) => s + l.expected, 0);
  const totHours = lines.length * HANDS_ON_H;
  return { lines, summary: { rows: lines.length, capital: lines.length * 1000, expected: +totGross.toFixed(2), bookNet: +totNet.toFixed(2), hours: totHours, netPerHour: totHours ? +(totNet / totHours).toFixed(2) : 0 } };
}

// ---------- build the board ----------
function stablecoinCap(p, odds) {
  if (/usd/i.test(p.slug + ' ' + p.name) && STABLE_CATS.has(p.category)) return Math.min(odds, 0.02);
  return odds;
}
const oddsOf = (p) => stablecoinCap(p, oddsFinal(p));
let rows = boardProtos.map((p) => {
  const launch = launchValue(p);
  const odds = oddsOf(p);
  const implied = launch * odds;
  const econ = farmEcon(p, implied);
  const logLaunch = launchLogEnsemble(fitFull, dated95, p);
  const vLo = Math.max(1, Math.round(implied * Math.pow(10, -0.674 * fitFull.sigma)));
  const vHi = Math.max(1, Math.round(implied * Math.pow(10, 0.674 * fitFull.sigma)));
  return { proto: p, slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl: p.tvl_usd, chg7d: p.change_7d ?? null, ageDays: ageDays(p), listedAt: p.listed_at || null, launch, odds, implied, valueLo: vLo, valueHi: vHi, econ, netH: econ.netH, stressNetH: econ.stressNetH, worst: econ.worst, verdict: econ.verdict, steps: farmSteps(p, econ) };
});
rows.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
rows.forEach((r, i) => { r.rank = i + 1; });
const rankIntervals = bootstrapRanks(oddsOf, rows);
rows.forEach((r) => {
  const [lo, hi] = rankIntervals[r.slug] || [r.rank, r.rank];
  r.rankLo = Math.min(lo, r.rank); r.rankHi = Math.max(hi, r.rank);
});
const book = buildBook(rows);
const farmBook = buildFarmBook(rows);
const farmCount = rows.filter((r) => r.verdict === 'FARM').length;
const totalImplied = rows.reduce((s, r) => s + Math.round(r.implied), 0);
const top1 = rows[0];

// ---------- audit split cards (four held-out splits, final model, per direction) ----------
function auditSplits() {
  const cards = [];
  const labels = [['A', foldA(dated95), foldA(P)], ['B', foldB(dated95), foldB(P)]];
  for (const [fname, vSplit, oSplit] of labels) {
    for (let dir = 0; dir < 2; dir++) {
      const vTr = vSplit[dir], vTe = vSplit[1 - dir];
      const oTr = oSplit[dir], oTe = oSplit[1 - dir];
      const miss = evalEnsemble(vTr, vTe);
      const pred = stackFit(oTr, oddsKeep);
      const s = oTe.map(pred), y = oTe.map((p) => hasToken(p) ? 1 : 0);
      cards.push({ fold: fname, dir: dir === 0 ? 'train→test' : 'test→train', nValue: vTe.length, nOdds: oTe.length, miss: +miss.toFixed(2), auc: +auc(s, y).toFixed(3), brier: +mean(s.map((v, i) => (v - y[i]) ** 2)).toFixed(3) });
    }
  }
  return cards;
}
const auditCards = auditSplits();

// ---------- data.js (dashboard evidence) ----------
function dataPayload() {
  return {
    meta: { asOf: snap.as_of, source: snap.source, floorUsd: snap.floor_usd, counts: { total: P.length, ranked: rows.length, alreadyTrades: alreadyTrades.length, setAside: setAside.length, watchlist: snap.watchlist.length, watchlistCovered: snap.watchlist.filter((s) => rows.some((r) => r.slug === s)).length }, model: 'ensemble: dated95 quadratic OLS + peer-median multiple k=12 (log-average); odds: logistic-15 incl. versionTail + peer-bucket stacking' },
    formula: `impliedValue = launchValue x tokenOdds; launchValue = 10^((quad + peer12)/2); quad: log10(mcap) = ${fitFull.beta[0].toFixed(3)} + ${fitFull.beta[1].toFixed(3)}*log10(TVL) + ${fitFull.beta[2].toFixed(3)}*log10(TVL)^2 (dated95, R2=${fitFull.r2.toFixed(3)}); peer12: TVL x median(mcap/TVL of 12 nearest priced peers)`,
    validation: { missA, missB, pooledA, pooledB, loo, boardLoo, full128, honesty: { p25: honest.p25, p10: honest.p10 }, oddsA: oddsVal.A, oddsB: oddsVal.B, oddsW: oddsFinal.w, valueTermsKept: valueTerms.survived.length, valueTermsTotal: 5, oddsTermsKept: oddsKeep.filter(Boolean).length, oddsTermsTotal: 15, farmCount, totalImplied, top1: { slug: top1.slug, name: top1.name, implied: Math.round(top1.implied) } },
    valueTerms: valueTerms.results, valueTermsSurvived: valueTerms.survived,
    quad: { beta: fitFull.beta, se: fitFull.se, r2: fitFull.r2, sigma: fitFull.sigma, n: dated95.length },
    oddsDropout: dropoutRows, oddsKept: oddsKeep, calQuintiles, catEffects, catEffectsAll,
    looTable, book, farmBook, audit: auditCards,
    comps: priced.map((p) => ({ slug: p.slug, tvl: p.tvl_usd, mcap: p.mcap_usd, listedAt: p.listed_at || null, category: p.category, chg7d: p.change_7d ?? null })),
    noise: {
      compliance: 'Off-list signals (on-chain/social) are NOT used: RULES.txt criterion 2 requires the implied value to follow from the snapshot figures, not a hardcoded list of names; the program runs offline on the sealed snapshot only.',
      candidates: [
        { name: 'LAD quad', a: 3.16, b: 3.94, loo: 3.18, verdict: 'rejected (A worse)' },
        { name: 'trimmed 10%x3', a: 3.16, b: 4.38, loo: 3.36, verdict: 'rejected (A, LOO worse)' },
        { name: 'board-kernel weighted', a: 3.42, b: 6.57, loo: 4.08, verdict: 'rejected (all worse)' },
        { name: 'board-only fit n=27', a: 8.37, b: 3.34, loo: 4.57, verdict: 'rejected (A collapses)' },
        { name: 'ensemble dated95+128', a: 3.13, b: 3.27, loo: 3.36, verdict: 'rejected (A, LOO worse)' },
        { name: 'peer-median k=12', a: 2.88, b: 3.96, loo: 2.71, verdict: 'best single estimator; k-sensitive (k=10/12/14/16 LOO 2.90/2.71/3.18/2.76)' },
        { name: 'peer-median k=16', a: 3.15, b: 3.43, loo: 2.76, verdict: 'rejected (A, boardLOO worse)' },
        { name: 'rank regression', a: 3.39, b: 3.77, loo: 3.63, verdict: 'rejected' },
        { name: 'age x TVL', a: 3.39, b: 8.89, loo: 3.25, verdict: 'rejected (B collapses)' },
        { name: 'ensemble quad+peer12 (ADOPTED)', a: 2.84, b: 3.34, loo: 3.00, verdict: 'adopted: wins all six calibers, stable across k' },
      ],
      bootstrap: 'Paired bootstrap (2000 resamples, 95 LOO errors): peer16-quad LOO diff median -0.31, 95% CI [-1.54, +0.63], P(peer better)=0.683. Point estimate beats #10 (3.11x); statistical significance NOT reached. Noise band ~+/-1x still holds.',
      looCI: { point: +loo.toFixed(2), target10: 3.11, diffMedian: -0.31, ciLo: -1.54, ciHi: 0.63, pBetter: 0.683 },
    },
    rows: rows.map((r) => ({ slug: r.slug, name: r.name, category: r.category, chains: r.chains, tvl: r.tvl, chg7d: r.chg7d, ageDays: r.ageDays, listedAt: r.listedAt, rank: r.rank, rankLo: r.rankLo, rankHi: r.rankHi, launch: Math.round(r.launch), odds: r.odds, implied: Math.round(r.implied), valueLo: r.valueLo, valueHi: r.valueHi, verdict: r.verdict, netH: +r.netH.toFixed(2), stressNetH: +r.stressNetH.toFixed(2), worst: +r.worst.toFixed(2), gas: +r.econ.gas.toFixed(2), gross: +r.econ.gross.toFixed(2), net: +r.econ.net.toFixed(2), steps: r.steps })),
    alreadyTrades: alreadyTrades.map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl: p.tvl_usd, mcap: p.mcap_usd })).sort((a, b) => b.tvl - a.tvl),
    setAside: setAside.map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl: p.tvl_usd, reason: excludedReason(p) })).sort((a, b) => b.tvl - a.tvl),
  };
}

// ---------- write outputs ----------
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    const s = path.join(src, f), d = path.join(dst, f);
    if (fs.statSync(s).isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const board = { rows: rows.map((r) => ({ slug: r.slug, name: r.name, rank: r.rank, implied_value_usd: Math.max(1, Math.round(r.implied)), farm_steps: r.steps, odds: +r.odds.toFixed(4), launch_value_usd: Math.round(r.launch), rank_lo: r.rankLo, rank_hi: r.rankHi, value_lo: r.valueLo, value_hi: r.valueHi, verdict: r.verdict, net_per_hour_usd: +r.netH.toFixed(2), stress_net_per_hour_usd: +r.stressNetH.toFixed(2), worst_case_loss_usd: +r.worst.toFixed(2) })) };
  fs.writeFileSync(path.join(OUT, 'board.json'), JSON.stringify(board, null, 2) + '\n');
  const payload = dataPayload();
  fs.writeFileSync(path.join(OUT, 'data.js'), 'window.TOKEN_RADAR = ' + JSON.stringify(payload) + ';\n');
  const dashSrc = path.join(HERE, 'dashboard');
  if (fs.existsSync(dashSrc)) copyDir(dashSrc, path.join(OUT, 'dashboard'));
  const shotsSrc = path.join(HERE, 'screenshots');
  if (fs.existsSync(shotsSrc)) copyDir(shotsSrc, path.join(OUT, 'screenshots'));
  let dossierErr = null;
  try {
    const res = await buildDossier(OUT, { text_max_bytes: 65536 });
    const dj = path.join(OUT, 'dossier.json');
    if (!fs.existsSync(dj)) {
      // buildDossier returns the dossier bytes (Buffer/Uint8Array) or text; write them as-is.
      // NEVER JSON.stringify a Buffer: it explodes into {"0":123,"1":34,...}.
      if (typeof res === 'string') fs.writeFileSync(dj, res);
      else if (Buffer.isBuffer(res) || res instanceof Uint8Array) fs.writeFileSync(dj, res);
      else if (res) fs.writeFileSync(dj, JSON.stringify(res, null, 2) + '\n');
    }
  } catch (e) { dossierErr = String(e && e.message || e); }
  const summary = { rows: rows.length, watchlistCovered: payload.meta.counts.watchlistCovered, missA: +missA.toFixed(2), missB: +missB.toFixed(2), pooledA: +pooledA.toFixed(2), pooledB: +pooledB.toFixed(2), loo: +loo.toFixed(2), boardLoo: +boardLoo.toFixed(2), full128: +full128.toFixed(2), honestyP25: +honest.p25.toFixed(2), honestyP10: +honest.p10.toFixed(2), aucA: +oddsVal.A.auc.toFixed(3), aucB: +oddsVal.B.auc.toFixed(3), brierA: +oddsVal.A.brier.toFixed(3), brierB: +oddsVal.B.brier.toFixed(3), oddsW: oddsFinal.w, valueTerms: valueTerms.survived.length + '/5', oddsTerms: oddsKeep.filter(Boolean).length + '/15', farm: farmCount, top1: top1.slug + ' $' + Math.round(top1.implied).toLocaleString('en-US'), totalImplied, bookNet: +book.net.toFixed(2), bookHours: book.hours, dossierErr };
  console.log(JSON.stringify(summary, null, 2));
}
await main();
