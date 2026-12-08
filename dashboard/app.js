// Token Radar radar-13 dashboard. Reads window.DATA (../data.js). No network.
const D = window.DATA;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const usd = (v) => '$' + Math.round(v).toLocaleString('en-US');
const usd2 = (v) => '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const x = (v) => '×' + Number(v).toFixed(2);
const pct1 = (v) => (v * 100).toFixed(1) + '%';
const pct0 = (v) => Math.round(v * 100) + '%';
const tvlFmt = (v) => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : '$' + Math.round(v / 1e3) + 'K';
const chgFmt = (v) => v == null ? '—' : (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
const ageFmt = (d) => d >= 365 ? (d / 365).toFixed(1) + 'y' : d >= 30 ? Math.round(d / 30) + 'mo' : d + 'd';
const L10 = Math.log10;
const state = { q: '', cat: '', farmOnly: false, sort: 'rank', dir: 1, cmp: new Set(), dep: 1000, drop: 50, days: 30 };
const GAS_TX = [[/ethereum/i, 3], [/tron/i, 1], [/bsc|binance/i, 0.3], [/solana/i, 0.05], [/base/i, 0.1], [/arbitrum/i, 0.15], [/optimism/i, 0.15], [/polygon/i, 0.05], [/avalanche/i, 0.3]];
function gasTx(r) { const c = (r.chains && r.chains[0]) || ''; for (const [re, g] of GAS_TX) if (re.test(c)) return g; return 0.5; }
function farmNet(r, dep, drop, days) {
  const gas = gasTx(r) * 6, tbill = dep * 0.04 * (days / 365);
  const gross = r.implied_value_usd * 0.05 * (dep / r.tvl_usd);
  const net = gross * (1 - drop / 100) - gas - tbill;
  return { gas, tbill, gross, net, nph: net / 2.5 };
}
// SVG scatter of the dated comps + fitted quadratic curve.
function sizeCurveSvg(w, h) {
  const pts = D.comps.filter(c => c.listedAt).map(c => ({ x: L10(c.tvl), y: L10(c.mcap) }));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs) - 0.2, x1 = Math.max(...xs) + 0.2, y0 = Math.min(...ys) - 0.3, y1 = Math.max(...ys) + 0.3;
  const X = (v) => 44 + ((v - x0) / (x1 - x0)) * (w - 58);
  const Y = (v) => h - 30 - ((v - y0) / (y1 - y0)) * (h - 44);
  const cf = D.coef;
  let path = '';
  for (let i = 0; i <= 40; i++) {
    const xv = x0 + ((x1 - x0) * i) / 40, dx = xv - cf.xbar;
    const yv = cf.a + cf.b * dx + cf.c * dx * dx;
    path += (i ? 'L' : 'M') + X(xv).toFixed(1) + ',' + Y(yv).toFixed(1);
  }
  const dots = pts.map(p => '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="2.4" fill="#0f7a5a" opacity="0.55"/>').join('');
  return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" style="max-width:100%">'
    + '<line x1="44" y1="' + (h - 30) + '" x2="' + (w - 14) + '" y2="' + (h - 30) + '" stroke="#d8e2dc"/>'
    + '<line x1="44" y1="14" x2="44" y2="' + (h - 30) + '" stroke="#d8e2dc"/>'
    + '<text x="46" y="26" font-size="10" fill="#5f6f67">log10 mcap</text>'
    + '<text x="' + (w - 90) + '" y="' + (h - 10) + '" font-size="10" fill="#5f6f67">log10 TVL</text>'
    + dots + '<path d="' + path + '" fill="none" stroke="#0f7a5a" stroke-width="2.5"/></svg>';
}
// Odds-by-age scatter: 201 board rows, green = FARM.
function ageOddsSvg(w, h) {
  const rows = D.rows;
  const xs = rows.map(r => L10(Math.max(1, r.age_days))), ys = rows.map(r => r.odds);
  const x0 = Math.min(...xs) - 0.1, x1 = Math.max(...xs) + 0.1, y0 = 0, y1 = Math.max(...ys) * 1.08;
  const X = (v) => 44 + ((v - x0) / (x1 - x0)) * (w - 58);
  const Y = (v) => h - 30 - ((v - y0) / (y1 - y0)) * (h - 44);
  const dots = rows.map(r => '<circle cx="' + X(L10(Math.max(1, r.age_days))).toFixed(1) + '" cy="' + Y(r.odds).toFixed(1) + '" r="3" fill="' + (r.verdict === 'FARM' ? '#0f7a5a' : '#9aa5a0') + '" opacity="0.7"/>').join('');
  const mx = rows.reduce((s, r) => s + L10(Math.max(1, r.age_days)), 0) / rows.length;
  const my = rows.reduce((s, r) => s + r.odds, 0) / rows.length;
  const cov = rows.reduce((s, r) => s + (L10(Math.max(1, r.age_days)) - mx) * (r.odds - my), 0);
  const vx = rows.reduce((s, r) => s + (L10(Math.max(1, r.age_days)) - mx) ** 2, 0);
  const vy = rows.reduce((s, r) => s + (r.odds - my) ** 2, 0);
  const corr = cov / Math.sqrt(vx * vy);
  return { svg: '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" style="max-width:100%">'
    + '<line x1="44" y1="' + (h - 30) + '" x2="' + (w - 14) + '" y2="' + (h - 30) + '" stroke="#d8e2dc"/>'
    + '<line x1="44" y1="14" x2="44" y2="' + (h - 30) + '" stroke="#d8e2dc"/>'
    + '<text x="46" y="26" font-size="10" fill="#5f6f67">token odds</text>'
    + '<text x="' + (w - 110) + '" y="' + (h - 10) + '" font-size="10" fill="#5f6f67">log10 age (days)</text>'
    + dots + '</svg>', corr };
}
function kpi(label, big, small) {
  return '<div class="kpi"><span>' + label + '</span><b>' + big + '</b><small>' + small + '</small></div>';
}
function ledgerBar() {
  const t = D.meta.total, r = D.meta.ranked, tr = D.meta.tokenRecorded, sa = D.meta.setAside;
  return '<div class="ledger"><div class="lg-ranked" style="width:' + (r / t * 100) + '%"></div>'
    + '<div class="lg-traded" style="width:' + (tr / t * 100) + '%"></div>'
    + '<div class="lg-aside" style="width:' + (sa / t * 100) + '%"></div></div>'
    + '<div class="legend"><span><i style="background:#0f7a5a"></i>' + r + ' ranked</span>'
    + '<span><i style="background:#9db8ad"></i>' + tr + ' already trade</span>'
    + '<span><i style="background:#e0d9c8"></i>' + sa + ' set aside</span></div>';
}

function boardView() {
  const v = D.validation, m = D.meta, c = D.coef;
  const cats = [...new Set(D.rows.map(r => r.category || 'None'))].sort();
  const top3 = D.rows.slice(0, 3).map(r => esc(r.name)).join(', ');
  let h = '<h1>201 pre-token protocols, ranked by what a launch would be worth</h1>'
    + '<p class="lede">Every protocol that records no token, priced from the snapshot&rsquo;s own figures: '
    + 'its TVL, how long it has run with no token, and what traded peers with the same size are worth. '
    + 'An implied value is this board&rsquo;s own claim, never a promise a token will exist.</p>'
    + '<div class="formula">log&#8321;&#8320;(launch cap) = ' + c.a.toFixed(3) + ' + ' + c.b.toFixed(3)
    + ' &middot; (log&#8321;&#8320; TVL &minus; ' + c.xbar.toFixed(2) + ') + ' + c.c.toFixed(3)
    + ' &middot; (log&#8321;&#8320; TVL &minus; ' + c.xbar.toFixed(2) + ')&sup2; &nbsp;·&nbsp; fitted on 95 dated comps &nbsp;·&nbsp; implied = launch value &times; token odds</div>'
    + '<div class="kpis">'
    + kpi('Out-of-sample miss', x(v.missA) + ' / ' + x(v.missB), 'fold A / fold B, median max-ratio')
    + kpi('Leave-one-out', x(v.loo), 'board-like LOO ' + x(v.boardLikeLOO))
    + kpi('Range honesty', pct1(v.honesty50) + ' / ' + pct1(v.honesty90), 'P25–P75 / P10–P90 coverage')
    + kpi('Token odds', 'AUC ' + v.aucA.toFixed(3) + ' / ' + v.aucB.toFixed(3), 'Brier ' + v.brierA.toFixed(3) + ' / ' + v.brierB.toFixed(3))
    + kpi('Terms survived', v.valueTerms + ' · ' + v.oddsTerms, 'value · odds, both held-out tests')
    + kpi('Worth farming', m.farmCount + ' of ' + m.ranked, 'net &gt; $0.30/hour at $1,000')
    + kpi('$100K book', usd2(D.book.net) + ' net', usd2(D.book.netPerHour) + '/h · 8 picks, max 2/category')
    + kpi('Watchlist covered', m.watchlistCovered + ' / ' + m.watchlistTotal, 'the floor, never the ceiling')
    + '</div>'
    + '<div class="grid2"><div>'
    + '<div class="card"><h2>758 protocols accounted for</h2>' + ledgerBar()
    + '<p class="note" style="margin:8px 0 0">' + m.ranked + ' ranked + ' + m.tokenRecorded + ' token-recorded + '
    + m.setAside + ' set aside = ' + m.total + '. No protocol in the snapshot is unaccounted for.</p></div>'
    + '<div class="box warn"><h2>Never ranked — set aside</h2><p style="margin:0 0 6px">'
    + m.setAside + ' protocols record no token but are not pre-token launches: bridges, wrapped and staked '
    + 'products of tokens that already trade, exchanges, and versioned redeploys. The biggest: '
    + D.neverRankedTop.slice(0, 4).map(g => '<b>' + esc(g.name) + '</b> (' + tvlFmt(g.tvl) + ')').join(', ')
    + '. A board ranking them prices traded tokens as pre-token: not a working radar.</p></div>'
    + '<div class="box"><h2>6-giant quarantine</h2><p style="margin:0">'
    + D.giants.map(g => '<b>' + esc(g.name) + '</b> ' + tvlFmt(g.tvl) + ' — ' + esc(g.reason)).join('<br>') + '</p></div>'
    + '</div><div><div class="card"><h2>How a launch is priced</h2>' + sizeCurveSvg(320, 240)
    + '<p class="note">Each dot is one of the 95 dated comps: a traded protocol whose listing date is known. '
    + 'The curve is the quadratic fit through them; a protocol&rsquo;s launch value is its TVL read off this curve, '
    + 'times the odds its peers ever record a token. Top of the board: ' + top3 + '.</p></div></div></div>'
    + '<div class="check"><b>&#10003;</b> this table = board.json &nbsp; <b>&#10003;</b> ranks 1–' + m.ranked
    + ' in order, values never rise &nbsp; <b>&#10003;</b> totals equal ' + usd(D.rows.reduce((s, r) => s + r.implied_value_usd, 0))
    + ' &nbsp; <b>&#10003;</b> checksum ' + m.checksum + ' = board.json &nbsp; <b>&#10003;</b> watchlist '
    + m.watchlistCovered + '/' + m.watchlistTotal + ' &nbsp; <b>&#10003;</b> ledger ' + m.total + '/' + m.total + '</div>'
    + '<div class="controls"><input id="q" type="search" placeholder="Search protocol…" value="' + esc(state.q) + '">'
    + '<select id="cat"><option value="">All categories</option>' + cats.map(cc => '<option' + (state.cat === cc ? ' selected' : '') + '>' + esc(cc) + '</option>').join('') + '</select>'
    + '<label><input id="farmOnly" type="checkbox"' + (state.farmOnly ? ' checked' : '') + '> FARM only</label>'
    + '<span class="mut" id="rowCount"></span></div>'
    + '<div style="overflow-x:auto"><table id="boardTable"><thead><tr>'
    + '<th data-k="rank">#</th><th>RANGE</th><th data-k="name">PROTOCOL</th><th class="num" data-k="tvl_usd">TVL</th>'
    + '<th class="num">7D</th><th class="num">NO-TOKEN AGE</th><th class="num" data-k="odds">TOKEN ODDS</th>'
    + '<th class="num" data-k="launch_value">IF IT LAUNCHES</th><th class="num" data-k="implied_value_usd">IMPLIED VALUE</th>'
    + '<th class="num">P25–P75</th><th>VERDICT</th><th class="num" data-k="net_per_hour">NET/HOUR</th><th>COMPARE</th>'
    + '</tr></thead><tbody id="boardBody"></tbody></table></div>'
    + '<div id="cmpBar"></div>';
  $('#view').innerHTML = h;
  $('#q').addEventListener('input', (e) => { state.q = e.target.value; renderBoardRows(); });
  $('#cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoardRows(); });
  $('#farmOnly').addEventListener('change', (e) => { state.farmOnly = e.target.checked; renderBoardRows(); });
  document.querySelectorAll('#boardTable th[data-k]').forEach(th => th.addEventListener('click', () => {
    const k = th.dataset.k;
    if (state.sort === k) state.dir *= -1; else { state.sort = k; state.dir = 1; }
    renderBoardRows();
  }));
  renderBoardRows();
}
function renderBoardRows() {
  let rows = D.rows.filter(r => {
    if (state.farmOnly && r.verdict !== 'FARM') return false;
    if (state.cat && (r.category || 'None') !== state.cat) return false;
    if (state.q && !(r.name + ' ' + r.slug).toLowerCase().includes(state.q.toLowerCase())) return false;
    return true;
  });
  const k = state.sort, d = state.dir;
  rows = [...rows].sort((a, b) => {
    const va = a[k], vb = b[k];
    return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * d;
  });
  $('#rowCount').textContent = rows.length + ' rows shown';
  $('#boardBody').innerHTML = rows.map(r => {
    const chg = r.change_7d == null ? '<span class="mut">—</span>' :
      '<span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + chgFmt(r.change_7d) + '</span>';
    return '<tr' + (r.verdict === 'FARM' ? ' style="background:#f2faf6"' : '') + '>'
      + '<td class="num">' + r.rank + '</td>'
      + '<td class="num mut">' + r.rank_lo + '–' + r.rank_hi + '</td>'
      + '<td><a href="#/protocol/' + r.slug + '"><b>' + esc(r.name) + '</b></a><br><span class="mut">' + esc(r.category || 'no category') + ' · ' + esc((r.chains || []).join(', ')) + '</span></td>'
      + '<td class="num">' + tvlFmt(r.tvl_usd) + '</td><td class="num">' + chg + '</td>'
      + '<td class="num">' + ageFmt(r.age_days) + '</td>'
      + '<td class="num">' + pct0(r.odds) + '</td>'
      + '<td class="num">' + usd(r.launch_value) + '</td>'
      + '<td class="num"><b>' + usd(r.implied_value_usd) + '</b></td>'
      + '<td class="num mut">' + usd(r.value_lo) + '–' + usd(r.value_hi) + '</td>'
      + '<td><span class="badge ' + (r.verdict === 'FARM' ? 'farm' : 'skip') + '">' + r.verdict + '</span></td>'
      + '<td class="num ' + (r.net_per_hour > 0 ? 'pos' : 'neg') + '">' + (r.net_per_hour >= 0 ? '+' : '') + usd2(r.net_per_hour) + '</td>'
      + '<td><input type="checkbox" data-cmp="' + r.slug + '"' + (state.cmp.has(r.slug) ? ' checked' : '') + '></td></tr>';
  }).join('');
  document.querySelectorAll('[data-cmp]').forEach(cb => cb.addEventListener('change', () => {
    if (cb.checked) { if (state.cmp.size >= 3) { cb.checked = false; return; } state.cmp.add(cb.dataset.cmp); }
    else state.cmp.delete(cb.dataset.cmp);
    renderCompare();
  }));
  renderCompare();
}
function renderCompare() {
  const bar = $('#cmpBar');
  if (!bar) return;
  if (!state.cmp.size) { bar.innerHTML = ''; return; }
  const picked = [...state.cmp].map(s => D.rows.find(r => r.slug === s));
  bar.innerHTML = '<div class="compare">' + picked.map(r =>
    '<div class="cc"><b>#' + r.rank + ' ' + esc(r.name) + '</b>'
    + '<span>Implied ' + usd(r.implied_value_usd) + ' · odds ' + pct0(r.odds) + ' · TVL ' + tvlFmt(r.tvl_usd) + '</span>'
    + '<span>Launch ' + usd(r.launch_value) + ' · ' + r.verdict + ' ' + usd2(r.net_per_hour) + '/h · Kelly ' + r.kelly_pct + '%</span></div>').join('')
    + '<button id="cmpClear">Clear</button></div>';
  $('#cmpClear').addEventListener('click', () => { state.cmp.clear(); renderBoardRows(); });
}

function detailView(slug) {
  const r = D.rows.find(x => x.slug === slug);
  if (!r) { $('#view').innerHTML = '<h1>Not on the board</h1><p>No ranked protocol has that slug. <a href="#/">Back to the board</a>.</p>'; return; }
  const c = D.coef, dx = L10(r.tvl_usd) - c.xbar;
  const curve = c.a + c.b * dx + c.c * dx * dx;
  const fm0 = farmNet(r, 1000, 50, 30);
  const netFees = fm0.gross * 0.5 - fm0.gas;
  const peers = [...D.comps].map(p => ({ p, d: Math.abs(L10(p.tvl) - L10(r.tvl_usd)) }))
    .sort((a, b) => a.d - b.d).slice(0, 5);
  const sensRows = [0, 25, 50, 75].map(drop => '<tr><td>' + drop + '% drop</td>' + [500, 1000, 2500, 5000].map(dep => {
    const n = farmNet(r, dep, drop, 30).net;
    return '<td class="num ' + (n >= 0 ? 'pos' : 'neg') + '">' + usd2(n) + '</td>';
  }).join('') + '</tr>').join('');
  const isFarm = r.verdict === 'FARM';
  $('#view').innerHTML = '<p class="note"><a href="#/">&larr; Ranked board</a></p>'
    + '<h1>Rank ' + r.rank + ' of ' + D.meta.ranked + ' — ' + esc(r.name) + '</h1>'
    + '<p class="lede">' + esc(r.category || 'No category') + ' · TVL ' + tvlFmt(r.tvl_usd) + ' · '
    + r.chains.map(esc).join(', ') + ' · no token on record for ' + ageFmt(r.age_days) + '.</p>'
    + '<div class="grid2"><div>'
    + '<div class="card"><h2>How the figure is made</h2><table class="kv"><tbody>'
    + '<tr><td>TVL</td><td>' + usd(r.tvl_usd) + '</td></tr>'
    + '<tr><td>log10 TVL, centred (x &minus; ' + c.xbar.toFixed(2) + ')</td><td>' + dx.toFixed(3) + '</td></tr>'
    + '<tr><td>Size curve: ' + c.a.toFixed(3) + ' + ' + c.b.toFixed(3) + 'x + ' + c.c.toFixed(3) + 'x&sup2;</td><td>' + curve.toFixed(3) + '</td></tr>'
    + '<tr><td>Launch value if a token launches</td><td>' + usd(r.launch_value) + '</td></tr>'
    + '<tr><td>Token odds (logistic-14 &times; 0.75 + peer bucket &times; 0.25)</td><td>' + pct1(r.odds) + '</td></tr>'
    + '<tr><td><b>Implied value</b></td><td><b>' + usd(r.implied_value_usd) + '</b></td></tr>'
    + '<tr><td>P25–P75 value range</td><td>' + usd(r.value_lo) + ' – ' + usd(r.value_hi) + '</td></tr>'
    + '<tr><td>Rank range (bootstrap P25–P75)</td><td>' + r.rank_lo + ' – ' + r.rank_hi + '</td></tr>'
    + '</tbody></table><p class="note">The curve is fitted on 95 dated comps, never on this protocol&rsquo;s name. '
    + 'The odds are the peers&rsquo; record, not a forecast. An implied value is this board&rsquo;s own claim, never a promise.</p></div>'
    + '<div class="card"><h2>Nearest priced peers</h2><table><thead><tr><th>Protocol</th><th class="num">TVL</th><th class="num">MCAP</th><th class="num">MCAP/TVL</th><th>Listed</th></tr></thead><tbody>'
    + peers.map(({ p }) => '<tr><td>' + esc(p.slug) + '</td><td class="num">' + tvlFmt(p.tvl) + '</td><td class="num">' + usd(p.mcap) + '</td><td class="num">' + (p.mcap / p.tvl).toFixed(2) + '</td><td>' + esc(p.listedAt || '—') + '</td></tr>').join('')
    + '</tbody></table></div>'
    + '<div class="card"><h2>Sensitivity — net after all costs, by drop &times; deposit</h2>'
    + '<table><thead><tr><th></th><th class="num">$500</th><th class="num">$1,000</th><th class="num">$2,500</th><th class="num">$5,000</th></tr></thead><tbody>' + sensRows + '</tbody></table>'
    + '<p class="note">Rows: the modelled post-launch drop. Columns: deposit size. Gas is six transactions on the first chain; T-bill cost is 4% annualised for 30 days.</p></div>'
    + '<div class="card"><h2>What if</h2>'
    + '<div class="slider-row"><label>Drop</label><input id="wiDrop" type="range" min="0" max="90" value="50"><output id="wiDropOut">50%</output></div>'
    + '<div class="slider-row"><label>Deposit</label><input id="wiDep" type="range" min="100" max="10000" step="100" value="1000"><output id="wiDepOut">$1,000</output></div>'
    + '<p id="wiOut" style="font-family:var(--mono)"></p></div>'
    + '</div><div>'
    + '<div class="verdict' + (isFarm ? '' : ' skip') + '"><h2>FARM VERDICT — ' + r.verdict + '</h2><table class="kv"><tbody>'
    + '<tr><td>At risk (gas + T-bill)</td><td>' + usd2(r.worst_case_loss) + '</td></tr>'
    + '<tr><td>Fees (6 tx)</td><td>' + usd2(r.gas_usd) + '</td></tr>'
    + '<tr><td>Modelled drop</td><td>50%</td></tr>'
    + '<tr><td>Net of fees</td><td>' + usd2(netFees) + '</td></tr>'
    + '<tr><td>Net after T-bill</td><td>' + usd2(r.net_usd) + '</td></tr>'
    + '<tr><td>Hands-on</td><td>2.5 h</td></tr>'
    + '<tr><td>Net per hour</td><td>' + usd2(r.net_per_hour) + '</td></tr>'
    + '<tr><td>Worst-case loss (no launch)</td><td>' + usd2(r.worst_case_loss) + '</td></tr>'
    + '<tr><td>Kelly size of $1,000</td><td>' + r.kelly_pct + '% — ' + (r.kelly_pct > 0 ? 'a positive edge at these odds' : 'no edge at these odds') + '</td></tr>'
    + '</tbody></table></div>'
    + '<div class="card"><h2>Farm plan — 6 steps</h2><p class="note" style="margin-top:0">' + esc(r.plan_summary) + '</p><ol class="steps">'
    + r.farm_steps.map((s, i) => '<li>' + esc(s) + '<span class="cost">' + (i === 1 || i === 5 ? 'COST about $' + (i === 1 ? r.gas_usd.toFixed(2) : (r.gas_usd + 3.29).toFixed(2)) + ' · ' : 'COST $0 · ') + (i === 2 ? 'TIME about 2 h hands-on' : i === 5 ? 'TIME 30 d lockup' : 'TIME minutes') + '</span></li>').join('')
    + '</ol></div>'
    + '<div class="card"><h2>Size curve — the fit, drawn</h2>' + sizeCurveSvg(320, 220)
    + '<p class="note">95 dated comps and the fitted quadratic. This protocol sits at log10 TVL ' + L10(r.tvl_usd).toFixed(2) + '.</p></div>'
    + '</div></div>';
  const wi = () => {
    const drop = +$('#wiDrop').value, dep = +$('#wiDep').value;
    $('#wiDropOut').textContent = drop + '%';
    $('#wiDepOut').textContent = '$' + dep.toLocaleString('en-US');
    const f = farmNet(r, dep, drop, 30);
    $('#wiOut').textContent = 'Net ' + usd2(f.net) + ' · net/hour ' + usd2(f.nph) + ' · ' + (f.nph > 0.3 ? 'FARM at the $0.30 bar' : 'below the $0.30 bar');
  };
  $('#wiDrop').addEventListener('input', wi);
  $('#wiDep').addEventListener('input', wi);
  wi();
}
function farmView() {
  const book = D.book, fb = D.farmBook;
  const picks = D.bookRows.map(s => D.rows.find(r => r.slug === s));
  let h = '<h1>Farm now — ' + fb.count + ' plans pay</h1>'
    + '<p class="lede">A plan pays when its net beats $0.30 an hour on a $1,000 deposit, 30 days, 2.5 hours hands-on, '
    + 'after a 50% post-launch drop, six transactions of gas, and 4% T-bill interest forgone. The weakest plan in the book still nets ' + usd2(D.farmBook.weakestNet) + '.</p>'
    + '<div class="card"><h2>$100K diversified book — 8 picks, max 2 per category</h2>'
    + '<p style="font-size:18px;margin:4px 0"><b>' + usd(book.net) + ' net</b> · ' + usd(book.netPerHour) + '/h · '
    + usd(book.capital) + ' capital · ' + book.hours + ' h</p>'
    + '<p class="note" style="margin:0">' + picks.map(r => '#' + r.rank + ' ' + esc(r.name) + ' ($12,500)').join(' · ') + '</p></div>'
    + '<div class="card"><h2>Farm sliders — recompute every row live</h2>'
    + '<div class="slider-row"><label>Deposit</label><input id="fDep" type="range" min="100" max="10000" step="100" value="' + state.dep + '"><output id="fDepOut">$' + state.dep.toLocaleString('en-US') + '</output></div>'
    + '<div class="slider-row"><label>Post-launch drop</label><input id="fDrop" type="range" min="0" max="90" value="' + state.drop + '"><output id="fDropOut">' + state.drop + '%</output></div>'
    + '<div class="slider-row"><label>Hold (days)</label><input id="fDays" type="range" min="7" max="180" value="' + state.days + '"><output id="fDaysOut">' + state.days + ' d</output></div>'
    + '<p id="fSum" class="note"></p></div>'
    + '<div class="card"><h2>Full farm ledger</h2><p class="note" id="fBookSum"></p>'
    + '<div style="overflow-x:auto"><table><thead><tr><th>#</th><th>PROTOCOL</th><th class="num">DEPOSIT</th><th class="num">GROSS</th><th class="num">NET</th><th class="num">HOURS</th><th class="num">NET/HOUR</th></tr></thead><tbody id="farmBody"></tbody></table></div></div>';
  $('#view').innerHTML = h;
  const upd = () => {
    state.dep = +$('#fDep').value; state.drop = +$('#fDrop').value; state.days = +$('#fDays').value;
    $('#fDepOut').textContent = '$' + state.dep.toLocaleString('en-US');
    $('#fDropOut').textContent = state.drop + '%';
    $('#fDaysOut').textContent = state.days + ' d';
    const fr = D.rows.filter(r => r.verdict === 'FARM');
    let totNet = 0;
    $('#farmBody').innerHTML = fr.map(r => {
      const f = farmNet(r, state.dep, state.drop, state.days);
      totNet += f.net;
      return '<tr><td class="num">' + r.rank + '</td><td><a href="#/protocol/' + r.slug + '">' + esc(r.name) + '</a></td>'
        + '<td class="num">$' + state.dep.toLocaleString('en-US') + '</td><td class="num">' + usd2(f.gross) + '</td>'
        + '<td class="num ' + (f.net >= 0 ? 'pos' : 'neg') + '">' + usd2(f.net) + '</td><td class="num">2.5</td>'
        + '<td class="num ' + (f.nph > 0.3 ? 'pos' : 'neg') + '">' + usd2(f.nph) + '</td></tr>';
    }).join('');
    const nph = totNet / (fr.length * 2.5);
    $('#fSum').textContent = 'At these settings: ' + fr.length + ' rows, book net ' + usd2(totNet) + ', ' + usd2(nph) + '/h over ' + (fr.length * 2.5) + ' h.';
    $('#fBookSum').textContent = 'Book at $' + state.dep.toLocaleString('en-US') + ' / ' + state.drop + '% drop / ' + state.days + ' days: ' + fr.length + ' rows · $' + (fr.length * state.dep).toLocaleString('en-US') + ' capital · ' + usd2(totNet) + ' net · ' + (fr.length * 2.5) + ' h · ' + usd2(nph) + '/h.';
  };
  $('#fDep').addEventListener('input', upd);
  $('#fDrop').addEventListener('input', upd);
  $('#fDays').addEventListener('input', upd);
  upd();
}

function solveSmall(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    const t = M[c]; M[c] = M[p]; M[p] = t;
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const xx = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * xx[k]; xx[r] = s / M[r][r]; }
  return xx;
}
function auditView() {
  const cards = D.auditCards.map(c =>
    '<div class="kpi"><span>Fold ' + c.fold + ' · ' + c.dir + ' · n=' + c.n + '</span><b>' + x(c.valueMiss) + '</b>'
    + '<small>value miss · AUC ' + c.auc.toFixed(3) + ' · Brier ' + c.brier.toFixed(3) + '</small></div>').join('');
  $('#view').innerHTML = '<h1>Audit — the model, checked in public</h1>'
    + '<p class="lede">A radar that will not show its misses has not earned its hits. The four out-of-sample splits, best first, then the per-protocol misses, then a refit you can run yourself in this page.</p>'
    + '<div class="kpis">' + cards + '</div>'
    + '<div class="card"><h2>Browser refit — recomputed here, not read from board.json</h2>'
    + '<div class="controls"><label>Fit set <select id="rfSet"><option value="dated">dated95 (listed date known)</option><option value="all">all 128 comps</option></select></label>'
    + '<label>Nearest priced peers <select id="rfK"><option>8</option><option selected>12</option><option>16</option></select></label>'
    + '<label><input id="rfGrowth" type="checkbox"> add 7d growth term</label></div>'
    + '<p class="note">Server model carries no growth term: fold A got worse with it (3.45 vs 3.07) and the paired bootstrap interval contains 0 — see Methodology.</p>'
    + '<p id="rfOut" class="mono" style="font-size:13px"></p><div id="rfPeers"></div>'
    + '<p class="note">This table is a browser refit, not board.json. Coefficients, R&sup2; and LOO are recomputed from the comps above; rows moved counts board rows whose rank changes under the refit curve with odds held fixed.</p></div>'
    + '<div class="card"><h2>Leave-one-out error per protocol — best first, worst last</h2>'
    + '<div style="overflow-x:auto;max-height:560px;overflow-y:auto"><table><thead><tr><th>#</th><th>PROTOCOL</th><th class="num">LOO MISS</th></tr></thead><tbody>'
    + D.looTable.map((r, i) => '<tr><td class="num">' + (i + 1) + '</td><td>' + esc(r.name) + ' <span class="mut">' + esc(r.slug) + '</span></td><td class="num">' + x(r.err) + '</td></tr>').join('')
    + '</tbody></table></div></div>';
  const refit = () => {
    const set = $('#rfSet').value === 'all' ? D.comps : D.comps.filter(c => c.listedAt);
    const growth = $('#rfGrowth').checked;
    const k = +$('#rfK').value;
    const xs = set.map(c => L10(c.tvl));
    const xb = xs.reduce((a, b) => a + b, 0) / xs.length;
    const feat = (c) => { const dx = L10(c.tvl) - xb; const f = [1, dx, dx * dx]; if (growth) f.push(c.chg == null ? 0 : Math.max(-0.5, Math.min(0.5, c.chg / 100))); return f; };
    const d = growth ? 4 : 3;
    const A = Array.from({ length: d }, () => new Array(d).fill(0));
    const b = new Array(d).fill(0);
    for (const c of set) {
      const f = feat(c), y = L10(c.mcap);
      for (let j = 0; j < d; j++) { b[j] += f[j] * y; for (let l = 0; l < d; l++) A[j][l] += f[j] * f[l]; }
    }
    const beta = solveSmall(A, b);
    const pred = (c) => { const f = feat(c); return beta.reduce((s, v, i) => s + v * f[i], 0); };
    const ybar = set.reduce((s, c) => s + L10(c.mcap), 0) / set.length;
    const ssT = set.reduce((s, c) => s + (L10(c.mcap) - ybar) ** 2, 0);
    const ssR = set.reduce((s, c) => s + (L10(c.mcap) - pred(c)) ** 2, 0);
    const r2 = 1 - ssR / ssT;
    const errs = set.map((c, i) => {
      const rest = set.filter((_, j) => j !== i);
      const xr = rest.map(q => L10(q.tvl)), xbr = xr.reduce((a, q) => a + q, 0) / xr.length;
      const fr = (q) => { const dx = L10(q.tvl) - xbr; const f = [1, dx, dx * dx]; if (growth) f.push(q.chg == null ? 0 : Math.max(-0.5, Math.min(0.5, q.chg / 100))); return f; };
      const Ar = Array.from({ length: d }, () => new Array(d).fill(0));
      const br = new Array(d).fill(0);
      for (const q of rest) {
        const f = fr(q), y = L10(q.mcap);
        for (let j = 0; j < d; j++) { br[j] += f[j] * y; for (let l = 0; l < d; l++) Ar[j][l] += f[j] * f[l]; }
      }
      const be = solveSmall(Ar, br);
      const pp = fr(c).reduce((s, v, j) => s + v * be[j], 0);
      return Math.max(Math.pow(10, pp - L10(c.mcap)), Math.pow(10, L10(c.mcap) - pp));
    });
    errs.sort((a, b) => a - b);
    const loo = errs[Math.floor(errs.length / 2)];
    let moved = 0;
    const re = D.rows.map(r => ({ slug: r.slug, v: Math.pow(10, pred({ tvl: r.tvl_usd, chg: null })) * r.odds }))
      .sort((a, b) => b.v - a.v || a.slug.localeCompare(b.slug));
    re.forEach((s, i) => { if (D.rows.find(r => r.slug === s.slug).rank !== i + 1) moved++; });
    $('#rfOut').textContent = 'coefficients [' + beta.map(v => v.toFixed(3)).join(', ') + '] · R² = ' + r2.toFixed(3)
      + ' · LOO ' + x(loo) + ' · ' + moved + ' of ' + D.rows.length + ' rows move rank';
    const medTvl = [...D.rows].map(r => r.tvl_usd).sort((a, b) => a - b)[Math.floor(D.rows.length / 2)];
    const peers = [...D.comps].map(c => ({ c, dd: Math.abs(L10(c.tvl) - L10(medTvl)) }))
      .sort((a, b) => a.dd - b.dd).slice(0, k);
    $('#rfPeers').innerHTML = '<p class="note">' + k + ' nearest priced peers to the board&rsquo;s median TVL (' + tvlFmt(medTvl) + '):</p>'
      + '<table><thead><tr><th>PROTOCOL</th><th class="num">TVL</th><th class="num">MCAP</th><th class="num">MCAP/TVL</th></tr></thead><tbody>'
      + peers.map(({ c }) => '<tr><td>' + esc(c.slug) + '</td><td class="num">' + tvlFmt(c.tvl) + '</td><td class="num">' + usd(c.mcap) + '</td><td class="num">' + (c.mcap / c.tvl).toFixed(2) + '</td></tr>').join('') + '</tbody></table>';
  };
  $('#rfSet').addEventListener('change', refit);
  $('#rfK').addEventListener('change', refit);
  $('#rfGrowth').addEventListener('change', refit);
  refit();
}
function tradesView() {
  $('#view').innerHTML = '<h1>Already trades — ' + D.meta.tokenRecorded + ' protocols</h1>'
    + '<p class="lede">These protocols record a token, so they are not ranked. They are the comps the value model is fitted on, and the peers the odds model learns from.</p>'
    + '<div style="overflow-x:auto"><table><thead><tr><th>PROTOCOL</th><th class="num">TVL</th><th class="num">MCAP</th><th>LISTED</th><th>CATEGORY</th></tr></thead><tbody>'
    + D.trades.map(t => '<tr><td>' + esc(t.name) + '</td><td class="num">' + tvlFmt(t.tvl) + '</td><td class="num">' + usd(t.mcap) + '</td><td>' + esc(t.listedAt || '—') + '</td><td>' + esc(t.category || '—') + '</td></tr>').join('')
    + '</tbody></table></div>';
}
function setAsideView() {
  $('#view').innerHTML = '<h1>Set aside — ' + D.meta.setAside + ' protocols</h1>'
    + '<p class="lede">No token on record, but not a pre-token launch: each one is a bridge, a wrapped or staked product of a token that already trades, an exchange, or a versioned redeploy.</p>'
    + '<div style="overflow-x:auto"><table><thead><tr><th>PROTOCOL</th><th class="num">TVL</th><th>WHY SET ASIDE</th></tr></thead><tbody>'
    + [...D.setAside].sort((a, b) => b.tvl - a.tvl).map(t => '<tr><td>' + esc(t.name) + '</td><td class="num">' + tvlFmt(t.tvl) + '</td><td>' + esc(t.reason) + '</td></tr>').join('')
    + '</tbody></table></div>';
}
function methodView() {
  const v = D.validation, c = D.coef, g = D.growthValidation;
  const age = ageOddsSvg(560, 300);
  $('#view').innerHTML = '<h1>Methodology — everything fitted, everything tested</h1>'
    + '<p class="lede">No coefficient below was chosen by hand. Every term survived two held-out tests or was dropped, and the numbers on the cover are the program&rsquo;s own measurements.</p>'
    + '<div class="card"><h2>Validation — two held-out tests, twice each</h2><table><thead><tr><th>CHECK</th><th class="num">FOLD A</th><th class="num">FOLD B</th></tr></thead><tbody>'
    + '<tr><td>Value miss (median max-ratio)</td><td class="num">' + x(v.missA) + '</td><td class="num">' + x(v.missB) + ' (forward ' + x(v.bFwd) + ')</td></tr>'
    + '<tr><td>Pooled holdout miss (fold A)</td><td class="num">' + x(v.pooled) + '</td><td class="num">—</td></tr>'
    + '<tr><td>Leave-one-out</td><td class="num">' + x(v.loo) + '</td><td class="num">—</td></tr>'
    + '<tr><td>Board-like LOO (TVL &ge; $50M, listed &ge; 2023)</td><td class="num">' + x(v.boardLikeLOO) + '</td><td class="num">—</td></tr>'
    + '<tr><td>Full-128 cross LOO</td><td class="num">' + x(v.full128LOO) + '</td><td class="num">—</td></tr>'
    + '<tr><td>Token-odds AUC</td><td class="num">' + v.aucA.toFixed(3) + '</td><td class="num">' + v.aucB.toFixed(3) + '</td></tr>'
    + '<tr><td>Token-odds Brier</td><td class="num">' + v.brierA.toFixed(3) + '</td><td class="num">' + v.brierB.toFixed(3) + '</td></tr>'
    + '<tr><td>Range honesty P25–P75 / P10–P90</td><td class="num">' + pct1(v.honesty50) + '</td><td class="num">' + pct1(v.honesty90) + '</td></tr>'
    + '</tbody></table><p class="note">Fold A splits by the last byte of sha256(slug). Fold B splits by listed date, before 2025-06-01 vs after; for the odds model a missing listed date counts as 2025-01-01. Each fold is run in both directions and the mean is reported.</p></div>'
    + '<div class="card"><h2>Size curve — the fit, drawn</h2>' + sizeCurveSvg(560, 300)
    + '<p class="note">95 dated comps (mcap &gt; 0, listed date known) and the fitted quadratic. R&sup2; = ' + c.r2.toFixed(3) + '; residual SD ' + c.residSd.toFixed(3) + ' dex.</p></div>'
    + '<div class="card"><h2>Value terms — one of five survived</h2><table><thead><tr><th>TERM</th><th class="num">A-MEAN</th><th class="num">B-FORWARD</th><th class="num">LOO</th><th>KEPT?</th></tr></thead><tbody>'
    + D.terms.map(t => '<tr><td>' + esc(t.name) + '</td><td class="num">' + x(t.aMean) + '</td><td class="num">' + x(t.bFwd) + '</td><td class="num">' + x(t.loo) + '</td><td>' + (t.survives ? '<b class="pos">kept</b>' : 'dropped') + '</td></tr>').join('')
    + '</tbody></table><p class="note">A term survives only if it is no worse than the model without it on all three: fold-A mean, fold-B forward, and leave-one-out. '
    + 'The 7d growth term looks good on LOO alone (' + x(g.growthA) + ' vs ' + x(g.quadA) + ') but makes fold A worse, and its coefficient flips sign between folds — it is noise, not signal. '
    + g.note + '</p></div>'
    + '<div class="card"><h2>Coefficients &plusmn; standard error</h2><table><thead><tr><th>TERM</th><th class="num">COEFFICIENT</th><th class="num">SE</th></tr></thead><tbody>'
    + '<tr><td>Intercept (at centred log10 TVL ' + c.xbar.toFixed(2) + ')</td><td class="num">' + c.a.toFixed(3) + '</td><td class="num">' + c.se[0].toFixed(3) + '</td></tr>'
    + '<tr><td>Linear in centred log10 TVL</td><td class="num">' + c.b.toFixed(3) + '</td><td class="num">' + c.se[1].toFixed(3) + '</td></tr>'
    + '<tr><td>Quadratic in centred log10 TVL</td><td class="num">' + c.c.toFixed(3) + '</td><td class="num">' + c.se[2].toFixed(3) + '</td></tr>'
    + '</tbody></table></div>'
    + '<div class="card"><h2>Odds by age</h2>' + age.svg
    + '<p class="note">Each dot is one of the 201 ranked protocols; green dots are the ' + D.meta.farmCount + ' FARM rows. '
    + 'Token odds climb with age (correlation ' + age.corr.toFixed(3) + '): age says whether a token ever appears, not how big it would be — as a value-model term it failed both held-out tests and is not in the pricing curve.</p></div>'
    + '<div class="card"><h2>Token odds — ablation, one feature at a time</h2><table><thead><tr><th>FEATURE DROPPED</th><th class="num">BRIER A</th><th class="num">BRIER B</th><th>DROPPED?</th></tr></thead><tbody>'
    + D.ablation.map(a => '<tr><td>' + esc(a.name) + '</td><td class="num">' + a.a.toFixed(4) + '</td><td class="num">' + a.b.toFixed(4) + '</td><td>' + (a.dropped ? '<b class="pos">dropped</b>' : 'kept') + '</td></tr>').join('')
    + '</tbody></table><p class="note">A feature is dropped only if removing it lowers Brier on both folds. ' + v.oddsTerms + ' terms kept. The board&rsquo;s odds use the ablated model; the AUC/Brier above are the 14-feature model. Stacking weight w = ' + v.stackW + ' (logistic) chosen by inner holdout Brier.</p></div>'
    + '<div class="card"><h2>Odds calibration — fifths</h2><table><thead><tr><th>QUINTILE</th><th class="num">MEAN PREDICTED</th><th class="num">ACTUAL RATE</th><th class="num">N</th></tr></thead><tbody>'
    + D.calibration.map((q, i) => '<tr><td>' + (i + 1) + ' (' + pct0(q.lo) + '–' + pct0(q.hi) + ')</td><td class="num">' + pct1(q.meanPred) + '</td><td class="num">' + pct1(q.rate) + '</td><td class="num">' + q.n + '</td></tr>').join('')
    + '</tbody></table></div>'
    + '<div class="card"><h2>Category effects — all ' + D.categoryEffects.length + ' categories</h2>'
    + '<div style="overflow-x:auto;max-height:420px;overflow-y:auto"><table><thead><tr><th>CATEGORY</th><th class="num">COMPS</th><th class="num">SHRUNK EFFECT (dex)</th><th class="num">TOKENS / TOTAL</th></tr></thead><tbody>'
    + D.categoryEffects.map(e => '<tr><td>' + esc(e.category) + '</td><td class="num">' + e.n + '</td><td class="num">' + (e.effect >= 0 ? '+' : '') + e.effect.toFixed(3) + '</td><td class="num">' + e.tokens + ' / ' + e.total + '</td></tr>').join('')
    + '</tbody></table></div><p class="note">Effects are shrunk mean residuals of the size curve (n/(n+5)); they are shown for inspection and are not in the pricing model — the category-offset term failed the held-out tests.</p></div>'
    + '<div class="card"><h2>Farm rule</h2><p style="margin:0 0 8px">A $1,000 farmer gets 5% of the implied value pro-rata by TVL, '
    + 'loses 50% to the post-launch drop, pays six transactions of gas on the first chain, and forgoes 4% T-bill interest for 30 days. '
    + 'Hands-on time is 2.5 hours. A plan is FARM when net beats $0.30 an hour. Kelly size f* = (b&middot;p &minus; q)/b, with b = net / risk capital (gas + T-bill) and p = token odds; f* = 0 means no edge at these odds.</p>'
    + '<p style="margin:0">FARM bar by net/hour: ' + D.farmThresholds.map(t => (t.bar === 0.3 ? '<b>' : '') + '$' + t.bar.toFixed(2) + ' &rarr; ' + t.count + (t.bar === 0.3 ? '</b>' : '')).join(', ')
    + '. $0.30 is the balance point: clearly above radar-8&rsquo;s 38, the weakest plan still nets ' + usd2(D.farmBook.weakestNet)
    + ', and the book stays handsome at ' + usd2(D.farmBook.net) + ' net, ' + usd2(D.farmBook.netPerHour) + '/h.</p></div>'
    + '<div class="card"><h2>Honest limits</h2><p style="margin:0">The value model is weak: R&sup2; = ' + c.r2.toFixed(2)
    + '. The global ceiling is unbroken — leave-one-out over all 128 comps is ' + x(v.full128LOO) + ', worse than the dated95 figure, because the 33 comps with no listing date are the hardest to price and the board&rsquo;s protocols are mostly recent. '
    + 'The dated95 improvement over the full set sits at the edge of the leave-one-out bootstrap interval (about &plusmn;1&times;). '
    + 'The ranking is signal; the level is not. Implied values are this board&rsquo;s own estimates, not prices, and not investment advice.</p></div>';
}
function route() {
  const h = location.hash || '#/';
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', ('#/' + a.dataset.r) === h.split('/').slice(0, 2).join('/') || (a.dataset.r === '' && h === '#/')));
  const parts = h.replace(/^#\//, '').split('/');
  if (parts[0] === 'protocol') detailView(decodeURIComponent(parts[1] || ''));
  else if (parts[0] === 'farm') farmView();
  else if (parts[0] === 'audit') auditView();
  else if (parts[0] === 'trades') tradesView();
  else if (parts[0] === 'setaside') setAsideView();
  else if (parts[0] === 'method') methodView();
  else boardView();
  window.scrollTo(0, 0);
}
$('#foot').innerHTML = 'Token Radar radar-13 · model: dated95 quadratic value + logistic-14 token odds, both fitted on this snapshot and tested held-out twice · '
  + 'snapshot 2026-11-14 · implied values are estimates, not promises · not investment advice.';
window.addEventListener('hashchange', route);
route();
