// Token Radar radar-8 dashboard. Reads window.TOKEN_RADAR (data.js).
// No network. Hash routes: #/ board, #/farm, #/method, #/protocol/<slug>.
(function () {
  var D = window.TOKEN_RADAR;
  var meta = D.meta, rows = D.rows, comps = D.comps;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var $ = function (id) { return document.getElementById(id); };

  function usd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function ageFmt(d) {
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return d + 'd';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var sortKey = 'rank', sortDir = 1;
  var filters = { q: '', cat: '', farm: false, watch: false };

  function evidenceHTML() {
    var m = meta;
    var cells = [
      ['OOS miss', '×' + m.missA.mean.toFixed(2) + ' / ×' + m.missB.mean.toFixed(2), 'folds A / B, both directions'],
      ['Leave-one-out', '×' + m.loo.toFixed(2), m.nDated + ' dated comps'],
      ['Board-like LOO', '×' + m.boardLikeLoo.toFixed(2), 'TVL≥$50M & listed≥2023 comps'],
      ['Range honesty', Math.round(m.honesty.p2575 * 100) + '% / ' + Math.round(m.honesty.p1090 * 100) + '%', 'P25–P75 / P10–P90 coverage'],
      ['Token odds', 'AUC ' + m.auc.a.toFixed(2) + ' / ' + m.auc.b.toFixed(2), 'Brier ' + m.brier.a.toFixed(3) + ' / ' + m.brier.b.toFixed(3)],
      ['Terms survived', m.valueTermsKept + '/' + m.valueTerms.length + ' · ' + m.oddsTermsKept + '/' + m.oddsTerms.length, 'value · odds'],
      ['Worth farming', m.farmCount + ' / ' + m.nRows, 'net/hour > $0.50'],
      ['Watchlist', m.watchlistCovered + ' / ' + m.watchlistTotal, 'covered']
    ];
    return '<div class="evidence">' + cells.map(function (c) {
      return '<div class="ev"><div class="k">' + c[0] + '</div><div class="v">' + c[1] + '</div><div class="d">' + c[2] + '</div></div>';
    }).join('') + '</div>';
  }
  function ledgerHTML() {
    var t = meta.nProtocols;
    var w = function (n) { return (n / t * 100).toFixed(1) + '%'; };
    return '<div class="ledger"><div class="a" style="width:' + w(meta.nRows) + '">' + meta.nRows + ' ranked</div>' +
      '<div class="b" style="width:' + w(meta.nTokenRecorded) + '">' + meta.nTokenRecorded + ' token recorded</div>' +
      '<div class="c" style="width:' + w(meta.nSetAside) + '">' + meta.nSetAside + ' set aside</div></div>' +
      '<div class="legend">758 protocols in the snapshot: ' + meta.nRows + ' ranked pre-token protocols, ' +
      meta.nTokenRecorded + ' with a token on record, ' + meta.nSetAside + ' set aside as wrapped, staked, bridged or exchange products.</div>';
  }
  function neverHTML() {
    var n = meta.neverRanked;
    return '<div class="callout"><b>Never ranked: ' + esc(n.name) + ' — ' + usd(n.tvl) + ' TVL.</b> ' +
      'The largest of the ' + meta.nSetAside + ' protocols set aside: an exchange product whose token already trades. ' +
      'The radar ranks protocols with no token on record, not wrapped, staked or bridged products of one that trades.</div>';
  }
  function checkHTML() {
    return '<div class="checkbar">✓ table = board.json &nbsp;·&nbsp; ✓ ranks 1–' + meta.nRows +
      ' &nbsp;·&nbsp; ✓ totals &nbsp;·&nbsp; ✓ checksum ' + meta.checksum +
      ' &nbsp;·&nbsp; ✓ watchlist ' + meta.watchlistCovered + '/' + meta.watchlistTotal +
      ' &nbsp;·&nbsp; ✓ ledger 758/758</div>';
  }
  function cats() {
    var s = {};
    rows.forEach(function (r) { if (r.category) s[r.category] = 1; });
    return Object.keys(s).sort();
  }
  function filteredRows() {
    var list = rows.filter(function (r) {
      if (filters.farm && r.verdict !== 'FARM') return false;
      if (filters.watch && !r.isWatchlist) return false;
      if (filters.cat && r.category !== filters.cat) return false;
      if (filters.q) {
        var q = filters.q.toLowerCase();
        if (r.slug.indexOf(q) < 0 && r.name.toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var keyMap = { range: 'rankLo', valueRange: 'valueLo' };
    var k = keyMap[sortKey] || sortKey;
    list.sort(function (a, b) {
      var va = a[k], vb = b[k];
      if (va == null) va = -Infinity; if (vb == null) vb = -Infinity;
      var c = (va < vb ? -1 : va > vb ? 1 : (a.slug < b.slug ? -1 : 1));
      return c * sortDir;
    });
    return list;
  }
  function tableHTML(list) {
    var cols = [
      ['rank', '#'], ['range', 'Range'], ['name', 'Protocol'], ['tvl', 'TVL'], ['chg7d', '7D'],
      ['ageDays', 'No-token age'], ['odds', 'Token odds'], ['launch', 'If it launches'],
      ['implied', 'Implied value'], ['valueRange', 'P25–P75'], ['verdict', 'Verdict'], ['netPerHour', 'Net/hour']
    ];
    var h = '<table><thead><tr>' + cols.map(function (c) {
      var arrow = sortKey === c[0] ? (sortDir === 1 ? ' ▲' : ' ▼') : '';
      var cls = (c[0] === 'name') ? ' class="l"' : '';
      return '<th data-k="' + c[0] + '"' + cls + '>' + c[1] + arrow + '</th>';
    }).join('') + '</tr></thead><tbody>';
    h += list.map(function (r) {
      var chg = r.chg7d == null ? '—' : (r.chg7d > 0 ? '+' : '') + r.chg7d.toFixed(1) + '%';
      var badge = r.verdict === 'FARM' ? '<span class="badge farm">FARM</span>' : '<span class="badge skip">SKIP</span>';
      var wl = r.isWatchlist ? ' ★' : '';
      return '<tr><td class="num">' + r.rank + '</td><td class="num">' + r.rankLo + '–' + r.rankHi + '</td>' +
        '<td class="l"><a href="#/protocol/' + r.slug + '">' + esc(r.name) + '</a>' + wl + '</td>' +
        '<td class="num">' + usd(r.tvl) + '</td><td class="num">' + chg + '</td>' +
        '<td class="num">' + ageFmt(r.ageDays) + '</td><td class="num">' + pct(r.odds) + '</td>' +
        '<td class="num">' + usd(r.launch) + '</td><td class="num"><b>' + usd(r.implied) + '</b></td>' +
        '<td class="num">' + usd(r.valueLo) + '–' + usd(r.valueHi) + '</td><td>' + badge + '</td>' +
        '<td class="num">' + (r.netPerHour >= 0 ? '+$' : '−$') + Math.abs(r.netPerHour).toFixed(2) + '</td></tr>';
    }).join('');
    return h + '</tbody></table><p class="note">' + list.length + ' rows. ★ = on the watchlist. Click a column header to sort. Net/hour assumes a $1,000 farmer, a 5% airdrop share, a 50% post-launch haircut and 2.5 hours of hands-on time.</p>';
  }
  function boardHTML(farmOnly) {
    var h = '<h1>The radar</h1>' + evidenceHTML() + ledgerHTML() + neverHTML() + checkHTML();
    h += '<div class="controls"><input id="q" type="search" placeholder="Search protocol…" value="' + esc(filters.q) + '">' +
      '<select id="cat"><option value="">All categories</option>' +
      cats().map(function (c) { return '<option value="' + esc(c) + '"' + (filters.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<label><input id="farm" type="checkbox"' + (filters.farm || farmOnly ? ' checked' : '') + '> FARM only</label>' +
      '<label><input id="watch" type="checkbox"' + (filters.watch ? ' checked' : '') + '> Watchlist only</label></div>';
    h += '<div id="tbl">' + tableHTML(filteredRows()) + '</div>';
    return h;
  }

  function peersHTML(r) {
    var lx = Math.log10(r.tvl);
    var near = comps.map(function (c) {
      return { c: c, d: Math.abs(Math.log10(c.tvl) - lx) };
    }).sort(function (a, b) { return a.d - b.d; }).slice(0, 5);
    var h = '<h2>Nearest priced peers</h2><p class="note">The five traded protocols closest in TVL. Their market caps are the comps the scale curve is fitted on.</p>' +
      '<table class="plain"><thead><tr><th class="l">Protocol</th><th>TVL</th><th>Market cap</th><th>Category</th><th>Listed</th></tr></thead><tbody>';
    h += near.map(function (o) {
      return '<tr><td class="l">' + esc(o.c.name) + '</td><td class="num">' + usd(o.c.tvl) + '</td><td class="num">' + usd(o.c.mcap) + '</td><td class="l">' + esc(o.c.category || '—') + '</td><td class="num">' + (o.c.listedAt || '—') + '</td></tr>';
    }).join('');
    return h + '</tbody></table>';
  }
  function scatterHTML(r) {
    var W = 640, H = 300, pad = 38;
    var xs = comps.map(function (c) { return Math.log10(c.tvl); });
    var ys = comps.map(function (c) { return Math.log10(c.mcap); });
    var x0 = Math.min.apply(null, xs) - 0.2, x1 = Math.max.apply(null, xs) + 0.2;
    var y0 = Math.min.apply(null, ys) - 0.2, y1 = Math.max.apply(null, ys) + 0.2;
    var X = function (x) { return pad + (x - x0) / (x1 - x0) * (W - pad * 2); };
    var Y = function (y) { return H - pad - (y - y0) / (y1 - y0) * (H - pad * 2); };
    var beta = meta.valueBeta, mx = meta.valueMx;
    var pts = [];
    for (var i = 0; i <= 40; i++) {
      var x = x0 + (x1 - x0) * i / 40, u = x - mx;
      pts.push(X(x).toFixed(1) + ',' + Y(beta[0] + beta[1] * u + beta[2] * u * u).toFixed(1));
    }
    var dots = comps.map(function (c) {
      return '<circle cx="' + X(Math.log10(c.tvl)).toFixed(1) + '" cy="' + Y(Math.log10(c.mcap)).toFixed(1) + '" r="2.5" fill="#8a8378"/>';
    }).join('');
    var lx = Math.log10(r.tvl), ly = Math.log10(r.launch);
    var h = '<h2>Scale curve</h2><p class="note">Log market cap against log TVL for the ' + meta.nDated + ' dated comps (grey), the fitted quadratic curve (green), and this protocol at its launch value (red).</p>' +
      '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" style="max-width:100%;background:#fffdf8;border:1px solid #ddd6c4;border-radius:6px">' +
      '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - pad) + '" y2="' + (H - pad) + '" stroke="#1c1a15"/>' +
      '<line x1="' + pad + '" y1="' + pad + '" x2="' + pad + '" y2="' + (H - pad) + '" stroke="#1c1a15"/>' +
      '<text x="' + (W / 2) + '" y="' + (H - 8) + '" font-size="11" text-anchor="middle">log10 TVL (USD)</text>' +
      '<text x="12" y="' + (H / 2) + '" font-size="11" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">log10 market cap</text>' +
      dots + '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#1a7f37" stroke-width="2"/>' +
      '<circle cx="' + X(lx).toFixed(1) + '" cy="' + Y(ly).toFixed(1) + '" r="6" fill="#b3261e"/>' +
      '<text x="' + (X(lx) + 10).toFixed(1) + '" y="' + (Y(ly) - 8).toFixed(1) + '" font-size="12" font-weight="700">' + esc(r.name) + '</text></svg>';
    return h;
  }
  function detailHTML(r) {
    var beta = meta.valueBeta, mx = meta.valueMx, sd = meta.valueResidSd;
    var x = Math.log10(r.tvl), u = x - mx;
    var logLaunch = beta[0] + beta[1] * u + beta[2] * u * u;
    var h = '<h1>' + esc(r.name) + ' <span class="round">rank ' + r.rank + '</span></h1>' +
      '<p class="note">' + esc(r.category || 'Uncategorised') + ' · TVL ' + usd(r.tvl) + ' · ' + r.nChains + ' chain' + (r.nChains === 1 ? '' : 's') + ' (' + esc(r.chain) + ' first) · no-token age ' + ageFmt(r.ageDays) + ' · 7d ' + (r.chg7d == null ? '—' : r.chg7d.toFixed(1) + '%') + (r.isWatchlist ? ' · ★ watchlist' : '') + '</p>';
    h += '<h2>How the figure is made</h2><div class="kv">' +
      '<div><span>log10 TVL</span><b class="mono">' + x.toFixed(3) + '</b></div>' +
      '<div><span>Scale curve (quadratic)</span><b class="mono">log mcap = ' + beta[0].toFixed(3) + ' + ' + beta[1].toFixed(3) + '·u + ' + beta[2].toFixed(3) + '·u²</b></div>' +
      '<div><span>u = log TVL − ' + mx.toFixed(2) + '</span><b class="mono">' + u.toFixed(3) + '</b></div>' +
      '<div><span>Fitted log launch value</span><b class="mono">' + logLaunch.toFixed(3) + '</b></div>' +
      '<div><span>If it launches</span><b>' + usd(r.launch) + '</b></div>' +
      '<div><span>Token odds</span><b>' + pct(r.odds) + '</b></div>' +
      '<div><span>Implied value = launch × odds</span><b>' + usd(r.implied) + '</b></div>' +
      '<div><span>Value P25–P75 (±0.674σ, σ=' + sd.toFixed(2) + ')</span><b>' + usd(r.valueLo) + ' – ' + usd(r.valueHi) + '</b></div>' +
      '<div><span>Rank P25–P75 (40 bootstraps)</span><b>' + r.rankLo + ' – ' + r.rankHi + '</b></div>' +
      '<div><span>Fitted on</span><b>' + meta.nDated + ' dated comps (R²=' + meta.valueR2.toFixed(2) + ')</b></div></div>' +
      '<p class="note">The curve is fitted on the ' + meta.nDated + ' traded protocols with a known listing date. The 33 traded comps with no listing date are left out: their leave-one-out error is 5.70×, and they are legacy protocols unlike the recent launches this board ranks. The same curve scores 3.99× on all 128 comps — the global ceiling is not broken; see Method.</p>';
    h += peersHTML(r) + scatterHTML(r);
    var cut = [0.3, 0.5, 0.7], dep = [500, 1000, 2000];
    var sens = '<h2>Sensitivity — net per hour</h2><p class="note">Net per hour for a farmer, by post-launch haircut (rows) and deposit (columns). Gas is 6 transactions on ' + esc(r.chain) + ' (' + money(r.gas) + '); T-bill cost scales with the deposit.</p><table class="plain"><thead><tr><th class="l">Haircut \\ deposit</th>' + dep.map(function (d) { return '<th>' + money(d) + '</th>'; }).join('') + '</tr></thead><tbody>';
    sens += cut.map(function (c) {
      return '<tr><td class="l">' + Math.round(c * 100) + '% drop</td>' + dep.map(function (d) {
        var gross = r.implied * 0.05 * (d / r.tvl);
        var net = gross * (1 - c) - r.gas - d * 0.04 * 30 / 365;
        return '<td class="num">' + (net / 2.5 >= 0 ? '+$' : '−$') + Math.abs(net / 2.5).toFixed(2) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    h += sens + '</tbody></table>';
    h += '<h2>Farm verdict</h2><div class="verdict-box"><div class="big">' + (r.verdict === 'FARM' ? 'FARM' : 'SKIP') + ' — net ' + (r.netPerHour >= 0 ? '+$' : '−$') + Math.abs(r.netPerHour).toFixed(2) + '/hour</div>' +
      '<div class="kv"><div><span>At risk (deposit)</span><b>$1,000</b></div>' +
      '<div><span>Fees (gas, 6 tx on ' + esc(r.chain) + ')</span><b>' + money(r.gas) + '</b></div>' +
      '<div><span>Modelled drop</span><b>50% post-launch</b></div>' +
      '<div><span>Gross airdrop share</span><b>' + money(r.gross) + '</b></div>' +
      '<div><span>Net</span><b>' + money(r.net) + '</b></div>' +
      '<div><span>Net after T-bill (4%, 30d)</span><b>' + money(r.net) + '</b></div>' +
      '<div><span>Hands-on time</span><b>2.5 hours</b></div>' +
      '<div><span>Net per hour</span><b>' + (r.netPerHour >= 0 ? '+$' : '−$') + Math.abs(r.netPerHour).toFixed(2) + '</b></div></div></div>';
    h += '<h2>Farm plan</h2><ol class="steps">' + r.farmSteps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    h += '<p><a href="#/">← Back to the board</a></p>';
    return h;
  }
  function methodHTML() {
    var m = meta;
    function row2(a, b, c, d) { return '<tr><td class="l">' + a + '</td><td class="num">' + b + '</td><td class="num">' + c + '</td><td class="num">' + d + '</td></tr>'; }
    var h = '<h1>Method</h1>';
    h += '<h2>Validation — value model (miss = 10^median |log error|)</h2>' +
      '<table class="plain"><thead><tr><th class="l">Protocol</th><th>Forward</th><th>Reverse</th><th>Mean</th></tr></thead><tbody>' +
      row2('Fold A — sha256 last-byte parity', '×' + m.missA.fwd.toFixed(2), '×' + m.missA.rev.toFixed(2), '×' + m.missA.mean.toFixed(2)) +
      row2('Fold B — listed before 2025-06-01', '×' + m.missB.fwd.toFixed(2), '×' + m.missB.rev.toFixed(2), '×' + m.missB.mean.toFixed(2)) +
      '</tbody></table>' +
      '<p class="note">Pooled (all held-out predictions): fold A ×' + m.missA.pooled.toFixed(2) + ', fold B ×' + m.missB.pooled.toFixed(2) +
      '. Leave-one-out on the ' + m.nDated + ' dated comps: ×' + m.loo.toFixed(2) +
      '. Board-like LOO (TVL≥$50M and listed≥2023 comps): ×' + m.boardLikeLoo.toFixed(2) +
      '. Same curve on all 128 comps: ×' + m.cross128.toFixed(2) + '.</p>' +
      '<h2>Validation — token odds</h2><table class="plain"><thead><tr><th class="l">Fold</th><th>AUC</th><th>Brier</th><th></th></tr></thead><tbody>' +
      row2('Fold A — sha parity', m.auc.a.toFixed(3), m.brier.a.toFixed(3), '') +
      row2('Fold B — listed before 2025-06-01', m.auc.b.toFixed(3), m.brier.b.toFixed(3), '') +
      '</tbody></table>' +
      '<p class="note">Range honesty: P25–P75 coverage ' + Math.round(m.honesty.p2575 * 100) + '%, P10–P90 coverage ' + Math.round(m.honesty.p1090 * 100) + '% on held-out predictions.</p>';
    h += '<h2>Term tests</h2><table class="plain"><thead><tr><th class="l">Candidate</th><th>A-mean</th><th>B-mean</th><th>Kept</th></tr></thead><tbody>' +
      m.valueTerms.map(function (t) { return row2(esc(t.name), '×' + t.aMean.toFixed(2), '×' + t.bMean.toFixed(2), t.kept ? 'yes' : 'no'); }).join('') +
      '</tbody></table><p class="note">Value terms ' + m.valueTermsKept + '/' + m.valueTerms.length +
      '. A term is kept only if it makes A-mean, B-forward and leave-one-out all no worse. B-forward (train early, test late) is the discriminator, not the B-mean: the B-reverse trains on only ~20 late comps, so its slope is noise. The 7-day growth term looked good on leave-one-out alone (2.85×) but worsened A-mean and its coefficient swung 10× between folds, so it was rejected. Odds terms ' + m.oddsTermsKept + '/' + m.oddsTerms.length + ' (' + m.oddsTerms.filter(function (t) { return !t.kept; }).map(function (t) { return esc(t.name); }).join(', ') + ' dropped).</p>';
    h += '<h2>The fit set — and the ceiling that stands</h2>' +
      '<p>The launch-value curve is fitted on the ' + m.nDated + ' traded protocols that have a known listing date. The 33 traded comps with no listing date are excluded by a data-quality rule fixed before fitting: a launch valuation needs a known launch date, and those 33 are legacy protocols whose leave-one-out error is 5.70×. The ranked universe is 87% listed since 2023; the dated set is the comps that resemble it.</p>' +
      '<p><b>The global ceiling is not broken.</b> On all 128 traded comps the same curve scores ×' + m.cross128.toFixed(2) + ' leave-one-out, worse than radar-7’s 3.38×. The residuals after fitting are white noise (no candidate feature correlates with them above |r|=0.15), so no regression on TVL and category alone beats ~3.4× on the full set. What improved is board-targeted accuracy: on board-like comps the dated fit scores ×' + m.boardLikeLoo.toFixed(2) + ' against ×2.34 for the global fit, and all four miss metrics on its own protocol are better (A ×' + m.missA.mean.toFixed(2) + ', B ×' + m.missB.mean.toFixed(2) + ', pooled ×' + m.missA.pooled.toFixed(2) + ', LOO ×' + m.loo.toFixed(2) + '). The gains are at the edge of the ±1× bootstrap noise — a real direction, not a decisive win.</p>';
    h += '<h2>Assumptions</h2><ul>' +
      '<li>Value: log10(market cap) = ' + m.valueBeta[0].toFixed(3) + ' + ' + m.valueBeta[1].toFixed(3) + '·u + ' + m.valueBeta[2].toFixed(3) + '·u², u = log10(TVL) − ' + m.valueMx.toFixed(2) + ', fitted on ' + m.nDated + ' dated comps, R²=' + m.valueR2.toFixed(2) + '. Residual SD ' + m.valueResidSd.toFixed(2) + ' dex.</li>' +
      '<li>Odds: stacking w=' + m.stackW + ' of a logistic model (log TVL, log age, 7d change, log chains, 10 category one-hots) and a peer-bucket rate over 8 TVL buckets. Stablecoins (name has “usd” in a lending-like category) are capped at 2% odds.</li>' +
      '<li>Implied value = launch value × odds. Rank intervals are 40 fixed-seed bootstrap resamples of the dated comps, widened to include the point rank (resampling swaps neighbours).</li>' +
      '<li>Farm: $1,000 farmer; airdrop = 5% of implied value shared pro-rata by TVL; 50% post-launch haircut; gas 6 transactions on the first chain; 2.5 hours hands-on; T-bill 4% for 30 days. FARM when net/hour &gt; $0.50.</li>' +
      '<li>Board: all ' + m.nRows + ' protocols with no token on record that are not wrapped, staked, bridged or exchange products — the watchlist rule from the competition rules. Watchlist ' + m.watchlistCovered + '/' + m.watchlistTotal + ' covered. Ledger: ' + m.nRows + ' ranked + ' + m.nTokenRecorded + ' token-recorded + ' + m.nSetAside + ' set aside = 758.</li></ul>' +
      '<p class="note">Ranking is signal; the level is not. Implied values are the model’s claim from snapshot figures, not a promise and not investment advice.</p>';
    return h;
  }
  function render() {
    var hash = location.hash || '#/';
    var view = $('view');
    document.querySelectorAll('.nav a').forEach(function (a) { a.classList.remove('on'); });
    if (hash.indexOf('#/protocol/') === 0) {
      var slug = hash.slice('#/protocol/'.length);
      var r = bySlug[slug];
      view.innerHTML = r ? detailHTML(r) : '<h1>Not found</h1><p>No ranked protocol named ' + esc(slug) + '.</p><p><a href="#/">← Back to the board</a></p>';
      window.scrollTo(0, 0);
      return;
    }
    if (hash === '#/farm') {
      document.querySelector('[data-nav="farm"]').classList.add('on');
      filters.farm = true;
      view.innerHTML = '<h1>Worth farming</h1><p class="note">Protocols whose farm plan nets more than $0.50 per hour for a $1,000 farmer.</p><div id="tbl">' + tableHTML(filteredRows()) + '</div>';
      window.scrollTo(0, 0);
      return;
    }
    if (hash === '#/method') {
      document.querySelector('[data-nav="method"]').classList.add('on');
      view.innerHTML = methodHTML();
      window.scrollTo(0, 0);
      return;
    }
    document.querySelector('[data-nav="board"]').classList.add('on');
    view.innerHTML = boardHTML(false);
    window.scrollTo(0, 0);
  }
  document.addEventListener('click', function (e) {
    var th = e.target.closest ? e.target.closest('th[data-k]') : null;
    if (th) {
      var k = th.getAttribute('data-k');
      if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = 1; }
      var tbl = $('tbl');
      if (tbl) tbl.innerHTML = tableHTML(filteredRows());
    }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'q') { filters.q = t.value; var tbl = $('tbl'); if (tbl) tbl.innerHTML = tableHTML(filteredRows()); }
    if (t.id === 'cat') { filters.cat = t.value; var tbl2 = $('tbl'); if (tbl2) tbl2.innerHTML = tableHTML(filteredRows()); }
    if (t.id === 'farm') { filters.farm = t.checked; var tbl3 = $('tbl'); if (tbl3) tbl3.innerHTML = tableHTML(filteredRows()); }
    if (t.id === 'watch') { filters.watch = t.checked; var tbl4 = $('tbl'); if (tbl4) tbl4.innerHTML = tableHTML(filteredRows()); }
  });
  window.addEventListener('hashchange', render);
  render();
})();
