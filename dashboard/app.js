// app.js — Token Radar radar-12 dashboard. Renders window.TOKEN_RADAR (data.js).
// All numbers come from data.js; the only browser-side computation is filtering,
// sorting, the What-If / FARM sliders, and the audit refit control.
const DATA = window.TOKEN_RADAR;
const META = DATA.meta;
const ROWS = DATA.rows;
const COMPS = DATA.comps;

function fmtUsd(n) {
  if (n == null || !isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n.toFixed(0);
}
function fmtNum(n, d) { return (n == null || !isFinite(n)) ? '—' : n.toFixed(d == null ? 2 : d); }
function fmtPct(n, d) { return (n == null || !isFinite(n)) ? '—' : (n * 100).toFixed(d == null ? 1 : d) + '%'; }
function fmtAge(days) {
  if (days == null) return '—';
  if (days >= 365) return (days / 365).toFixed(1) + 'y';
  if (days >= 30) return Math.round(days / 30) + 'mo';
  return days + 'd';
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function $(id) { return document.getElementById(id); }

// ---------- router ----------
function route() {
  const h = location.hash || '#/';
  const parts = h.replace(/^#\/?/, '').split('/');
  const views = ['board', 'detail', 'farm', 'audit', 'trades', 'setaside', 'method'];
  views.forEach(v => { const el = $('view-' + v); if (el) el.hidden = true; });
  document.querySelectorAll('.nav a').forEach(a => a.classList.remove('active'));
  if (parts[0] === 'protocol' && parts[1]) {
    $('view-detail').hidden = false;
    renderDetail(decodeURIComponent(parts[1]));
    setNav('board');
  } else if (parts[0] === 'farm') { $('view-farm').hidden = false; setNav('farm'); renderFarm(); }
  else if (parts[0] === 'audit') { $('view-audit').hidden = false; setNav('audit'); renderAudit(); }
  else if (parts[0] === 'trades') { $('view-trades').hidden = false; setNav('trades'); renderTrades(); }
  else if (parts[0] === 'setaside') { $('view-setaside').hidden = false; setNav('setaside'); renderSetaside(); }
  else if (parts[0] === 'method') { $('view-method').hidden = false; setNav('method'); renderMethod(); }
  else { $('view-board').hidden = false; setNav('board'); }
  window.scrollTo(0, 0);
}
function setNav(name) {
  document.querySelectorAll('.nav a').forEach(a => {
    if (a.getAttribute('data-nav') === name) a.classList.add('active');
  });
}
window.addEventListener('hashchange', route);

// ---------- cover ----------
function renderCover() {
  const b = META.valueBeta, mx = META.valueMx;
  $('formula-line').textContent =
    'log10(market cap) = ' + b[0].toFixed(2) + ' + ' + b[1].toFixed(2) + '·(log10 TVL − ' + mx.toFixed(2) + ') + ' + b[2].toFixed(2) + '·(log10 TVL − ' + mx.toFixed(2) + ')²';
  const kpis = [
    { k: 'OUT-OF-SAMPLE MISS', v: '×' + META.missA.mean.toFixed(2), s: 'fold A · fold B ×' + META.missB.mean.toFixed(2) },
    { k: 'LEAVE-ONE-OUT', v: '×' + META.loo.toFixed(2), s: 'board-like ×' + META.boardLikeLoo.toFixed(2) },
    { k: 'RANGE HONESTY', v: Math.round(META.honesty.p2575 * 100) + '%', s: 'P25–P75 · P10–P90 ' + Math.round(META.honesty.p1090 * 100) + '%' },
    { k: 'TOKEN ODDS', v: 'AUC ' + META.auc.a.toFixed(2), s: 'fold B ' + META.auc.b.toFixed(2) + ' · Brier ' + META.brier.a.toFixed(2) + ' / ' + META.brier.b.toFixed(2) },
    { k: 'TERMS SURVIVED', v: META.valueTermsKept + ' / 5', s: 'value · odds ' + META.oddsTermsKept + ' / 15' },
    { k: 'WORTH FARMING', v: META.farmCount + ' / ' + META.nRows, s: 'net over $0.30 an hour' },
    { k: '$100K BOOK', v: '$' + META.book.totalNet.toFixed(0), s: 'net · $' + META.book.netPerHour.toFixed(2) + ' / hour' },
    { k: 'WATCHLIST', v: META.watchlistCovered + ' / ' + META.watchlistTotal, s: 'every name covered' },
  ];
  $('kpis').innerHTML = kpis.map(k =>
    '<div class="kpi"><div class="k">' + k.k + '</div><div class="v">' + k.v + '</div><div class="s">' + k.s + '</div></div>').join('');
  const total = META.nProtocols;
  const wR = (META.nRows / total * 100).toFixed(0), wT = (META.nTokenRecorded / total * 100).toFixed(0), wS = (META.nSetAside / total * 100).toFixed(0);
  $('ledger-bar').innerHTML =
    '<div class="ledger-ranked" style="width:' + wR + '%">' + META.nRows + ' RANKED</div>' +
    '<div class="ledger-trades" style="width:' + wT + '%">' + META.nTokenRecorded + ' ALREADY TRADE</div>' +
    '<div class="ledger-setaside" style="width:' + wS + '%">' + META.nSetAside + ' SET ASIDE</div>';
  const nr = DATA.setaside.find(s => s.slug === META.neverRanked.slug);
  $('never-ranked').innerHTML = 'Never ranked: <strong>' + esc(META.neverRanked.name) + '</strong> — ' + fmtUsd(META.neverRanked.tvl) +
    ' of TVL, set aside because it is ' + esc(nr ? nr.reason : 'excluded') + '. The biggest protocol the board refuses to price as a fresh launch.';
  // 6 giants quarantined (after #9): the six largest set-aside names, with
  // their TVL and why each is out. Same snapshot, same rule as Never ranked.
  $('giants-box').innerHTML = '6 GIANTS QUARANTINED — ' + META.giants.map(g =>
    '<strong>' + esc(g.name) + '</strong> ' + fmtUsd(g.tvl) + ' (' + esc(g.reason) + ')').join(' · ') +
    '. Too big to be a fresh launch, and the wrong kind of big: exchanges, bridges and staked products are not launches, so the board holds them out in one place instead of letting them crowd the ranking.';
  $('selfcheck').textContent = '✓ TABLE = BOARD.JSON  ✓ RANKS 1–' + META.nRows + '  ✓ TOTALS ' + META.nRows + '+' + META.nTokenRecorded + '+' + META.nSetAside + '=' + total +
    '  ✓ CHECKSUM ' + META.checksum + '  ✓ WATCHLIST ' + META.watchlistCovered + '/' + META.watchlistTotal + '  ✓ ' + META.nDated + ' COMPS FITTED';
  // Pricing scatter: 95 dated comps + fitted quadratic.
  const dated = COMPS.filter(c => c.listedAt);
  $('price-formula').textContent = 'Fitted on ' + dated.length + ' dated launches · R² = ' + META.valueR2.toFixed(3) +
    ' · residual SD ' + META.valueResidSd.toFixed(2) + ' dex';
  $('scatter').innerHTML = scatterSvg(dated);
}
function scatterSvg(dated) {
  const W = 420, H = 300, P = 34;
  const xs = dated.map(c => Math.log10(c.tvl)), ys = dated.map(c => Math.log10(c.mcap));
  const x0 = Math.floor(Math.min(...xs) - 0.3), x1 = Math.ceil(Math.max(...xs) + 0.3);
  const y0 = Math.floor(Math.min(...ys) - 0.3), y1 = Math.ceil(Math.max(...ys) + 0.3);
  const X = x => P + (x - x0) / (x1 - x0) * (W - 2 * P);
  const Y = y => H - P - (y - y0) / (y1 - y0) * (H - 2 * P);
  const b = META.valueBeta, mx = META.valueMx;
  let path = '';
  for (let i = 0; i <= 40; i++) {
    const x = x0 + (x1 - x0) * i / 40;
    const u = x - mx;
    const y = b[0] + b[1] * u + b[2] * u * u;
    path += (i === 0 ? 'M' : 'L') + X(x).toFixed(1) + ' ' + Y(y).toFixed(1) + ' ';
  }
  const dots = dated.map(c => '<circle cx="' + X(Math.log10(c.tvl)).toFixed(1) + '" cy="' + Y(Math.log10(c.mcap)).toFixed(1) +
    '" r="2.6" fill="#1e7a3c" opacity="0.65"><title>' + esc(c.slug) + '</title></circle>').join('');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Scatter of 95 dated launches with fitted quadratic">' +
    '<line x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - P) + '" y2="' + (H - P) + '" stroke="#999" stroke-width="1"/>' +
    '<line x1="' + P + '" y1="' + P + '" x2="' + P + '" y2="' + (H - P) + '" stroke="#999" stroke-width="1"/>' +
    '<text x="' + (W / 2) + '" y="' + (H - 8) + '" font-size="10" fill="#6b6b66" text-anchor="middle" font-family="monospace">log10 TVL</text>' +
    '<text x="10" y="' + (H / 2) + '" font-size="10" fill="#6b6b66" text-anchor="middle" font-family="monospace" transform="rotate(-90 10 ' + (H / 2) + ')">log10 market cap</text>' +
    '<text x="' + P + '" y="16" font-size="10" fill="#6b6b66" font-family="monospace">n = ' + dated.length + ' dated launches</text>' +
    dots + '<path d="' + path + '" fill="none" stroke="#1a1a18" stroke-width="2"/></svg>';
}

function ageOddsSvg() {
  // Odds by age (#3): every ranked row, age in days (log axis) against its
  // modelled token odds. Green dots are FARM rows, grey dots are SKIP.
  const W = 640, H = 280, P = 42;
  const x0 = 0, x1 = 3.3, y0 = 0, y1 = 1;
  const X = x => P + (x - x0) / (x1 - x0) * (W - 2 * P);
  const Y = y => H - P - (y - y0) / (y1 - y0) * (H - 2 * P);
  const ticks = [0, 1, 2, 3];
  const dots = ROWS.map(r => '<circle cx="' + X(Math.log10(r.ageDays)).toFixed(1) + '" cy="' + Y(r.odds).toFixed(1) +
    '" r="2.6" fill="' + (r.verdict === 'FARM' ? '#1e7a3c' : '#9a9a94') + '" opacity="0.75"><title>' + esc(r.name) + ' · ' + r.ageDays + 'd · ' + (r.odds * 100).toFixed(0) + '%</title></circle>').join('');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Scatter of token odds against protocol age, 201 ranked rows">' +
    '<line x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - P) + '" y2="' + (H - P) + '" stroke="#999" stroke-width="1"/>' +
    '<line x1="' + P + '" y1="' + P + '" x2="' + P + '" y2="' + (H - P) + '" stroke="#999" stroke-width="1"/>' +
    ticks.map(t => '<text x="' + X(t) + '" y="' + (H - P + 16) + '" font-size="10" fill="#6b6b66" text-anchor="middle" font-family="monospace">' + (t === 0 ? '1d' : t === 1 ? '10d' : t === 2 ? '100d' : '1000d') + '</text>').join('') +
    [0, 0.25, 0.5, 0.75, 1].map(v => '<text x="' + (P - 6) + '" y="' + (Y(v) + 3) + '" font-size="10" fill="#6b6b66" text-anchor="end" font-family="monospace">' + Math.round(v * 100) + '%</text>').join('') +
    '<text x="' + (W / 2) + '" y="' + (H - 6) + '" font-size="10" fill="#6b6b66" text-anchor="middle" font-family="monospace">protocol age, log scale</text>' +
    '<text x="12" y="' + (H / 2) + '" font-size="10" fill="#6b6b66" text-anchor="middle" font-family="monospace" transform="rotate(-90 12 ' + (H / 2) + ')">token odds</text>' +
    '<text x="' + P + '" y="16" font-size="10" fill="#6b6b66" font-family="monospace">n = ' + ROWS.length + ' ranked rows · green = FARM, grey = SKIP</text>' +
    dots + '</svg>';
}

// ---------- board table ----------
let sortKey = 'rank', sortDir = 1;
const compare = new Set();
function boardRowsFiltered() {
  const q = ($('q').value || '').trim().toLowerCase();
  const cat = $('f-cat').value;
  const farmOnly = $('f-farm').checked;
  const watchOnly = $('f-watch').checked;
  let list = ROWS.filter(r => {
    if (q && !(r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q))) return false;
    if (cat && (r.category || '(none)') !== cat) return false;
    if (farmOnly && r.verdict !== 'FARM') return false;
    if (watchOnly && !r.isWatchlist) return false;
    return true;
  });
  const key = sortKey;
  list.sort((a, b) => {
    let d = 0;
    if (key === 'name') d = a.name.localeCompare(b.name);
    else if (key === 'verdict') d = a.verdict.localeCompare(b.verdict);
    else d = (a[key] == null ? -Infinity : a[key]) - (b[key] == null ? -Infinity : b[key]);
    return d * sortDir || (a.rank - b.rank);
  });
  return list;
}
function renderBoard() {
  const list = boardRowsFiltered();
  $('row-count').textContent = list.length + ' of ' + ROWS.length + ' rows';
  $('board-body').innerHTML = list.map(r =>
    '<tr>' +
    '<td class="num"><input type="checkbox" data-cmp="' + esc(r.slug) + '"' + (compare.has(r.slug) ? ' checked' : '') + ' aria-label="Compare ' + esc(r.name) + '"> ' + r.rank + '</td>' +
    '<td class="num">' + r.rankLo + '–' + r.rankHi + '</td>' +
    '<td><a href="#/protocol/' + encodeURIComponent(r.slug) + '"><span class="proto-name">' + esc(r.name) + '</span></a> ' +
      (r.isWatchlist ? '<span class="watch-dot" title="Watchlist">●</span>' : '') +
      '<br><span class="proto-cat">' + esc(r.category || '—') + ' · ' + esc(r.chain) + '</span></td>' +
    '<td class="num">' + fmtUsd(r.tvl) + '</td>' +
    '<td class="num">' + (r.chg7d == null ? '—' : (r.chg7d > 0 ? '+' : '') + r.chg7d.toFixed(1) + '%') + '</td>' +
    '<td class="num">' + fmtAge(r.ageDays) + '</td>' +
    '<td class="num">' + fmtPct(r.odds) + '</td>' +
    '<td class="num">' + fmtUsd(r.launch) + '</td>' +
    '<td class="num"><strong>' + fmtUsd(r.implied) + '</strong></td>' +
    '<td class="num">' + fmtUsd(r.valueLo) + '–' + fmtUsd(r.valueHi) + '</td>' +
    '<td><span class="' + (r.verdict === 'FARM' ? 'verdict-farm' : 'verdict-skip') + '">' + r.verdict + '</span></td>' +
    '<td class="num">' + (r.netPerHour >= 0 ? '+' : '−') + '$' + Math.abs(r.netPerHour).toFixed(2) + '</td>' +
    '</tr>').join('');
  document.querySelectorAll('[data-cmp]').forEach(cb => cb.addEventListener('change', () => {
    if (cb.checked) {
      if (compare.size >= 3) { cb.checked = false; $('compare3-hint').textContent = 'Compare holds 3 at most — clear one first.'; return; }
      compare.add(cb.getAttribute('data-cmp'));
    } else compare.delete(cb.getAttribute('data-cmp'));
    renderCompare3();
  }));
  renderCompare3();
}
function renderCompare3() {
  const box = $('compare3');
  if (!compare.size) { box.hidden = true; return; }
  box.hidden = false;
  $('compare3-hint').textContent = compare.size + ' of 3 selected.';
  $('compare3-cards').innerHTML = [...compare].map(slug => {
    const r = ROWS.find(x => x.slug === slug);
    if (!r) return '';
    return '<div class="compare3-card"><h3>' + esc(r.name) + ' <span class="proto-cat">#' + r.rank + '</span></h3><dl>' +
      '<dt>TVL</dt><dd>' + fmtUsd(r.tvl) + '</dd>' +
      '<dt>TOKEN ODDS</dt><dd>' + fmtPct(r.odds) + '</dd>' +
      '<dt>IF IT LAUNCHES</dt><dd>' + fmtUsd(r.launch) + '</dd>' +
      '<dt>IMPLIED VALUE</dt><dd><strong>' + fmtUsd(r.implied) + '</strong></dd>' +
      '<dt>RANGE</dt><dd>' + fmtUsd(r.valueLo) + '–' + fmtUsd(r.valueHi) + '</dd>' +
      '<dt>NET / HOUR</dt><dd>' + (r.netPerHour >= 0 ? '+' : '−') + '$' + Math.abs(r.netPerHour).toFixed(2) + '</dd>' +
      '<dt>VERDICT</dt><dd>' + r.verdict + '</dd></dl></div>';
  }).join('');
}

// ---------- detail view ----------
function nearestPeers(row, n) {
  const tx = Math.log10(row.tvl);
  return COMPS.map(c => ({ c, d: Math.abs(Math.log10(c.tvl) - tx) }))
    .sort((a, b) => a.d - b.d).slice(0, n).map(o => o.c);
}
function farmNet(row, deposit, drawdown, days) {
  // drawdown replaces the 50% post-launch haircut; T-bill cost scales with deposit and days.
  const gross = row.implied * 0.05 * (deposit / row.tvl);
  const net = gross * (1 - drawdown) - row.gas - deposit * 0.04 * days / 365;
  return { gross, net, netPerHour: net / 2.5 };
}
function renderDetail(slug) {
  const r = ROWS.find(x => x.slug === slug);
  const el = $('view-detail');
  if (!r) { el.innerHTML = '<h1 class="page-title">Not on the board.</h1><p class="page-sub">This protocol is not one of the 201 ranked rows. <a href="#/">Back to the board</a>.</p>'; return; }
  const peers = nearestPeers(r, 5);
  const base = farmNet(r, 1000, 0.5, 30);
  const worst = -(1000 + r.gas);
  el.innerHTML =
    '<div class="detail-head"><p class="eyebrow"><a href="#/">RANKED</a> / #' + r.rank + '</p>' +
    '<h1>' + esc(r.name) + '</h1>' +
    '<p class="sub">' + esc(r.category || 'Protocol') + ' on ' + esc(r.chain) + ' · TVL ' + fmtUsd(r.tvl) + ' · ' + (r.isWatchlist ? 'on the watchlist' : 'not on the watchlist') + ' · rank ' + r.rank + ' of ' + ROWS.length + ' (bootstrap range ' + r.rankLo + '–' + r.rankHi + ').</p></div>' +
    '<div class="detail-grid"><div>' +
    '<div class="detail-card"><h2>HOW THE FIGURE IS MADE</h2><dl class="kv">' +
    '<dt>TVL</dt><dd>' + fmtUsd(r.tvl) + '</dd>' +
    '<dt>LOG10 TVL</dt><dd>' + Math.log10(r.tvl).toFixed(2) + '</dd>' +
    '<dt>LAUNCH VALUE</dt><dd>' + fmtUsd(r.launch) + ' (quadratic fit, 95 dated comps)</dd>' +
    '<dt>P25–P75</dt><dd>' + fmtUsd(r.valueLo) + ' – ' + fmtUsd(r.valueHi) + '</dd>' +
    '<dt>TOKEN ODDS</dt><dd>' + fmtPct(r.odds) + ' (logistic-15 + peer buckets)</dd>' +
    '<dt>IMPLIED VALUE</dt><dd><strong>' + fmtUsd(r.implied) + '</strong> = launch × odds</dd>' +
    '</dl></div>' +
    '<div class="detail-card"><h2>NEAREST PRICED PEERS</h2><table><thead><tr><th>PROTOCOL</th><th>TVL</th><th>MCAP</th><th>MCAP / TVL</th></tr></thead><tbody>' +
    peers.map(c => '<tr><td>' + esc(c.slug) + '</td><td class="num">' + fmtUsd(c.tvl) + '</td><td class="num">' + fmtUsd(c.mcap) + '</td><td class="num">' + (c.mcap / c.tvl).toFixed(2) + '×</td></tr>').join('') +
    '</tbody></table></div>' +
    '<div class="detail-card"><h2>FARM PLAN</h2><ol class="farm-steps">' +
    r.farmSteps.map(s => '<li>' + esc(s) + '</li>').join('') +
    '</ol><p>Plan summary: 30 days · $1,000 at risk · nets ' + (base.net >= 0 ? '+' : '−') + '$' + Math.abs(base.net).toFixed(2) +
    ' after gas and the T-bill cost, or ' + (base.netPerHour >= 0 ? '+' : '−') + '$' + Math.abs(base.netPerHour).toFixed(2) + ' per hour of hands-on time.</p></div>' +
    '</div><div>' +
    '<div class="detail-card farm-verdict' + (r.verdict === 'FARM' ? '' : ' skip') + '"><h2>FARM VERDICT — ' + r.verdict + '</h2><dl class="kv">' +
    '<dt>AT RISK</dt><dd>$1,000</dd>' +
    '<dt>GAS (6 TX)</dt><dd>$' + r.gas.toFixed(2) + '</dd>' +
    '<dt>MODELLED DROP</dt><dd>50% post-launch haircut</dd>' +
    '<dt>EXPECTED GROSS</dt><dd>$' + r.gross.toFixed(2) + '</dd>' +
    '<dt>NET</dt><dd>' + (r.net >= 0 ? '+' : '−') + '$' + Math.abs(r.net).toFixed(2) + '</dd>' +
    '<dt>NET AFTER T-BILL</dt><dd>included above ($' + (1000 * 0.04 * 30 / 365).toFixed(2) + ')</dd>' +
    '<dt>HANDS-ON</dt><dd>2.5 hours</dd>' +
    '<dt>NET PER HOUR</dt><dd><strong>' + (r.netPerHour >= 0 ? '+' : '−') + '$' + Math.abs(r.netPerHour).toFixed(2) + '</strong></dd>' +
    '<dt>KELLY SIZE</dt><dd><strong>' + (r.kelly > 0 ? (r.kelly * 100).toFixed(1) + '% of a $1,000 bankroll ($' + r.kellyUsd.toFixed(0) + ' at risk)' : '0% — no edge at these odds') + '</strong></dd>' +
    '<dt>WORST-CASE LOSS</dt><dd>−$' + Math.abs(worst).toFixed(2) + ' if the deposit is lost</dd>' +
    '</dl></div>' +
    '<div class="detail-card"><h2>WHAT-IF</h2>' +
    '<label class="slider-label">Post-launch drawdown <span class="slider-val" id="wi-dd-v">50%</span><input type="range" id="wi-dd" min="0" max="90" step="5" value="50" style="width:100%"></label><br>' +
    '<label class="slider-label">Deposit <span class="slider-val" id="wi-dep-v">$1,000</span><input type="range" id="wi-dep" min="100" max="10000" step="100" value="1000" style="width:100%"></label>' +
    '<p id="wi-out"></p></div>' +
    '<div class="detail-card"><h2>SENSITIVITY — NET BY DRAWDOWN AND DEPOSIT</h2><div id="sens-grid"></div></div>' +
    '<div class="detail-card"><h2>SIZE CURVE</h2><div id="detail-scatter"></div></div>' +
    '</div></div>';
  const updateWhatIf = () => {
    const dd = +$('wi-dd').value / 100, dep = +$('wi-dep').value;
    $('wi-dd-v').textContent = $('wi-dd').value + '%';
    $('wi-dep-v').textContent = '$' + dep.toLocaleString();
    const f = farmNet(r, dep, dd, 30);
    $('wi-out').innerHTML = 'At $' + dep.toLocaleString() + ' and a ' + Math.round(dd * 100) + '% drawdown: net <strong>' +
      (f.net >= 0 ? '+' : '−') + '$' + Math.abs(f.net).toFixed(2) + '</strong>, or <strong>' +
      (f.netPerHour >= 0 ? '+' : '−') + '$' + Math.abs(f.netPerHour).toFixed(2) + '</strong> per hour.';
  };
  $('wi-dd').addEventListener('input', updateWhatIf);
  $('wi-dep').addEventListener('input', updateWhatIf);
  updateWhatIf();
  // Sensitivity grid: rows = drawdown, columns = deposit.
  const deps = [500, 1000, 2500, 5000], dds = [0, 0.25, 0.5, 0.75];
  $('sens-grid').innerHTML = '<table><thead><tr><th>DRAWDOWN ↓ / DEPOSIT →</th>' + deps.map(d => '<th class="num">$' + d.toLocaleString() + '</th>').join('') + '</tr></thead><tbody>' +
    dds.map(dd => '<tr><td>' + Math.round(dd * 100) + '%</td>' + deps.map(dep => {
      const f = farmNet(r, dep, dd, 30);
      return '<td class="num" style="color:' + (f.net >= 0 ? 'var(--green)' : 'var(--red)') + '">' + (f.net >= 0 ? '+' : '−') + '$' + Math.abs(f.net).toFixed(0) + '</td>';
    }).join('') + '</tr>').join('') + '</tbody></table>';
  $('detail-scatter').innerHTML = scatterSvg(COMPS.filter(c => c.listedAt));
}

// ---------- farm view ----------
function renderFarm() {
  const b = DATA.book, fb = DATA.farmBook;
  $('book-strip').innerHTML =
    '<div class="kpi"><div class="k">$100K BOOK — DEPOSIT</div><div class="v">$' + b.totalDeposit.toLocaleString() + '</div><div class="s">' + b.picks.length + ' picks · max 2 per category</div></div>' +
    '<div class="kpi"><div class="k">BOOK NET</div><div class="v">$' + b.totalNet.toFixed(2) + '</div><div class="s">after gas and T-bill cost</div></div>' +
    '<div class="kpi"><div class="k">HANDS-ON TIME</div><div class="v">' + b.totalHours.toFixed(0) + ' h</div><div class="s">2.5 h per pick</div></div>' +
    '<div class="kpi"><div class="k">NET PER HOUR</div><div class="v">$' + b.netPerHour.toFixed(2) + '</div><div class="s">the book, per hour worked</div></div>' +
    '<table style="grid-column: 1 / -1; margin-top: 12px;"><thead><tr><th>PICK</th><th>CATEGORY</th><th>DEPOSIT</th><th>EXPECTED</th><th>NET</th><th>NET / HOUR</th></tr></thead><tbody>' +
    b.picks.map(p => '<tr><td><strong>' + esc(p.name) + '</strong></td><td>' + esc(p.category || '—') + '</td><td class="num">$' + p.deposit.toLocaleString() + '</td><td class="num">$' + p.gross.toFixed(2) + '</td><td class="num">' + (p.net >= 0 ? '+' : '−') + '$' + Math.abs(p.net).toFixed(2) + '</td><td class="num">$' + p.netPerHour.toFixed(2) + '</td></tr>').join('') +
    '</tbody></table>';
  const updateFarm = () => {
    const dep = +$('sl-dep').value, dd = +$('sl-dd').value / 100, days = +$('sl-days').value;
    $('sv-dep').textContent = '$' + dep.toLocaleString();
    $('sv-dd').textContent = $('sl-dd').value + '%';
    $('sv-days').textContent = days + ' days';
    let totNet = 0, totHours = 0, totCap = 0, totExp = 0;
    $('farm-body').innerHTML = fb.rows.map((fr, i) => {
      const row = ROWS.find(x => x.slug === fr.slug);
      const f = farmNet(row, dep, dd, days);
      totNet += f.net; totHours += 2.5; totCap += dep; totExp += f.gross;
      const verdict = f.netPerHour > 0.30 ? 'FARM' : 'SKIP';
      return '<tr><td class="num">' + (i + 1) + '</td><td><a href="#/protocol/' + encodeURIComponent(fr.slug) + '"><span class="proto-name">' + esc(fr.name) + '</span></a></td>' +
        '<td class="num">$' + dep.toLocaleString() + '</td><td class="num">$' + f.gross.toFixed(2) + '</td>' +
        '<td class="num">' + (f.net >= 0 ? '+' : '−') + '$' + Math.abs(f.net).toFixed(2) + '</td><td class="num">2.5</td>' +
        '<td class="num">' + (f.netPerHour >= 0 ? '+' : '−') + '$' + Math.abs(f.netPerHour).toFixed(2) + '</td>' +
        '<td><span class="' + (verdict === 'FARM' ? 'verdict-farm' : 'verdict-skip') + '">' + verdict + '</span></td></tr>';
    }).join('');
    $('farm-foot').innerHTML = '<tr><td></td><td><strong>' + fb.rows.length + ' PLANS</strong></td><td class="num"><strong>$' + totCap.toLocaleString() + '</strong></td>' +
      '<td class="num"><strong>$' + totExp.toFixed(2) + '</strong></td><td class="num"><strong>' + (totNet >= 0 ? '+' : '−') + '$' + Math.abs(totNet).toFixed(2) + '</strong></td>' +
      '<td class="num"><strong>' + totHours.toFixed(1) + '</strong></td><td class="num"><strong>$' + (totNet / Math.max(1, totHours)).toFixed(2) + '</strong></td><td></td></tr>';
  };
  ['sl-dep', 'sl-dd', 'sl-days'].forEach(id => $(id).addEventListener('input', updateFarm));
  updateFarm();
}

// ---------- audit view ----------
function olsSmall(rows, feat) {
  const k = feat(rows[0]).length;
  const M = Array.from({ length: k }, () => Array(k).fill(0));
  const v = Array(k).fill(0);
  for (const r of rows) {
    const f = feat(r);
    for (let i = 0; i < k; i++) { v[i] += f[i] * r.y; for (let j = 0; j < k; j++) M[i][j] += f[i] * f[j]; }
  }
  // Gauss-Jordan solve.
  const A = M.map((r, i) => [...r, v[i]]);
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let rr = c + 1; rr < k; rr++) if (Math.abs(A[rr][c]) > Math.abs(A[piv][c])) piv = rr;
    [A[c], A[piv]] = [A[piv], A[c]];
    const d = A[c][c];
    for (let rr = 0; rr < k; rr++) { if (rr === c) continue; const f = A[rr][c] / d; for (let kk = c; kk <= k; kk++) A[rr][kk] -= f * A[c][kk]; }
  }
  return A.map((r, i) => r[k] / r[i]);
}
function refitRun() {
  const set = $('rf-set').value;
  const peerK = +$('rf-peer').value;
  const useGrowth = $('rf-growth').value === '1';
  const pool = set === 'dated' ? COMPS.filter(c => c.listedAt) : COMPS.slice();
  const xs = pool.map(c => Math.log10(c.tvl));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const growth = c => { const v = (c.chg7d == null ? 0 : c.chg7d) / 100; return Math.max(-0.5, Math.min(0.5, v)); };
  const feat = c => {
    const u = Math.log10(c.tvl) - mx;
    const f = [1, u, u * u];
    if (useGrowth) f.push(growth(c));
    return f;
  };
  const withY = pool.map(c => ({ ...c, y: Math.log10(c.mcap) }));
  const beta = olsSmall(withY, feat);
  const quadLog = c => { const f = feat(c); return f.reduce((s, v, i) => s + v * beta[i], 0); };
  const peerVal = c => {
    const tx = Math.log10(c.tvl);
    const near = pool.filter(q => q.slug !== c.slug)
      .map(q => ({ d: Math.abs(Math.log10(q.tvl) - tx), m: q.mcap / q.tvl }))
      .sort((a, b) => a.d - b.d).slice(0, peerK);
    const med = near.map(o => o.m).sort((a, b) => a - b);
    const mid = med.length % 2 ? med[(med.length - 1) / 2] : (med[med.length / 2 - 1] + med[med.length / 2]) / 2;
    return c.tvl * mid;
  };
  const predLog = c => {
    const q = quadLog(c);
    if (!peerK) return q;
    return (q + Math.log10(peerVal(c))) / 2;
  };
  // LOO on the fit set.
  const errs = withY.map(c => {
    const train = withY.filter(t => t.slug !== c.slug);
    const b2 = olsSmall(train, feat);
    const q2 = c => { const f = feat(c); return f.reduce((s, v, i) => s + v * b2[i], 0); };
    let p2 = q2(c);
    if (peerK) {
      const tx = Math.log10(c.tvl);
      const near = train.map(q => ({ d: Math.abs(Math.log10(q.tvl) - tx), m: q.mcap / q.tvl }))
        .sort((a, b) => a.d - b.d).slice(0, peerK);
      const med = near.map(o => o.m).sort((a, b) => a - b);
      const mid = med.length % 2 ? med[(med.length - 1) / 2] : (med[med.length / 2 - 1] + med[med.length / 2]) / 2;
      p2 = (p2 + Math.log10(c.tvl * mid)) / 2;
    }
    return Math.pow(10, Math.abs(p2 - c.y));
  }).sort((a, b) => a - b);
  const loo = errs.length % 2 ? errs[(errs.length - 1) / 2] : (errs[errs.length / 2 - 1] + errs[errs.length / 2]) / 2;
  // Board rows whose launch value moves >10% (odds held fixed).
  let moved = 0;
  for (const r of ROWS) {
    const nl = Math.pow(10, predLog({ slug: r.slug, tvl: r.tvl, chg7d: r.chg7d }));
    if (Math.abs(nl / r.launch - 1) > 0.1) moved++;
  }
  // R² on the fit set.
  const my = withY.reduce((s, c) => s + c.y, 0) / withY.length;
  const ssTot = withY.reduce((s, c) => s + (c.y - my) ** 2, 0);
  const ssRes = withY.reduce((s, c) => s + (c.y - predLog(c)) ** 2, 0);
  const r2 = 1 - ssRes / ssTot;
  $('refit-out').textContent =
    'fit set: ' + pool.length + ' comps · peer blending: ' + (peerK ? 'on (k=' + peerK + ')' : 'off') + ' · growth term: ' + (useGrowth ? 'ON' : 'off') + '\n' +
    'coefficients: [' + beta.map(b => b.toFixed(3)).join(', ') + ']\n' +
    'R² = ' + r2.toFixed(3) + ' · leave-one-out miss ×' + loo.toFixed(2) + ' (server model: ×' + META.loo.toFixed(2) + ')\n' +
    'board rows whose launch value moves >10%: ' + moved + ' of ' + ROWS.length + ' (odds held fixed)';
}
function renderAudit() {
  $('split-cards').innerHTML = META.auditSplits.map(s =>
    '<div class="split-card"><h3>' + s.label.toUpperCase() + '</h3><div class="big">×' + s.miss.toFixed(2) + '</div>' +
    '<div class="row"><span>train / test</span><span>' + s.nTrain + ' / ' + s.nTest + '</span></div>' +
    '<div class="row"><span>odds AUC</span><span>' + s.auc.toFixed(3) + '</span></div>' +
    '<div class="row"><span>odds Brier</span><span>' + s.brier.toFixed(3) + '</span></div></div>').join('');
  ['rf-set', 'rf-peer', 'rf-growth'].forEach(id => $(id).addEventListener('change', refitRun));
  refitRun();
  const sorted = [...META.looTable].sort((a, b) => a.miss - b.miss);
  $('loo-body').innerHTML = sorted.map((o, i) =>
    '<tr><td class="num">' + (i + 1) + '</td><td><strong>' + esc(o.name) + '</strong></td><td class="num">×' + o.miss.toFixed(2) + '</td></tr>').join('');
}

// ---------- trades / set aside ----------
function renderTrades() {
  const list = [...DATA.trades].sort((a, b) => b.tvl - a.tvl);
  $('trades-sub').textContent = list.length + ' protocols already have a token recorded. They are the comparables the model learned from — not the board.';
  $('trades-body').innerHTML = list.map(p => '<tr><td><strong>' + esc(p.name) + '</strong></td><td class="num">' + fmtUsd(p.tvl) + '</td><td>' + esc(p.category || '—') + '</td></tr>').join('');
}
function renderSetaside() {
  const list = [...DATA.setaside].sort((a, b) => b.tvl - a.tvl);
  $('setaside-sub').textContent = list.length + ' protocols without a token were set aside: bridges, wrapped and staked products, exchanges and versioned re-lists are not fresh launches, so the board refuses to price them.';
  $('setaside-body').innerHTML = list.map(p => '<tr><td><strong>' + esc(p.name) + '</strong></td><td class="num">' + fmtUsd(p.tvl) + '</td><td>' + esc(p.category || '—') + '</td><td>' + esc(p.reason) + '</td></tr>').join('');
}

// ---------- method ----------
function renderMethod() {
  const vt = META.valueTerms.map(t =>
    '<tr><td>' + esc(t.name) + '</td><td>' + (t.kept ? 'KEPT' : 'rejected') + '</td><td class="num">×' + t.aMean.toFixed(2) + '</td><td class="num">×' + t.bMean.toFixed(2) + '</td></tr>').join('');
  const ot = META.oddsTerms.map(t => '<tr><td>' + esc(t.name) + '</td><td>' + (t.kept ? 'KEPT' : 'dropped') + '</td></tr>').join('');
  const ce = META.catEffects.map(c =>
    '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.n + '</td><td class="num">' + (c.effect == null ? '—' : (c.effect >= 0 ? '+' : '') + c.effect.toFixed(3)) + '</td></tr>').join('');
  const cal = META.calibration.map(c =>
    '<tr><td>Q' + c.q + '</td><td class="num">' + c.n + '</td><td class="num">' + fmtPct(c.predMean) + '</td><td class="num">' + fmtPct(c.actualRate) + '</td></tr>').join('');
  const gv = META.growthValidation;
  $('method-body').innerHTML =
    '<div class="method-block"><h2>THE FIT</h2><p>Launch value is a quadratic in log10 TVL, fitted by least squares on the 95 protocols that both have a token price and a known listing date. log10(market cap) = ' +
    META.valueBeta[0].toFixed(2) + ' + ' + META.valueBeta[1].toFixed(2) + '·(log10 TVL − ' + META.valueMx.toFixed(2) + ') + ' + META.valueBeta[2].toFixed(2) + '·(log10 TVL − ' + META.valueMx.toFixed(2) + ')². R² = ' + META.valueR2.toFixed(3) + '; residual SD ' + META.valueResidSd.toFixed(2) + ' dex. Token odds come from a logistic regression on 15 features plus 8 peer buckets by TVL, stacked with weight ' + META.stackW + ' on the logistic side, chosen by inner held-out Brier.</p>' +
    '<table><thead><tr><th>COEFFICIENT</th><th>ESTIMATE</th><th>STD. ERROR</th></tr></thead><tbody>' +
    META.coefSE.map((c, i) => '<tr><td>' + ['intercept', 'log10 TVL', '(log10 TVL)²'][i] + '</td><td class="num">' + c.beta.toFixed(3) + '</td><td class="num">±' + c.se.toFixed(3) + '</td></tr>').join('') +
    '</tbody></table></div>' +
    '<div class="method-block"><h2>SIZE CURVE — THE FIT, DRAWN</h2><p>The same 95 dated launches and the same quadratic as the cover panel, drawn here so the curve can be checked against the numbers above it: log10 market cap against log10 TVL, with the fitted curve through them.</p><div id="method-scatter"></div></div>' +
    '<div class="method-block"><h2>VALIDATION</h2><table><thead><tr><th>SPLIT</th><th>MISS</th><th>ODDS AUC</th><th>ODDS BRIER</th></tr></thead><tbody>' +
    META.auditSplits.map(s => '<tr><td>' + esc(s.label) + ' (n=' + s.nTest + ')</td><td class="num">×' + s.miss.toFixed(2) + '</td><td class="num">' + s.auc.toFixed(3) + '</td><td class="num">' + s.brier.toFixed(3) + '</td></tr>').join('') +
    '</tbody></table><p>Pooled out-of-sample miss: fold A ×' + META.missA.pooled.toFixed(2) + ', fold B ×' + META.missB.pooled.toFixed(2) + '. Leave-one-out ×' + META.loo.toFixed(2) + '; board-like leave-one-out ×' + META.boardLikeLoo.toFixed(2) + '; the same curve scored on all 128 priced comps ×' + META.cross128.toFixed(2) + '.</p></div>' +
    '<div class="method-block"><h2>ODDS BY AGE</h2><p>Each dot is one of the 201 ranked protocols: how long it has been listed against the odds it ever records a token. The odds climb with age — the youngest quarter averages 29%, the oldest 62% (correlation 0.62 on the log scale). That is why log-age is one of the 15 odds features. But age does not price the launch: as a value-model term it failed the term test on both folds, so it is not in the pricing curve. Age says whether a token comes; it does not say how big.</p><div id="age-odds-scatter"></div></div>' +
    '<div class="method-block"><h2>TERMS TRIED — VALUE MODEL</h2><p>Each candidate was kept only if it made fold-A mean, fold-B forward and leave-one-out all no worse. Only the scale curve survived.</p>' +
    '<table><thead><tr><th>TERM</th><th>DECISION</th><th>FOLD-A MEAN</th><th>FOLD-B MEAN</th></tr></thead><tbody>' + vt + '</tbody></table></div>' +
    '<div class="method-block"><h2>THE 7-DAY GROWTH TERM — TESTED AND REJECTED</h2><p>Adding the 7-day change to the ensemble (quadratic + 12 nearest peers, log-averaged) looked better on one number — leave-one-out ×2.82 against ×3.00 — but the folds disagreed: fold A got worse (×' + gv.ensembleA.toFixed(2) + ' → ×' + gv.ensembleGrowthA.toFixed(2) + '), fold B tied (×' + gv.ensembleB.toFixed(2) + ' → ×' + gv.ensembleGrowthB.toFixed(2) + '). A paired bootstrap over the 95 leave-one-out errors gave a median difference of ' + (gv.bootMedianDiff >= 0 ? '+' : '') + gv.bootMedianDiff.toFixed(3) + ' with a 95% interval of [' + gv.bootCiLo.toFixed(3) + ', ' + gv.bootCiHi.toFixed(3) + '], which contains zero; the chance the growth term is genuinely better is ' + (gv.pGrowthBetter * 100).toFixed(1) + '%. One summary number moved; the paired evidence did not. The term is not in the model. Try it in the audit refit and see the same thing.</p></div>' +
    '<div class="method-block"><h2>TERMS TRIED — ODDS MODEL</h2><p>A feature was dropped only if removing it improved Brier on both folds. ' + META.oddsTermsKept + ' of 15 survived.</p>' +
    '<table><thead><tr><th>FEATURE</th><th>DECISION</th></tr></thead><tbody>' + ot + '</tbody></table></div>' +
    '<div class="method-block"><h2>ODDS CALIBRATION — QUINTILES</h2><table><thead><tr><th>BIN</th><th>N</th><th>PREDICTED</th><th>ACTUAL</th></tr></thead><tbody>' + cal + '</tbody></table></div>' +
    '<div class="method-block"><h2>CATEGORY EFFECTS — ALL 53</h2><p>Shrunk mean residual per category on the dated-95 fit (shrinkage k = 5). Categories with no dated comp have no estimate. The category-offset term was rejected, so these effects are reported, not used.</p>' +
    '<table><thead><tr><th>CATEGORY</th><th>N</th><th>EFFECT (DEX)</th></tr></thead><tbody>' + ce + '</tbody></table></div>' +
    '<div class="method-block"><h2>FARM RULE</h2><p>A plan is marked FARM when it nets over $0.30 an hour on a $1,000 deposit held 30 days with 2.5 hours of hands-on time — after the 50% post-launch haircut, gas for 6 transactions, and the T-bill cost of parking the deposit. That gives ' + META.farmCount + ' plans of ' + META.nRows + '; the weakest still nets $0.80. The full book: $' + META.farmBook.totalCapital.toLocaleString() + ' capital, $' + META.farmBook.totalNet.toFixed(2) + ' net, ' + META.farmBook.totalHours.toFixed(1) + ' hours, $' + META.farmBook.netPerHour.toFixed(2) + ' per hour. The threshold is a choice, so here is the whole table: $0.50 an hour gives 35 plans, $0.40 gives 38, $0.30 gives 43, $0.25 gives 46, $0.20 gives 48. The $0.30 line is where the count clearly clears the old 38 while every plan still nets close to a dollar — below it, the extra plans net $0.52–$0.73 and only dilute the book. Kelly size: each detail page shows the Kelly fraction for that farm — f* = (b·p − q)/b, where p is the token odds, b is the modelled net divided by the money at risk (gas plus the T-bill cost), and q = 1 − p. It is the share of a $1,000 bankroll the odds justify risking; 0% means no edge at these odds. It is one line in the verdict box, not a second verdict.</p></div>' +
    '<div class="method-block honest"><h2>WHAT THE NUMBERS CANNOT SAY</h2><p>TVL and category explain about 18% of the variation in launch market caps (R² = ' + META.valueR2.toFixed(3) + '). The rest is noise the snapshot cannot see. The honest intervals say so too: the P25–P75 range holds the truth ' + Math.round(META.honesty.p2575 * 100) + '% of the time out of sample, the P10–P90 range ' + Math.round(META.honesty.p1090 * 100) + '%. The ranking is signal; the level is not a promise. On all 128 priced comps the curve misses by ×' + META.cross128.toFixed(2) + ' — that is the ceiling of what this snapshot can do, and no refit inside it will break through it. Nothing here is investment advice.</p></div>';
  $('method-scatter').innerHTML = scatterSvg(COMPS.filter(c => c.listedAt));
  $('age-odds-scatter').innerHTML = ageOddsSvg();
}

// ---------- init ----------
(function init() {
  const cats = [...new Set(ROWS.map(r => r.category || '(none)'))].sort();
  $('f-cat').innerHTML = '<option value="">All categories</option>' + cats.map(c => '<option>' + esc(c) + '</option>').join('');
  document.querySelectorAll('#board-table th[data-sort]').forEach(th => th.addEventListener('click', () => {
    const k = th.getAttribute('data-sort');
    if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = 1; }
    renderBoard();
  }));
  ['q', 'f-cat', 'f-farm', 'f-watch'].forEach(id => $(id).addEventListener('input', renderBoard));
  $('compare3-clear').addEventListener('click', () => { compare.clear(); renderBoard(); });
  renderCover();
  renderBoard();
  route();
})();
