// Token Radar radar-11 dashboard — deterministic, no network calls.
// Cover: six-slot evidence strip + 6 KPIs + right-hand "How a launch is priced" panel.
// Audit page: four OOS split cards + browser refit control + per-protocol LOO table.
// Farm page: $100K book + full FARM ledger + deposit/drawdown/holding sliders (live recompute).
const D = window.TOKEN_RADAR;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt$ = (n) => '$' + Math.round(n).toLocaleString('en-US');
const fmtM = (n) => '$' + (n / 1e6).toFixed(1) + 'M';
const pct = (x) => (x * 100).toFixed(0) + '%';
const l10 = Math.log10;
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const V = D.validation, Q = D.quad;
function scatterSVG(points, quad, w = 320, h = 220) { // points: [{x: log10TVL, y: log10mcap}]
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs) - .1, x1 = Math.max(...xs) + .1, y0 = Math.min(...ys) - .3, y1 = Math.max(...ys) + .3;
  const X = (x) => 34 + (x - x0) / (x1 - x0) * (w - 44), Y = (y) => h - 24 - (y - y0) / (y1 - y0) * (h - 34);
  let s = `<svg class="scatter" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/>`;
  for (let g = 0; g <= 4; g++) { const gy = y0 + (y1 - y0) * g / 4; s += `<line x1="34" y1="${Y(gy)}" x2="${w - 10}" y2="${Y(gy)}" stroke="#eee"/><text x="30" y="${Y(gy) + 3}" font-size="8" text-anchor="end" fill="#888">${gy.toFixed(1)}</text>`; }
  for (let g = 0; g <= 4; g++) { const gx = x0 + (x1 - x0) * g / 4; s += `<text x="${X(gx)}" y="${h - 8}" font-size="8" text-anchor="middle" fill="#888">${gx.toFixed(1)}</text>`; }
  let path = '';
  for (let i = 0; i <= 40; i++) { const x = x0 + (x1 - x0) * i / 40; const y = quad.beta[0] + quad.beta[1] * x + quad.beta[2] * x * x; path += (i ? 'L' : 'M') + X(x).toFixed(1) + ',' + Y(y).toFixed(1); }
  s += `<path d="${path}" fill="none" stroke="#1f7a4d" stroke-width="2"/>`;
  for (const p of points) s += `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="2.2" fill="#0b6e99" opacity=".65"/>`;
  s += `<text x="36" y="12" font-size="9" fill="#5c6672">log10 market cap vs log10 TVL — ${points.length} priced comps, fitted quad</text></svg>`;
  return s;
}
function tabs(active) {
  const t = [['#/', 'RANKED BOARD ' + D.meta.counts.ranked], ['#/farm', 'FARM ' + V.farmCount], ['#/audit', 'AUDIT'], ['#/trades', 'ALREADY TRADES ' + D.meta.counts.alreadyTrades], ['#/setaside', 'SET ASIDE ' + D.meta.counts.setAside], ['#/method', 'METHODOLOGY']];
  return '<div class="tabs">' + t.map(([h, l]) => `<a href="${h}" class="${h === active ? 'on' : ''}">${l}</a>`).join('') + '</div>';
}
function cover() {
  const dated = D.comps.filter((c) => c.listedAt);
  const pts = dated.map((c) => ({ x: l10(c.tvl), y: l10(c.mcap) }));
  const k = `<div class="kpis">
    <div class="kpi"><b>&times;${V.missA.toFixed(2)} / &times;${V.missB.toFixed(2)}</b><span>OUT-OF-SAMPLE MISS (folds A / B)</span></div>
    <div class="kpi"><b>&times;${V.loo.toFixed(2)}</b><span>LEAVE-ONE-OUT ERROR (95 dated)</span></div>
    <div class="kpi"><b>&times;${V.boardLoo.toFixed(2)}</b><span>BOARD-LIKE LOO (TVL &ge; $50M, listed &ge; 2023)</span></div>
    <div class="kpi"><b>${pct(V.honesty.p25)} &middot; ${pct(V.honesty.p10)}</b><span>RANGE HONESTY (P25 &middot; P90 coverage)</span></div>
    <div class="kpi"><b>${V.oddsA.brier.toFixed(3)} / ${V.oddsB.brier.toFixed(3)}</b><span>TOKEN-ODDS BRIER (folds A / B)</span></div>
    <div class="kpi"><b>${V.farmCount} / ${D.meta.counts.ranked}</b><span>WORTH FARMING (double gate)</span></div></div>`;
  return `<div class="cover"><div>
    <h1>Token Radar</h1>
    <p class="sub">758 protocols accounted for. ${D.meta.counts.ranked} ranked by implied value &times; fitted token odds. Watchlist ${D.meta.counts.watchlistCovered}/${D.meta.counts.watchlist}.</p>
    <div class="formula">${esc(D.formula)}</div>${k}
    <div class="strip">
      <span class="chip good">&#10003; Watchlist ${D.meta.counts.watchlistCovered}/${D.meta.counts.watchlist}</span>
      <span class="chip good">&#10003; Ledger ${D.meta.counts.total} = ${D.meta.counts.ranked} ranked + ${D.meta.counts.alreadyTrades} already trade + ${D.meta.counts.setAside} set aside</span>
      <span class="chip good">&#10003; Terms: value ${V.valueTermsKept}/${V.valueTermsTotal} &middot; odds ${V.oddsTermsKept}/${V.oddsTermsTotal}</span>
      <span class="chip good">&#10003; AUC ${V.oddsA.auc.toFixed(2)} / ${V.oddsB.auc.toFixed(2)}</span>
      <span class="chip">&#128200; Top: ${esc(V.top1.name)} ${fmtM(V.top1.implied)}</span>
      <span class="chip">Total implied ${fmtM(V.totalImplied)}</span>
    </div>
    <div class="note"><b>Ranking is signal, the level is not.</b> Leave-one-out error &times;${V.loo.toFixed(2)}; paired bootstrap 95% CI on the improvement over the dated95 baseline: [${D.noise.looCI.ciLo}, ${D.noise.looCI.ciHi}], P(better)=${D.noise.looCI.pBetter}. The point estimate beats #10&rsquo;s 3.11&times;, statistical significance is NOT reached. R&sup2; &asymp; 0.18: TVL and category explain about a fifth of launch value; the rest is noise.</div>
  </div>
  <div class="panel"><h3>HOW A LAUNCH IS PRICED</h3>
    ${scatterSVG(pts, Q)}
    <p>Each dot is a protocol that already trades (95 with a listing date). The green curve is the quadratic size curve fitted on them: log10(mcap) = ${Q.beta[0].toFixed(3)} + ${Q.beta[1].toFixed(3)}&middot;log10(TVL) + ${Q.beta[2].toFixed(3)}&middot;log10(TVL)&sup2;, R&sup2;=${Q.r2.toFixed(3)}, &sigma;=${Q.sigma.toFixed(3)} dex, n=${Q.n}.</p>
    <p>A launch&rsquo;s value is the average of this curve and the median multiple of its 12 nearest priced peers, multiplied by its fitted odds of ever launching a token. No names are hardcoded: the same rule prices all ${D.meta.counts.ranked} rows.</p>
    <p>See the <a href="#/audit">Audit page</a> for the four held-out splits and the per-protocol misses &mdash; and refit the curve yourself in the browser.</p>
  </div></div>`;
}
function ledgerBar() {
  const M = D.meta.counts;
  return `<p class="small">Ledger: ${M.total} screened &middot; ${M.alreadyTrades} already trade &middot; ${M.setAside} set aside &middot; ${M.ranked} ranked. Never ranked: bridges, canonical bridges, liquid (re)staking, restaked BTC, CEX products, wrapped/staked products, version markers (V2/V3/2.0), exchange-name products.</p>`;
}

// ---------- board ----------
let sortKey = 'rank', sortDir = 1, filterText = '', compare = [];
function boardView() {
  let rows = D.rows;
  if (filterText) { const q = filterText.toLowerCase(); rows = rows.filter((r) => (r.name + ' ' + r.slug + ' ' + r.category).toLowerCase().includes(q)); }
  rows = [...rows].sort((a, b) => { const x = a[sortKey], y = b[sortKey]; return (x < y ? -1 : x > y ? 1 : 0) * sortDir; });
  const th = (k, l, num) => `<th class="${num ? 'num' : ''}" onclick="sortBy('${k}')">${l}${sortKey === k ? (sortDir > 0 ? ' &#9650;' : ' &#9660;') : ''}</th>`;
  const tr = rows.map((r) => `<tr><td>${r.rank}</td><td><a href="#/protocol/${r.slug}">${esc(r.name)}</a></td><td>${esc(r.category)}</td>
    <td class="num">${fmtM(r.tvl)}</td><td class="num">${r.chg7d == null ? '—' : (r.chg7d > 0 ? '+' : '') + r.chg7d.toFixed(1) + '%'}</td>
    <td class="num"><b>${fmtM(r.implied)}</b></td><td class="num">${fmtM(r.valueLo)}–${fmtM(r.valueHi)}</td>
    <td class="num">${pct(r.odds)}</td><td class="num">${r.netH > 0 ? '+' : ''}$${r.netH.toFixed(2)}</td>
    <td class="${r.verdict === 'FARM' ? 'good' : 'bad'}"><b>${r.verdict}</b></td>
    <td><input type="checkbox" ${compare.includes(r.slug) ? 'checked' : ''} onchange="toggleCompare('${r.slug}')" ${compare.length >= 3 && !compare.includes(r.slug) ? 'disabled' : ''}></td></tr>`).join('');
  let cmp = '';
  if (compare.length) {
    const cs = compare.map((s) => D.rows.find((r) => r.slug === s));
    cmp = `<h3>Compare ${compare.length} — implied value, odds, net $/hour</h3><table><tr><th></th>${cs.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr>
    <tr><td>Implied value</td>${cs.map((c) => `<td class="num">${fmtM(c.implied)}</td>`).join('')}</tr>
    <tr><td>Token odds</td>${cs.map((c) => `<td class="num">${pct(c.odds)}</td>`).join('')}</tr>
    <tr><td>Net $/hour</td>${cs.map((c) => `<td class="num">$${c.netH.toFixed(2)}</td>`).join('')}</tr>
    <tr><td>Stress net $/hour</td>${cs.map((c) => `<td class="num">$${c.stressNetH.toFixed(2)}</td>`).join('')}</tr>
    <tr><td>Worst-case loss</td>${cs.map((c) => `<td class="num">$${c.worst.toFixed(2)}</td>`).join('')}</tr>
    <tr><td>Verdict</td>${cs.map((c) => `<td class="${c.verdict === 'FARM' ? 'good' : 'bad'}">${c.verdict}</td>`).join('')}</tr></table>`;
  }
  return cover() + tabs('#/') + `<div class="card">
    <p><input type="text" placeholder="Filter by name, slug or category…" value="${esc(filterText)}" oninput="filterText=this.value;render()" style="width:320px"> <span class="small">${rows.length} rows shown</span></p>
    <table><tr>${th('rank', '#')}${th('name', 'Protocol')}${th('category', 'Category')}${th('tvl', 'TVL', 1)}${th('chg7d', '7D%', 1)}${th('implied', 'Implied value', 1)}${th('valueLo', 'P25–P90 range', 1)}${th('odds', 'Token odds', 1)}${th('netH', 'Net $/h', 1)}<th>Verdict</th><th>Compare</th></tr>${tr}</table>
    ${cmp}${ledgerBar()}</div>`;
}
window.sortBy = (k) => { if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = k === 'rank' ? 1 : -1; } render(); };
window.toggleCompare = (s) => { compare = compare.includes(s) ? compare.filter((x) => x !== s) : [...compare, s].slice(0, 3); render(); };
// ---------- protocol detail ----------
// launch value at TVL x m, recomputed in the browser with the server's rule:
// dated95 quadratic + peer-median k=12 over dated comps only, log-average.
function launchAt(r, m) {
  const dated = D.comps.filter((c) => c.listedAt);
  const x = l10(r.tvl * m);
  const quad = Q.beta[0] + Q.beta[1] * x + Q.beta[2] * x * x;
  const peers = dated.map((c) => ({ d: Math.abs(l10(c.tvl) - x), mult: c.mcap / c.tvl })).sort((a, b) => a.d - b.d).slice(0, 12);
  const peer = l10(r.tvl * m * med(peers.map((p) => p.mult)));
  return Math.pow(10, (quad + peer) / 2);
}
function detailView(slug) {
  const r = D.rows.find((x) => x.slug === slug);
  if (!r) return tabs('#/') + '<div class="card"><p>Unknown protocol.</p></div>';
  const peers = D.comps.filter((c) => c.slug !== slug).map((c) => ({ ...c, d: Math.abs(l10(c.tvl) - l10(r.tvl)) })).sort((a, b) => a.d - b.d).slice(0, 5);
  const pts = D.comps.filter((c) => c.listedAt).map((c) => ({ x: l10(c.tvl), y: l10(c.mcap) }));
  const steps = r.steps.map((s, i) => `<li>${esc(s)}</li>`).join('');
  const sens = [[0.5, 'TVL halved'], [1, 'TVL as-is'], [2, 'TVL doubled']].map(([m, l]) => {
    const launch = launchAt(r, m); return `<tr><td>${l}</td><td class="num">${fmtM(launch)}</td><td class="num">${pct(r.odds)}</td><td class="num">${fmtM(launch * r.odds)}</td></tr>`;
  }).join('');
  return tabs('#/') + `<div class="card">
    <h2>${esc(r.name)} <span class="small">#${r.rank} &middot; rank range ${r.rankLo}–${r.rankHi} &middot; ${esc(r.category)} &middot; TVL ${fmtM(r.tvl)}</span></h2>
    <h3>HOW THE FIGURE IS MADE</h3>
    <p>Launch value ${fmtM(r.launch)} &times; token odds ${pct(r.odds)} = implied <b>${fmtM(r.implied)}</b>. P25–P90 range ${fmtM(r.valueLo)}–${fmtM(r.valueHi)} (fit &plusmn;0.674&sigma; / &plusmn;1.645&sigma;, &sigma;=${Q.sigma.toFixed(3)} dex). Age ${r.ageDays} days. 7-day change ${r.chg7d == null ? 'n/a' : r.chg7d.toFixed(1) + '%'}. Chains: ${esc(r.chains.join(', '))}.</p>
    <h3>NEAREST PRICED PEERS (by TVL)</h3>
    <table><tr><th>Peer</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Multiple</th></tr>
    ${peers.map((p) => `<tr><td>${esc(p.slug)}</td><td class="num">${fmtM(p.tvl)}</td><td class="num">${fmtM(p.mcap)}</td><td class="num">${(p.mcap / p.tvl).toFixed(2)}&times;</td></tr>`).join('')}</table>
    <h3>FARM VERDICT — <span class="${r.verdict === 'FARM' ? 'good' : 'bad'}">${r.verdict}</span></h3>
    <p>Base net $${r.net.toFixed(2)} on $1,000 (gross $${r.gross.toFixed(2)} &times; 50% haircut − $${r.gas.toFixed(2)} gas − $3.29 T-bill) &rarr; <b>$${r.netH.toFixed(2)}/hour</b> over 2.5 h hands-on. Stress (75% haircut): $${r.stressNetH.toFixed(2)}/hour. Worst case if no token ever launches: lose $${r.worst.toFixed(2)}.</p>
    <h3>SENSITIVITY — TVL moves, odds fixed</h3>
    <table><tr><th>Scenario</th><th class="num">Launch value</th><th class="num">Odds</th><th class="num">Implied</th></tr>${sens}</table>
    <h3>WHAT-IF — move the sliders, the figure recomputes in your browser</h3>
    <p class="ctl">TVL multiplier <input type="range" min="25" max="400" value="100" id="wi-tvl" oninput="whatIf('${r.slug}')"> <span id="wi-tvl-v">1.00&times;</span> &nbsp; 7-day growth <input type="range" min="-30" max="30" value="${r.chg7d == null ? 0 : Math.round(r.chg7d)}" id="wi-g" oninput="whatIf('${r.slug}')"> <span id="wi-g-v">${r.chg7d == null ? 0 : Math.round(r.chg7d)}%</span></p>
    <p id="wi-out">Implied value at current inputs: <b>${fmtM(r.implied)}</b></p>
    <h3>FARM PLAN — $1,000, 30 days, 2.5 h hands-on</h3><ol>${steps}</ol>
    <h3>SIZE CURVE — where this protocol sits</h3>${scatterSVG(pts, Q)}
    <p><a href="#/">&#8592; Back to the board</a></p></div>`;
}
window.whatIf = (slug) => {
  const r = D.rows.find((x) => x.slug === slug);
  const m = +$('#wi-tvl').value / 100, g = +$('#wi-g').value;
  $('#wi-tvl-v').textContent = m.toFixed(2) + '×'; $('#wi-g-v').textContent = g + '%';
  const launch = launchAt(r, m);
  $('#wi-out').innerHTML = `Implied value at TVL ${m.toFixed(2)}&times;, 7d ${g}%: <b>${fmtM(launch * r.odds)}</b> (launch ${fmtM(launch)} &times; odds ${pct(r.odds)}; growth enters the odds model only, not the size curve)`;
};

// ---------- farm view: $100K book + full FARM ledger + sliders ----------
let farmDep = 1000, farmDd = 0, farmHold = 30;
function farmView() {
  const B = D.book, FB = D.farmBook;
  const rows = D.rows.filter((r) => r.verdict === 'FARM').sort((a, b) => b.netH - a.netH);
  const tr = rows.map((r) => farmRowHtml(r)).join('');
  return tabs('#/farm') + `<div class="card">
    <h2>$100K diversified book</h2>
    <p>8 picks, max 2 per category, $12,500 each. Capital ${money(B.capital)} &middot; expected gross ${money(B.gross)} &middot; book net ${money(B.net)} &middot; ${B.hours} h hands-on &middot; <b>$${B.netPerHour.toFixed(2)}/hour</b>. Picks: ${B.picks.map((s) => esc(s)).join(', ')}.</p>
    <h2>Full FARM ledger — every row that passes the double gate</h2>
    <p class="small">Each line is a $1,000 farmer: 5% airdrop share, 50% base haircut, gas per first chain &times; 6 tx, 2.5 h hands-on, T-bill 4%/30d. Verdict needs base net/hour &gt; $0.50 AND stress net/hour &gt; $0 (stress = 75% haircut).</p>
    <p class="ctl">Deposit <input type="range" min="100" max="10000" step="100" value="${farmDep}" id="fm-dep" oninput="farmRecompute()"> <span id="fm-dep-v">${money(farmDep)}</span>
    &nbsp; Extra drawdown <input type="range" min="0" max="90" value="${farmDd}" id="fm-dd" oninput="farmRecompute()"> <span id="fm-dd-v">${farmDd}%</span>
    &nbsp; Holding period <input type="range" min="7" max="180" value="${farmHold}" id="fm-hold" oninput="farmRecompute()"> <span id="fm-hold-v">${farmHold} days</span></p>
    <p id="fm-sum"><b>Ledger at $1,000 / 0% / 30d:</b> ${FB.summary.rows} rows &middot; capital ${money(FB.summary.capital)} &middot; expected ${money(FB.summary.expected)} &middot; book net ${money(FB.summary.bookNet)} &middot; ${FB.summary.hours} h &middot; $${FB.summary.netPerHour.toFixed(2)}/hour</p>
    <table><tr><th>#</th><th>Protocol</th><th>Category</th><th class="num">Capital</th><th class="num">Expected</th><th class="num">Net</th><th class="num">Hours</th><th class="num">Net $/h</th><th class="num">Stress $/h</th><th>Verdict</th></tr><tbody id="fm-body">${tr}</tbody></table>
    <p class="small">Sliders recompute every line in your browser from the row&rsquo;s gross and gas: net = gross&times;0.5 &minus; gas &minus; T-bill(deposit, days); stress = gross&times;0.25&times;(1&minus;drawdown) &minus; gas &minus; T-bill; hours scale with holding days.</p>
    ${ledgerBar()}</div>`;
}
function farmRowHtml(r, dep, dd, hold) {
  dep = dep == null ? farmDep : dep; dd = dd == null ? farmDd : dd; hold = hold == null ? farmHold : hold;
  const grossD = r.gross * dep / 1000;
  const tbill = dep * 0.04 * hold / 365;
  const net = grossD * 0.5 - r.gas - tbill;
  const stress = grossD * 0.25 * (1 - dd / 100) - r.gas - tbill;
  const hrs = 2.5 * hold / 30;
  const netH = net / hrs, stressH = stress / hrs;
  const v = (netH > 0.50 && stressH > 0) ? 'FARM' : 'SKIP';
  return `<tr><td>${r.rank}</td><td><a href="#/protocol/${r.slug}">${esc(r.name)}</a></td><td>${esc(r.category)}</td>
    <td class="num">${money(dep)}</td><td class="num">${money(grossD)}</td><td class="num">${money(net)}</td><td class="num">${hrs.toFixed(1)}</td>
    <td class="num">$${netH.toFixed(2)}</td><td class="num">$${stressH.toFixed(2)}</td><td class="${v === 'FARM' ? 'good' : 'bad'}"><b>${v}</b></td></tr>`;
}
window.farmRecompute = () => {
  farmDep = +$('#fm-dep').value; farmDd = +$('#fm-dd').value; farmHold = +$('#fm-hold').value;
  $('#fm-dep-v').textContent = money(farmDep); $('#fm-dd-v').textContent = farmDd + '%'; $('#fm-hold-v').textContent = farmHold + ' days';
  const rows = D.rows.filter((r) => r.verdict === 'FARM').sort((a, b) => b.netH - a.netH);
  $('#fm-body').innerHTML = rows.map((r) => farmRowHtml(r)).join('');
  let net = 0, gross = 0, keep = 0;
  for (const r of rows) {
    const grossD = r.gross * farmDep / 1000, tbill = farmDep * 0.04 * farmHold / 365;
    const n = grossD * 0.5 - r.gas - tbill, s = grossD * 0.25 * (1 - farmDd / 100) - r.gas - tbill;
    const hrs = 2.5 * farmHold / 30;
    if (n / hrs > 0.50 && s / hrs > 0) { keep++; net += n; gross += grossD; }
  }
  const hrs = rows.length * 2.5 * farmHold / 30;
  $('#fm-sum').innerHTML = `<b>Ledger at ${money(farmDep)} / ${farmDd}% / ${farmHold}d:</b> ${keep} of ${rows.length} rows still pass the gate &middot; capital ${money(rows.length * farmDep)} &middot; expected ${money(gross)} &middot; book net ${money(net)} &middot; ${hrs.toFixed(1)} h &middot; $${(net / hrs).toFixed(2)}/hour`;
};
// ---------- audit view: split cards + browser refit + per-protocol LOO table ----------
let refitResult = null;
function auditView() {
  const cards = D.audit.map((c) => `<div class="audit"><b>&times;${c.miss.toFixed(2)}</b><span>Fold ${c.fold} ${c.dir} &middot; value n=${c.nValue}, odds n=${c.nOdds}</span><span>AUC ${c.auc.toFixed(3)} &middot; Brier ${c.brier.toFixed(3)}</span></div>`).join('');
  const looRows = D.looTable.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td class="num">${fmtM(r.tvl)}</td><td class="num">${fmtM(r.mcap)}</td><td class="num">&times;${r.err.toFixed(2)}</td></tr>`).join('');
  return tabs('#/audit') + `<div class="card">
    <h2>Calibration 92 — the model, audited in public</h2>
    <p>A radar that will not show its misses has not earned its hits. Four held-out splits, final model, no cherry-picking: every split below is the model trained on one half and tested on the other.</p>
    <div class="grid4">${cards}</div>
    <h3>Refit it here — refit()</h3>
    <p class="small">Recompute the size curve in your browser from the 128 priced comps in this page. Change the fit set, the peer count, or the growth term and see the LOO error and how many of the 201 board ranks move. This table is a browser refit, not board.json.</p>
    <div class="refit">
      <label>Fit set <select id="rf-set"><option value="dated">dated95 (has listing date)</option><option value="all">all 128 priced</option></select></label>
      <label>Peer k <select id="rf-k"><option>8</option><option selected>12</option><option>16</option></select></label>
      <label><input type="checkbox" id="rf-growth"> add 7-day growth term</label>
      <button onclick="refit()">Refit in browser</button>
    </div>
    <p id="rf-out">${refitResult || 'Server fit: quad on dated95, peer k=12, no growth term. LOO &times;' + V.loo.toFixed(2) + ' &middot; board-like LOO &times;' + V.boardLoo.toFixed(2) + ' &middot; 0 of 201 rows changed rank (this is the server board).'}</p>
    <h3>Per-protocol leave-one-out error — 95 dated comps, worst first</h3>
    <table><tr><th>#</th><th>Protocol</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">LOO error</th></tr>${looRows}</table>
    <h3>What was tried and rejected</h3>
    <table><tr><th>Candidate</th><th class="num">Fold A</th><th class="num">Fold B</th><th class="num">LOO</th><th>Verdict</th></tr>
    ${D.noise.candidates.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">&times;${c.a.toFixed(2)}</td><td class="num">&times;${c.b.toFixed(2)}</td><td class="num">&times;${c.loo.toFixed(2)}</td><td>${esc(c.verdict)}</td></tr>`).join('')}</table>
    <p class="small">${esc(D.noise.bootstrap)}</p></div>`;
}
function solve3b(A, b) { // 3x3 solve for the browser refit
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) { let piv = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r; [M[c], M[piv]] = [M[piv], M[c]]; const d = M[c][c]; for (let r = 0; r < 3; r++) { if (r === c) continue; const f = M[r][c] / d; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; } }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}
function olsQuadB(xs, ys) {
  const S = new Array(9).fill(0), T = [0, 0, 0];
  for (let i = 0; i < xs.length; i++) { const xp = [1, xs[i], xs[i] * xs[i]]; for (let r = 0; r < 3; r++) { T[r] += xp[r] * ys[i]; for (let c = 0; c < 3; c++) S[r * 3 + c] += xp[r] * xp[c]; } }
  return solve3b([[S[0], S[1], S[2]], [S[3], S[4], S[5]], [S[6], S[7], S[8]]], T);
}
window.refit = () => {
  const set = $('#rf-set').value, k = +$('#rf-k').value, growth = $('#rf-growth').checked;
  const train = set === 'dated' ? D.comps.filter((c) => c.listedAt) : D.comps;
  const xs = train.map((c) => l10(c.tvl)), ys = train.map((c) => l10(c.mcap));
  const beta = olsQuadB(xs, ys);
  let bG = 0;
  if (growth) {
    const gx = train.map((c) => Math.max(-0.5, Math.min(0.5, (c.chg7d ?? 0) / 100)));
    const ry = train.map((c, i) => ys[i] - (beta[0] + beta[1] * xs[i] + beta[2] * xs[i] * xs[i]));
    bG = gx.reduce((s, x, i) => s + x * ry[i], 0) / Math.max(1e-9, gx.reduce((s, x) => s + x * x, 0));
  }
  const pred = (c, tr, bt) => {
    const x = l10(c.tvl);
    const peers = tr.filter((q) => q.slug !== c.slug).map((q) => ({ d: Math.abs(l10(q.tvl) - x), mult: q.mcap / q.tvl })).sort((a, b) => a.d - b.d).slice(0, k);
    const quad = bt[0] + bt[1] * x + bt[2] * x * x + (growth ? bG * Math.max(-0.5, Math.min(0.5, (c.chg7d ?? 0) / 100)) : 0);
    return (quad + l10(c.tvl * med(peers.map((p) => p.mult)))) / 2;
  };
  const looErrs = train.map((c) => { const tr = train.filter((q) => q.slug !== c.slug); const bt = olsQuadB(tr.map((q) => l10(q.tvl)), tr.map((q) => l10(q.mcap))); return Math.abs(pred(c, tr, bt) - l10(c.mcap)); });
  const loo = Math.pow(10, med(looErrs));
  const refitBoard = D.rows.map((r) => ({ slug: r.slug, v: Math.pow(10, pred({ slug: r.slug, tvl: r.tvl, chg7d: r.chg7d }, train, beta)) * r.odds })).sort((a, b) => b.v - a.v);
  const rankMap = {}; refitBoard.forEach((v, i) => { rankMap[v.slug] = i + 1; });
  const changed = D.rows.filter((r) => rankMap[r.slug] !== r.rank).length;
  const top5 = refitBoard.slice(0, 5).map((v, i) => `${i + 1}. ${v.slug}`).join(', ');
  refitResult = `Browser refit: fit set ${set === 'dated' ? 'dated95' : 'all 128'} &middot; peer k=${k} &middot; growth term ${growth ? 'ON (slope ' + bG.toFixed(3) + ')' : 'off'}. Quad: ${beta.map((b) => b.toFixed(3)).join(', ')}. LOO &times;${loo.toFixed(2)} (server &times;${V.loo.toFixed(2)}) &middot; <b>${changed} of 201 rows changed rank</b> &middot; refit top 5: ${esc(top5)}. This table is a browser refit, not board.json.`;
  $('#rf-out').innerHTML = refitResult;
};

// ---------- trades / set-aside / method ----------
function tradesView() {
  const tr = D.alreadyTrades.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.category)}</td><td class="num">${fmtM(p.tvl)}</td><td class="num">${fmtM(p.mcap)}</td><td class="num">${(p.mcap / p.tvl).toFixed(2)}&times;</td></tr>`).join('');
  return tabs('#/trades') + `<div class="card"><h2>Already trades — ${D.alreadyTrades.length} protocols with a token</h2>
    <p class="small">These are not ranked: they already have a token, so there is no launch left to price. They are the comparables the size curve and the odds model are fitted on.</p>
    <table><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Multiple</th></tr>${tr}</table></div>`;
}
function setAsideView() {
  const tr = D.setAside.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.category)}</td><td class="num">${fmtM(p.tvl)}</td><td>${esc(p.reason)}</td></tr>`).join('');
  return tabs('#/setaside') + `<div class="card"><h2>Set aside — ${D.setAside.length} protocols never ranked</h2>
    <p class="small">Excluded by rule, not by opinion: bridges and canonical bridges, liquid (re)staking, restaked BTC, CEX products, wrapped/staked products, version markers (V2/V3/2.0 — V1/V12 are not version markers), exchange-name products.</p>
    <table><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th>Reason</th></tr>${tr}</table></div>`;
}
function methodView() {
  return tabs('#/method') + `<div class="card">
    <h2>Methodology</h2>
    <div class="formula">${esc(D.formula)}</div>
    <h3>Validation — held out twice, both directions</h3>
    <table><tr><th>Split</th><th class="num">Value miss</th><th class="num">Pooled miss</th><th class="num">Odds AUC</th><th class="num">Odds Brier</th></tr>
    <tr><td>Fold A (hash split)</td><td class="num">&times;${V.missA.toFixed(2)}</td><td class="num">&times;${V.pooledA.toFixed(2)}</td><td class="num">${V.oddsA.auc.toFixed(3)}</td><td class="num">${V.oddsA.brier.toFixed(3)}</td></tr>
    <tr><td>Fold B (time split, pre/post 2025-06-01)</td><td class="num">&times;${V.missB.toFixed(2)}</td><td class="num">&times;${V.pooledB.toFixed(2)}</td><td class="num">${V.oddsB.auc.toFixed(3)}</td><td class="num">${V.oddsB.brier.toFixed(3)}</td></tr>
    <tr><td>Leave-one-out (95 dated)</td><td class="num">&times;${V.loo.toFixed(2)}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>
    <tr><td>Board-like LOO (TVL &ge; $50M, listed &ge; 2023)</td><td class="num">&times;${V.boardLoo.toFixed(2)}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>
    <tr><td>Full-128 cross (every priced comp left out once)</td><td class="num">&times;${V.full128.toFixed(2)}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr></table>
    <p class="small">Range honesty: P25 coverage ${pct(V.honesty.p25)}, P90 coverage ${pct(V.honesty.p10)} (targets 50% / 90%).</p>
    <div class="warnbox"><b>Honest framing.</b> ${esc(D.noise.bootstrap)} R&sup2; &asymp; 0.18 — TVL and category explain about a fifth of launch value. The ranking is signal; the level is not a promise. This is not investment advice.</div>
    <h3>Value terms — 1 of 5 kept (size curve only)</h3>
    <table><tr><th>Candidate</th><th class="num">Fold A mean</th><th class="num">Fold B forward</th><th class="num">LOO</th><th>Kept?</th></tr>
    ${D.valueTerms.map((t) => `<tr><td>${esc(t.name)}</td><td class="num">&times;${t.aMean.toFixed(2)}</td><td class="num">&times;${t.bFwd.toFixed(2)}</td><td class="num">&times;${t.loo.toFixed(2)}</td><td>${D.valueTermsSurvived.includes(t.name) ? 'YES' : 'no'}</td></tr>`).join('')}</table>
    <h3>Quadratic fit — coefficients &plusmn; standard error</h3>
    <table><tr><th>Term</th><th class="num">Coefficient</th><th class="num">Std. error</th><th class="num">t</th></tr>
    ${['intercept', 'log10(TVL)', 'log10(TVL)^2'].map((l, i) => `<tr><td>${l}</td><td class="num">${Q.beta[i].toFixed(3)}</td><td class="num">${Q.se[i].toFixed(3)}</td><td class="num">${(Q.beta[i] / Q.se[i]).toFixed(1)}</td></tr>`).join('')}
    <tr><td>R&sup2; / &sigma; / n</td><td class="num">${Q.r2.toFixed(3)}</td><td class="num">${Q.sigma.toFixed(3)}</td><td class="num">${Q.n}</td></tr></table>
    <h3>Token-odds model — logistic-15 + peer-bucket stacking (w=${V.oddsW})</h3>
    <p class="small">Features: log10(TVL), log10(ageDays), change_7d/100 (clamped &plusmn;0.5), log10(chains), top-10 category one-hots, version-tail flag. Standardized, L2=2.0, 2000 epochs full-batch. Bucket odds: 8 TVL-quantile buckets with Laplace smoothing. Stacking weight chosen on inner held-out Brier. Dropout test: a feature is dropped only if Brier improves on BOTH folds — ${15 - V.oddsTermsKept} dropped (${D.oddsDropout.filter((d) => d.drop).map((d) => esc(d.feature)).join(', ') || 'none'}).</p>
    <h3>Odds calibration — quintiles (predicted vs actual token rate)</h3>
    <table><tr><th>Quintile</th><th class="num">n</th><th class="num">Predicted</th><th class="num">Actual</th></tr>
    ${D.calQuintiles.map((q) => `<tr><td>${q.q}</td><td class="num">${q.n}</td><td class="num">${pct(q.pred)}</td><td class="num">${pct(q.actual)}</td></tr>`).join('')}</table>
    <h3>Category effects — all ${D.catEffectsAll.length} categories (n, token rate, log-odds coefficient)</h3>
    <p class="small">Coefficients exist only for the 10 one-hot categories in the odds model; other categories are priced through the size curve and peer medians (coefficient —).</p>
    <table><tr><th>Category</th><th class="num">n</th><th class="num">Token rate</th><th class="num">Log-odds coef</th></tr>
    ${D.catEffectsAll.map((c) => `<tr><td>${esc(c.category)}</td><td class="num">${c.n}</td><td class="num">${pct(c.tokenRate)}</td><td class="num">${c.coef == null ? '—' : c.coef.toFixed(2)}</td></tr>`).join('')}</table>
    <h3>Assumptions (all public)</h3>
    <p class="small">Snapshot: ${esc(D.meta.source)}, as of ${esc(D.meta.asOf)}, floor $50M TVL. A protocol counts as having a token iff it has a gecko_id or a symbol. Farm: $1,000 farmer, 5% airdrop share, 50% base haircut, gas per first chain &times; 6 transactions, 2.5 h hands-on, T-bill 4%/30d. Stress: 75% haircut. Stablecoins (slug/name contains &ldquo;usd&rdquo; in CDP/Lending/Basis Trading/Yield/Dexs/null) are capped at 2% odds. Off-list signals (on-chain/social) are NOT used: the implied value must follow from the snapshot figures, not a hardcoded list of names. ${esc(D.noise.compliance)}</p>
    </div>`;
}
// ---------- router ----------
function render() {
  const h = location.hash || '#/';
  let html = '';
  if (h.startsWith('#/protocol/')) html = detailView(decodeURIComponent(h.slice(11)));
  else if (h === '#/farm') html = farmView();
  else if (h === '#/audit') html = auditView();
  else if (h === '#/trades') html = tradesView();
  else if (h === '#/setaside') html = setAsideView();
  else if (h === '#/method') html = methodView();
  else html = boardView();
  $('#app').innerHTML = html;
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);
render();
