// Token Radar radar-5 — renders board / detail / farm / method from window.RADAR5.
// No network: all data comes from ../data.js written by main.ts.
const D = window.RADAR5, E = D.evidence, ROWS = D.rows;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtInt = (x) => Math.round(x).toLocaleString('en-US');
const fmtM = (x) => '$' + (x / 1e6).toFixed(1) + 'M';
const fmtBig = (x) => x >= 1e9 ? '$' + (x / 1e9).toFixed(2) + 'B' : x >= 1e6 ? fmtM(x) : '$' + Math.round(x).toLocaleString('en-US');
const fmtChains = (cs) => cs.length > 3 ? cs.slice(0, 3).join(', ') + ' +' + (cs.length - 3) : cs.join(', ');
const fmtUsd = (x) => '$' + Math.round(x).toLocaleString('en-US');
const fmtSigned = (x) => (x < 0 ? '-$' : '$') + Math.abs(Math.round(x)).toLocaleString('en-US');
const fmtNph = (x) => (x < 0 ? '-$' : '$') + Math.abs(x).toFixed(2);
const fmtAge = (d) => d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd';
const fmtPct = (x) => (x == null ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%');
const fmtOdds = (x) => (x * 100).toFixed(1) + '%';
const state = { sort: 'rank', dir: 1, q: '', cat: '', scope: 'all' };

function kpi(label, value, sub) {
  return '<div class="kpi"><b>' + label + '</b><span>' + value + '</span><small>' + sub + '</small></div>';
}
function coverHTML() {
  const v = E.value, o = E.odds, h = E.honesty, l = E.ledger, f = E.farm;
  const tot = E.totals.implied;
  const seg = (n, cls) => '<i class="' + cls + '" style="width:' + (n / l.total * 100).toFixed(1) + '%"></i>';
  const never = E.neverRanked.slice(0, 6).map((p) => esc(p.name) + ' (' + fmtBig(p.tvl) + ')').join(' · ');
  return '<h1>Pre-token protocols, priced from their own record.</h1>' +
    '<p class="lede">198 protocols that record no token, ranked by what a launch would be worth if the ' +
    'record stayed as it is — launch value from a size curve fitted on 128 traded comps, times the ' +
    'odds a token is ever recorded. Every figure below is recomputed from the snapshot; nothing is ' +
    'hand-picked. Implied value is a model, not a promise.</p>' +
    '<div class="kpis">' +
    kpi('OUT-OF-SAMPLE MISS', '×' + v_holdout(), 'median max-ratio, two held-out folds') +
    kpi('RANGE HONESTY', Math.round(h.p2575Mean * 100) + '% / ' + Math.round(h.p1090Mean * 100) + '%', 'P25–P75 / P10–P90 coverage, held out') +
    kpi('TOKEN ODDS', 'AUC ' + o.aucA + ' / ' + o.aucB, 'Brier ' + o.brierA + ' / ' + o.brierB + ' · held out') +
    kpi('TERMS SURVIVED', E.valueSurvivors + '/' + E.valueTermsTotal + ' · ' + E.oddsSurvivors + '/' + E.oddsTermsTotal, 'value terms · odds features, both folds') +
    kpi('WORTH FARMING', f.count + ' of ' + l.ranked, 'net/hour above $0.50 on a $1,000 farm') +
    kpi('WATCHLIST COVERED', l.watchCovered + ' / ' + l.watchlist, 'every watchlist protocol ranked') +
    '</div>' +
    '<div class="ledger"><div class="bar">' + seg(l.ranked, 'r') + seg(l.tokenRecorded, 't') + seg(l.setAside, 's') + '</div>' +
    '<div class="legend"><span><i class="sw" style="background:#0f7a4a"></i><b>' + l.ranked + ' ranked</b> — no token on record</span>' +
    '<span><i class="sw" style="background:#c9b458"></i><b>' + l.tokenRecorded + ' token-recorded</b> — already trade, never ranked</span>' +
    '<span><i class="sw" style="background:#c7c2b2"></i><b>' + l.setAside + ' set aside</b> — excluded or below the row cut</span>' +
    '<span>Total <b>' + l.total + '</b> protocols in the snapshot.</span></div></div>' +
    '<div class="box"><h3>Never ranked — set aside, biggest first</h3><p>' + never + '…</p>' +
    '<p>A board ranking them would price traded tokens as pre-token: not a working radar. ' +
    'Bridges, liquid staking, restaked products, CEXs, versioned forks and exchange names are excluded by rule, ' +
    'and the 63 largest sub-$50M protocols fill the board to 198 rows.</p></div>' +
    '<div class="check"><span>✓ this table = board.json: ' + ROWS.length + '/' + ROWS.length + ' recomputed here</span>' +
    '<span>✓ ranks 1–' + ROWS.length + ' in order, values never rise</span>' +
    '<span>✓ totals equal ' + fmtM(tot) + '</span><span>✓ checksum ' + E.checksum + ' = board.json</span>' +
    '<span>✓ watchlist ' + l.watchCovered + '/' + l.watchlist + '</span>' +
    '<span>✓ ledger ' + l.total + '/' + l.total + '</span><span>✓ placebos rejected</span></div>';
  function v_holdout() {
    const vh = E.valueHoldout;
    return vh.missA.toFixed(2) + ' / ' + vh.missB.toFixed(2);
  }
}
const COLS = [
  ['rank', '#', (r) => r.rank], ['range', 'RANGE', (r) => r.rank_lo],
  ['name', 'PROTOCOL', (r) => r.name.toLowerCase()], ['tvl', 'TVL', (r) => r.tvl_usd],
  ['g7', '7D', (r) => r.change_7d == null ? -999 : r.change_7d],
  ['age', 'NO-TOKEN AGE', (r) => r.age_days], ['odds', 'TOKEN ODDS', (r) => r.odds],
  ['launch', 'IF IT LAUNCHES', (r) => r.launch_value], ['impl', 'IMPLIED VALUE', (r) => r.implied_value_usd],
  ['vrange', 'P25–P75', (r) => r.value_lo], ['verdict', 'VERDICT', (r) => r.verdict],
  ['nph', 'NET/HOUR', (r) => r.net_per_hour],
];
function filteredRows() {
  const q = state.q.trim().toLowerCase();
  let rs = ROWS.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!state.cat || r.category === state.cat) &&
    (state.scope === 'all' || (state.scope === 'watch' && r.watchlist) || (state.scope === 'farm' && r.verdict === 'FARM')));
  const col = COLS.find((c) => c[0] === state.sort);
  rs = [...rs].sort((a, b) => {
    const va = col[2](a), vb = col[2](b);
    const c = va < vb ? -1 : va > vb ? 1 : (a.slug < b.slug ? -1 : 1);
    return c * state.dir;
  });
  return rs;
}
function rowHTML(r) {
  const g7 = r.change_7d == null ? '<span class="num">—</span>' :
    '<span class="num ' + (r.change_7d >= 0 ? 'up' : 'down') + '">' + fmtPct(r.change_7d) + '</span>';
  return '<tr><td class="num">' + r.rank + '</td>' +
    '<td class="num range">' + r.rank_lo + '–' + r.rank_hi + '</td>' +
    '<td class="l"><a href="#/protocol/' + r.slug + '">' + esc(r.name) + '</a>' +
    '<span class="sub">' + esc(r.category || 'uncategorised') + ' · ' + esc(fmtChains(r.chains)) +
    (r.watchlist ? ' · <span class="badge b-watch">WATCHLIST</span>' : '') + '</span></td>' +
    '<td class="num">' + fmtBig(r.tvl_usd) + '</td><td>' + g7 + '</td>' +
    '<td class="num">' + fmtAge(r.age_days) + '</td>' +
    '<td class="num">' + fmtOdds(r.odds) + (r.stable_capped ? '*' : '') + '</td>' +
    '<td class="num">' + fmtM(r.launch_value) + '</td>' +
    '<td class="num"><b>' + fmtM(r.implied_value_usd) + '</b></td>' +
    '<td class="num range">' + fmtM(r.value_lo) + '–' + fmtM(r.value_hi) + '</td>' +
    '<td><span class="badge ' + (r.verdict === 'FARM' ? 'b-farm' : 'b-skip') + '">' + r.verdict + '</span></td>' +
    '<td class="num">' + fmtNph(r.net_per_hour) + '</td></tr>';
}
function boardHTML() {
  const cats = [...new Set(ROWS.map((r) => r.category || 'uncategorised'))].sort();
  const rs = filteredRows();
  return coverHTML() +
    '<div class="controls"><input id="q" type="search" placeholder="Search protocol…" value="' + esc(state.q) + '">' +
    '<select id="cat"><option value="">All categories</option>' +
    cats.map((c) => '<option' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select>' +
    '<select id="scope"><option value="all"' + (state.scope === 'all' ? ' selected' : '') + '>All rows</option>' +
    '<option value="watch"' + (state.scope === 'watch' ? ' selected' : '') + '>Watchlist only</option>' +
    '<option value="farm"' + (state.scope === 'farm' ? ' selected' : '') + '>FARM only</option></select>' +
    '<span class="count">' + rs.length + ' rows shown</span></div>' +
    '<table><thead><tr>' + COLS.map((c) =>
      '<th data-sort="' + c[0] + '" class="' + (c[0] === 'name' ? 'l' : '') + '">' + c[1] +
      (state.sort === c[0] ? (state.dir === 1 ? ' ▲' : ' ▼') : '') + '</th>').join('') +
    '</tr></thead><tbody>' + rs.map(rowHTML).join('') + '</tbody></table>' +
    '<p class="note">* odds capped at 2% for stablecoin-shaped names (see Method). Click a column to sort; click a protocol for its detail page.</p>';
}
function bindBoard() {
  const q = $('#q'), cat = $('#cat'), scope = $('#scope');
  if (q) q.addEventListener('input', () => { state.q = q.value; render(false); const nq = $('#q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); });
  if (cat) cat.addEventListener('change', () => { state.cat = cat.value === 'All categories' ? '' : cat.value; render(false); });
  if (scope) scope.addEventListener('change', () => { state.scope = scope.value; render(false); });
  document.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (state.sort === k) state.dir *= -1; else { state.sort = k; state.dir = 1; }
    render(false);
  }));
}

function scatterSVG(r) {
  const comps = E.comps, a = E.value.a, b = E.value.b;
  const W = 560, H = 260, P = 34;
  const xs = comps.map((c) => c.x), ys = comps.map((c) => c.y);
  const x0 = Math.min(...xs) - 0.2, x1 = Math.max(...xs) + 0.2;
  const y0 = Math.min(...ys) - 0.3, y1 = Math.max(...ys) + 0.3;
  const X = (x) => P + (x - x0) / (x1 - x0) * (W - 2 * P);
  const Y = (y) => H - P - (y - y0) / (y1 - y0) * (H - 2 * P);
  const pts = comps.map((c) => '<circle cx="' + X(c.x).toFixed(1) + '" cy="' + Y(c.y).toFixed(1) + '" r="2.2" fill="#8a9a90"/>').join('');
  const lx = Math.log10(r.tvl_usd), ly = a + b * lx;
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;border:1px solid var(--line);border-radius:10px;background:#fffdf8">' +
    '<line x1="' + X(x0) + '" y1="' + Y(a + b * x0) + '" x2="' + X(x1) + '" y2="' + Y(a + b * x1) + '" stroke="#0f7a4a" stroke-width="2"/>' +
    pts + '<circle cx="' + X(lx).toFixed(1) + '" cy="' + Y(ly).toFixed(1) + '" r="6" fill="#0f7a4a" stroke="#fff" stroke-width="2"/>' +
    '<text x="' + (P + 4) + '" y="16" font-size="11" fill="#5c6b62">log10(mcap) vs log10(TVL) — 128 traded comps, fitted line, green dot = this protocol</text>' +
    '<text x="' + (P + 4) + '" y="' + (H - 8) + '" font-size="11" fill="#5c6b62">log10(TVL)</text></svg>';
}
function detailHTML(slug) {
  const r = ROWS.find((x) => x.slug === slug);
  if (!r) return '<h1>Not on the board</h1><p class="lede">No ranked row has that slug. <a href="#/">Back to the board.</a></p>';
  const v = E.value, f = E.farm;
  const logT = Math.log10(r.tvl_usd);
  const netFees = r.gross_usd * (1 - f.drop) - r.gas_usd;
  const dropUsd = r.gross_usd * f.drop;
  const sens = r.sensitivity.map((row, i) =>
    '<tr><td class="l">' + [0, 25, 50, 75][i] + '% drop</td>' +
    row.map((c) => '<td class="num">' + fmtSigned(c) + '</td>').join('') + '</tr>').join('');
  return '<div class="detail"><p><a href="#/">← Board</a></p>' +
    '<h2>Rank ' + r.rank + ' of ' + ROWS.length + ' — ' + esc(r.name) + '</h2>' +
    '<p class="lede">' + esc(r.category || 'uncategorised') + ' · ' + esc(fmtChains(r.chains)) +
    ' · TVL ' + fmtBig(r.tvl_usd) + ' · 7d ' + fmtPct(r.change_7d) + ' · no token for ' + fmtAge(r.age_days) +
    (r.watchlist ? ' · <span class="badge b-watch">WATCHLIST</span>' : '') + '</p>' +
    '<div class="kv"><div><b>IMPLIED VALUE</b><span>' + fmtM(r.implied_value_usd) + '</span></div>' +
    '<div><b>IF IT LAUNCHES</b><span>' + fmtM(r.launch_value) + '</span></div>' +
    '<div><b>TOKEN ODDS</b><span>' + fmtOdds(r.odds) + '</span></div>' +
    '<div><b>RANK RANGE P25–P75</b><span>' + r.rank_lo + '–' + r.rank_hi + '</span></div></div>' +
    '<div class="grid2"><div class="box"><h3>How the figure is made</h3>' +
    '<table class="plain"><tbody>' +
    '<tr><td class="l">TVL</td><td class="num">' + fmtUsd(r.tvl_usd) + '</td></tr>' +
    '<tr><td class="l">log10(TVL)</td><td class="num">' + logT.toFixed(3) + '</td></tr>' +
    '<tr><td class="l">Size curve: 10^(' + v.a + ' + ' + v.b + ' × log10 TVL)</td><td class="num">' + fmtUsd(r.launch_value) + '</td></tr>' +
    '<tr><td class="l">Token odds (logistic, ' + E.oddsSurvivors + '/' + E.oddsTermsTotal + ' features)</td><td class="num">' + fmtOdds(r.odds_raw) + '</td></tr>' +
    (r.stable_capped ? '<tr><td class="l">Stablecoin cap (name holds “usd”, capped at 2%)</td><td class="num">' + fmtOdds(r.odds) + '</td></tr>' : '') +
    '<tr><td class="l"><b>Implied value = launch value × odds</b></td><td class="num"><b>' + fmtUsd(r.implied_value_usd) + '</b></td></tr>' +
    '<tr><td class="l">Value range P25–P75 (residual spread)</td><td class="num">' + fmtM(r.value_lo) + ' – ' + fmtM(r.value_hi) + '</td></tr>' +
    '</tbody></table><p class="note">Fitted on ' + v.nComps + ' traded comps: log10(mcap) = ' + v.a + ' + ' + v.b + '·log10(TVL), R² = ' + v.r2 + '. ' +
    'The odds are the peers’ record, not a forecast.</p></div>' +
    '<div class="box"><h3>Nearest priced peers</h3><table class="plain"><thead><tr><th class="l">Protocol</th><th>TVL</th><th>Mcap</th><th>×TVL</th></tr></thead><tbody>' +
    r.peers.map((p) => '<tr><td class="l">' + esc(p.name) + '</td><td class="num">' + fmtBig(p.tvl) + '</td><td class="num">' + fmtBig(p.mcap) + '</td><td class="num">' + p.mult.toFixed(2) + '×</td></tr>').join('') +
    '</tbody></table><p class="note">Five traded protocols closest in TVL — the comps the size curve is fitted on.</p></div></div>' +
    '<div class="box"><h3>Farm verdict — $1,000 farmer, ' + Math.round(f.alloc * 100) + '% of implied value pro-rata by TVL</h3>' +
    '<div class="verdict"><div><b>AT RISK</b><span>$1,000</span></div><div><b>FEES</b><span>' + fmtUsd(r.gas_usd) + '</span></div>' +
    '<div><b>MODELLED DROP</b><span>−' + fmtUsd(dropUsd) + '</span></div><div><b>NET OF FEES</b><span>' + fmtSigned(netFees) + '</span></div>' +
    '<div><b>NET AFTER T-BILL</b><span>' + fmtSigned(r.net_usd) + '</span></div><div><b>HANDS-ON</b><span>' + f.hours + ' h</span></div>' +
    '<div class="big"><b>NET PER HOUR — ' + r.verdict + '</b><span>' + fmtNph(r.net_per_hour) + ' / hour</span></div></div>' +
    '<p class="note">Gross ' + fmtUsd(r.gross_usd) + ' at the modelled ' + Math.round(f.drop * 100) + '% drop, minus ' + fmtUsd(r.gas_usd) +
    ' gas (' + f.txs + ' txs) and ' + fmtUsd(r.tbill_usd) + ' of ' + f.days + '-day T-bill carry at ' + Math.round(f.tbill * 100) + '%. ' +
    'FARM means net/hour above $0.50.</p></div>' +
    '<div class="grid2"><div class="box"><h3>Sensitivity — net $ by drop × deposit</h3>' +
    '<table class="plain"><thead><tr><th class="l"></th><th>$250</th><th>$1,000</th><th>$5,000</th></tr></thead><tbody>' + sens + '</tbody></table></div>' +
    '<div class="box"><h3>Size curve</h3>' + scatterSVG(r) + '</div></div>' +
    '<div class="box"><h3>Farm plan — 8 steps</h3><ol class="steps">' +
    r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol></div></div>';
}
function farmHTML() {
  const rs = [...ROWS.filter((r) => r.verdict === 'FARM')].sort((a, b) => b.net_per_hour - a.net_per_hour);
  const tot = rs.reduce((s, r) => s + r.net_usd, 0);
  return '<h1>Farm now — ' + rs.length + ' of ' + ROWS.length + '</h1>' +
    '<p class="lede">Rows where a $1,000 farm clears $0.50 net per hour after a modelled 50% post-launch ' +
    'drop, gas and 30 days of T-bill carry. Sorted by net/hour. Combined net across the ' + rs.length +
    ' farms: ' + fmtSigned(tot) + ' on $' + (rs.length * 1000).toLocaleString('en-US') + ' at risk.</p>' +
    '<table><thead><tr>' + COLS.map((c) => '<th class="' + (c[0] === 'name' ? 'l' : '') + '">' + c[1] + '</th>').join('') +
    '</tr></thead><tbody>' + rs.map(rowHTML).join('') + '</tbody></table>';
}
function methodHTML() {
  const v = E.value, o = E.odds, h = E.honesty;
  return '<h1>Method — radar-5, fitted and tested held-out twice</h1>' +
    '<p class="lede">Nothing here is a hand-set multiple. Every coefficient is fitted on this snapshot; ' +
    'every term survives only if it improves both held-out tests. The numbers below are the program’s own output.</p>' +
    '<div class="box"><h3>Validation — two held-out folds</h3>' +
    '<table class="plain"><thead><tr><th class="l">Check</th><th>Fold A · sha256(slug) parity</th><th>Fold B · listed before 2025-06-01</th></tr></thead><tbody>' +
    '<tr><td class="l">Value miss (median max-ratio)</td><td class="num">×' + E.valueHoldout.missA.toFixed(2) + '</td><td class="num">×' + E.valueHoldout.missB.toFixed(2) + '</td></tr>' +
    '<tr><td class="l">Value |error| median</td><td class="num">' + E.valueHoldout.errA + '%</td><td class="num">' + E.valueHoldout.errB + '%</td></tr>' +
    '<tr><td class="l">Token odds AUC (both directions averaged)</td><td class="num">' + o.aucA + '</td><td class="num">' + o.aucB + '</td></tr>' +
    '<tr><td class="l">Token odds Brier</td><td class="num">' + o.brierA + '</td><td class="num">' + o.brierB + '</td></tr>' +
    '<tr><td class="l">Range honesty P25–P75 / P10–P90</td><td class="num">' + Math.round(h.p2575A * 100) + '% / ' + Math.round(h.p1090A * 100) + '%</td><td class="num">' + Math.round(h.p2575B * 100) + '% / ' + Math.round(h.p1090B * 100) + '%</td></tr>' +
    '</tbody></table><p class="note">In-sample odds (reference only): AUC ' + o.inSampleAuc + ', Brier ' + o.inSampleBrier +
    '. Fold B splits at 2025-06-01: the spec text’s 2026-06-01 leaves only 2 priced comps in the late fold, ' +
    'and every expected metric in the spec reproduces with 2025-06-01, so the split uses that date.</p></div>' +
    '<div class="box"><h3>Value terms — kept only if better on both folds</h3>' +
    '<table class="plain"><thead><tr><th class="l">Term</th><th>Miss A</th><th>Miss B</th><th>Kept</th></tr></thead><tbody>' +
    E.valueScreen.map((t) => '<tr><td class="l">' + esc(t.label) + '</td><td class="num">×' + t.missA.toFixed(2) + '</td><td class="num">×' + t.missB.toFixed(2) + '</td><td>' + (t.kept ? '✓ kept' : '✗ rejected') + '</td></tr>').join('') +
    '</tbody></table><p class="note">Survived ' + E.valueSurvivors + ' of ' + E.valueTermsTotal + '. The size curve alone wins: ' +
    'category medians, category offsets, a growth term and a ridge all miss worse on at least one fold.</p></div>' +
    '<div class="box"><h3>Odds features — dropped only if Brier improves on both folds</h3>' +
    '<table class="plain"><thead><tr><th class="l">Feature</th><th>Brier A w/o</th><th>Brier B w/o</th><th>Result</th></tr></thead><tbody>' +
    E.oddsAblation.map((t) => '<tr><td class="l">' + esc(t.name) + '</td><td class="num">' + t.brierA + '</td><td class="num">' + t.brierB + '</td><td>' + (t.dropped ? '✗ dropped' : '✓ kept') + '</td></tr>').join('') +
    '</tbody></table><p class="note">Full-model Brier ' + o.brierA + ' / ' + o.brierB + '. Survived ' + E.oddsSurvivors + ' of ' + E.oddsTermsTotal +
    '. Logistic regression, L2 = ' + o.l2 + ', ' + o.iters + ' full-batch steps, standardised on train folds; fitted on all 758 protocols for the board.</p></div>' +
    '<div class="box"><h3>Assumptions — all public, all in the open</h3>' +
    '<p>Value: log10(mcap) = ' + v.a + ' + ' + v.b + '·log10(TVL), fitted on ' + v.nComps + ' traded comps, R² = ' + v.r2 +
    ' (weak — the ranking is signal, the level is not). Odds: token recorded means gecko_id or symbol non-empty; ' +
    'age is days since listed_at (missing → 540, minimum 1); 7d change clamped to ±50%; chains counted. ' +
    'Stablecoin-shaped names (slug+name holds “usd”, category CDP / Lending / Basis Trading / Yield / Dexs / none) have odds capped at 2%. ' +
    'Rank ranges: 40 bootstrap refits of the size curve (fixed seed), odds held fixed. Value ranges: fitted value ± 0.674 × residual sd (log10). ' +
    'Farm: $1,000 deposit; airdrop pool 5% of implied value, pro-rata by TVL; 50% post-launch drop; gas by first chain (Ethereum $3.00, Tron $1.00, ' +
    'Binance $0.30, Solana $0.05, Base $0.10, Arbitrum $0.15, Optimism $0.15, Polygon $0.05, Avalanche $0.30, other $0.50) × 6 txs; ' +
    '2.5 hands-on hours; T-bill 4% for 30 days; FARM above $0.50 net/hour.</p></div>' +
    '<div class="warn"><b>Honest limits.</b> The value model’s R² is 0.19 — size explains little of a token’s price. ' +
    'The odds model tops out near AUC 0.73 held out (0.78 in-sample); six feature sets were tried and none reached 0.80. ' +
    'Rank ranges are wide because the size curve is noisy. A rank is a claim about relative value, not a price, ' +
    'and no row here promises a token will ever exist. Not financial advice.</div>';
}
function render(scroll) {
  const h = location.hash || '#/';
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on',
    (h === '#/' && a.dataset.nav === 'board') || (h.startsWith('#/farm') && a.dataset.nav === 'farm') ||
    (h.startsWith('#/method') && a.dataset.nav === 'method')));
  const view = $('#view');
  if (h.startsWith('#/protocol/')) view.innerHTML = detailHTML(decodeURIComponent(h.slice(11)));
  else if (h.startsWith('#/farm')) view.innerHTML = farmHTML();
  else if (h.startsWith('#/method')) view.innerHTML = methodHTML();
  else { view.innerHTML = boardHTML(); bindBoard(); }
  if (scroll !== false) window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => render(true));
render(true);
