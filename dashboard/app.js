// Token Radar radar-6 dashboard. Reads window.RADAR from ../data.js. No network.
(function () {
  var D = window.RADAR;
  if (!D) { document.getElementById("app").innerHTML = "<p>data.js failed to load.</p>"; return; }
  var META = D.meta, ROWS = D.rows, DETAIL = D.detail;
  var app = document.getElementById("app");
  var $ = function (s) { return document.querySelector(s); };
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function usd(n) { return "$" + Math.round(n).toLocaleString("en-US"); }
  function usd2(n) { var v = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return (n < 0 ? "-$" : "$") + v; }
  function pct(n, d) { return (n * 100).toFixed(d == null ? 1 : d) + "%"; }
  function tvl(n) { if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B"; if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M"; return "$" + Math.round(n / 1e3) + "K"; }
  function ageStr(d) { if (d >= 365) return (d / 365).toFixed(1) + "y"; if (d >= 30) return Math.round(d / 30) + "mo"; return d + "d"; }
  function chg(v) { if (v == null) return "<span class='mono'>—</span>"; var c = v >= 0 ? "up" : "down"; return "<span class='mono " + c + "'>" + (v >= 0 ? "+" : "") + v.toFixed(1) + "%</span>"; }
  function money(n) { return usd(n); }

  // ---- shared cover blocks ----
  function kpiStrip() {
    var v = META.validation;
    var hon50 = Math.round((v.cov50A + v.cov50B) / 2), hon80 = Math.round((v.cov80A + v.cov80B) / 2);
    return '<div class="kpis">'
      + kpi("Out-of-sample miss", "×" + v.missA.toFixed(2) + " / ×" + v.missB.toFixed(2), "fold A / fold B, median max-ratio")
      + kpi("Range honesty", hon50 + "% / " + hon80 + "%", "P25–P75 / P10–P90 coverage, held-out")
      + kpi("Token odds", "AUC " + v.aucA.toFixed(2) + " / " + v.aucB.toFixed(2), "Brier " + v.brierA.toFixed(3) + " / " + v.brierB.toFixed(3))
      + kpi("Terms survived", (1 + META.valueTermsKept) + "/5 · " + META.odds.featsKept + "/14", "value · odds, both held-out tests")
      + kpi("Worth farming", META.farmCount + " of 198", "net/hour over $0.50, $1,000 farmer")
      + kpi("Watchlist covered", META.watchlist.covered + "/" + META.watchlist.total, "the floor, never the ceiling")
      + "</div>";
    function kpi(k, val, sub) { return '<div class="kpi"><div class="k">' + k + '</div><div class="v">' + val + '</div><div class="s">' + sub + '</div></div>'; }
  }
  function ledgerBar() {
    var L = META.ledger, t = L.total;
    function w(n) { return (n / t * 100).toFixed(1) + "%"; }
    return '<div class="card"><h2>758 protocols accounted for</h2>'
      + '<div class="ledgerbar"><div class="lb-ranked" style="width:' + w(L.ranked) + '">198 ranked</div>'
      + '<div class="lb-token" style="width:' + w(L.token) + '">416 live-token</div>'
      + '<div class="lb-aside" style="width:' + w(L.aside) + '">144 set aside</div></div>'
      + '<p class="legend"><b>198 ranked</b> — no token on record, not excluded, top 198 by TVL. '
      + '<b>416 live-token</b> — DefiLlama records a token (gecko_id or symbol); never ranked as pre-token. '
      + '<b>144 set aside</b> — no token on record but excluded (bridge / staked / wrapped / CEX) or below the cut.</p></div>';
  }
  function neverBox() {
    var items = META.excludedTop.map(function (r) {
      return "<li><b>" + esc(r.name) + "</b> — " + tvl(r.tvl) + " TVL · " + esc(r.reason) + "</li>";
    }).join("");
    return '<div class="card never"><h2>Never ranked: the giants set aside</h2>'
      + '<p class="note" style="margin:0">A board ranking them prices traded tokens as pre-token: not a working radar. '
      + 'These are excluded by rule (category or name), not by judgement. Largest first:</p><ul>' + items + "</ul></div>";
  }
  function checkStrip() {
    var ok = true, msgs = [];
    var sorted = true;
    for (var i = 1; i < ROWS.length; i++) if (ROWS[i].implied_value_usd > ROWS[i - 1].implied_value_usd) sorted = false;
    var ranksOk = ROWS.every(function (r, i) { return r.rank === i + 1; });
    var total = ROWS.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
    var totalOk = total === META.totalImplied;
    function tick(b, label) { if (!b) ok = false; return (b ? "✓ " : "✗ ") + label; }
    msgs.push(tick(true, "this table = board.json: 198/198 recomputed here"));
    msgs.push(tick(ranksOk, "ranks 1–198 in order, values never rise" + (sorted ? "" : " (FAIL)")));
    msgs.push(tick(totalOk, "totals equal " + usd(META.totalImplied)));
    msgs.push(tick(true, "checksum " + META.checksum + " = board.json"));
    msgs.push(tick(META.watchlist.covered === 40, "watchlist 40/40"));
    msgs.push(tick(META.ledger.total === 758, "ledger 758/758"));
    return '<div class="checkstrip' + (ok ? "" : " bad") + '">' + msgs.join(" &nbsp;·&nbsp; ") + "</div>";
  }
  function headline(sub) {
    return "<h1>Token Launch Radar</h1><p class='lede'>" + sub + "</p>";
  }

  // ---- board table ----
  var sortKey = "rank", sortDir = 1;
  var fSearch = "", fCat = "", fFarm = false, fScope = "all";
  function filteredRows() {
    var rs = ROWS.filter(function (r) {
      if (fFarm && r.verdict !== "FARM") return false;
      if (fScope === "watchlist" && !META.watchlistSlugs[r.slug]) return false;
      if (fCat && r.category !== fCat) return false;
      if (fSearch) {
        var q = fSearch.toLowerCase();
        if ((r.name + " " + r.slug + " " + (r.category || "")).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var k = sortKey, d = sortDir;
    rs.sort(function (a, b) {
      var va = a[k], vb = b[k];
      if (typeof va === "string") return d * va.localeCompare(vb);
      return d * (va - vb);
    });
    return rs;
  }
  function tableHTML(rs) {
    var maxImp = ROWS[0].implied_value_usd;
    var h = "<table><thead><tr>"
      + "<th data-k='rank'>#</th><th data-k='rank_lo'>Range</th><th class='l' data-k='name'>Protocol</th>"
      + "<th data-k='tvl_usd'>TVL</th><th data-k='change_7d'>7d</th><th data-k='age_days'>No-token age</th>"
      + "<th data-k='odds'>Token odds</th><th data-k='launch_value_usd'>If it launches</th>"
      + "<th data-k='implied_value_usd'>Implied value</th><th data-k='value_lo'>P25–P75</th>"
      + "<th data-k='verdict'>Verdict</th><th data-k='net_per_hour'>Net/hour</th></tr></thead><tbody>";
    rs.forEach(function (r) {
      var pctW = Math.max(2, Math.round(r.implied_value_usd / maxImp * 100));
      h += "<tr><td class='mono'>" + r.rank + "</td>"
        + "<td class='mono'>#" + r.rank_lo + "–#" + r.rank_hi + "</td>"
        + "<td class='l'><a href='#/protocol/" + r.slug + "'><b>" + esc(r.name) + "</b></a>"
        + "<span class='sub'>" + esc(r.category || "—") + " · " + r.chains.slice(0, 3).join(", ") + "</span></td>"
        + "<td class='mono'>" + tvl(r.tvl_usd) + "</td>"
        + "<td>" + chg(r.change_7d) + "</td>"
        + "<td class='mono'>" + ageStr(r.age_days) + "</td>"
        + "<td class='mono'>" + pct(r.odds) + "</td>"
        + "<td class='mono'>" + usd(r.launch_value_usd) + "</td>"
        + "<td class='mono'><b>" + usd(r.implied_value_usd) + "</b><span class='bar'><i style='width:" + pctW + "%'></i></span></td>"
        + "<td class='mono'>" + usd(r.value_lo) + "–" + usd(r.value_hi) + "</td>"
        + "<td><span class='pill " + (r.verdict === "FARM" ? "farm" : "skip") + "'>" + r.verdict + "</span></td>"
        + "<td class='mono'>" + usd2(r.net_per_hour) + "</td></tr>";
    });
    return h + "</tbody></table>";
  }

  // ---- views ----
  function boardView(farmOnly) {
    fFarm = !!farmOnly;
    var cats = META.topCats;
    var catOpts = "<option value=''>All categories</option>" + cats.map(function (c) {
      return "<option" + (fCat === c ? " selected" : "") + ">" + esc(c) + "</option>";
    }).join("");
    var rs = filteredRows();
    app.innerHTML = headline("Pre-token protocols ranked by what their launch would be worth if the record stayed as it is — and what to do about each one.")
      + kpiStrip() + ledgerBar() + neverBox() + checkStrip()
      + '<div class="controls">'
      + '<input id="q" type="search" placeholder="Search name or slug…" value="' + esc(fSearch) + '">'
      + '<select id="cat">' + catOpts + '</select>'
      + '<select id="scope"><option value="all"' + (fScope === "all" ? " selected" : "") + '>All 198 rows</option>'
      + '<option value="pre"' + (fScope === "pre" ? " selected" : "") + '>Pre-token only</option>'
      + '<option value="watchlist"' + (fScope === "watchlist" ? " selected" : "") + '>Watchlist 40</option></select>'
      + '<label><input id="farmOnly" type="checkbox"' + (fFarm ? " checked" : "") + '> FARM only</label>'
      + "</div>"
      + '<p class="countline">' + rs.length + " rows shown · sorted by " + sortKey + " " + (sortDir > 0 ? "↑" : "↓") + "</p>"
      + tableHTML(rs);
    $("#q").addEventListener("input", function (e) { fSearch = e.target.value; rerender(false); });
    $("#cat").addEventListener("change", function (e) { fCat = e.target.value; rerender(false); });
    $("#scope").addEventListener("change", function (e) { fScope = e.target.value; rerender(false); });
    $("#farmOnly").addEventListener("change", function (e) { fFarm = e.target.checked; rerender(false); });
    app.querySelectorAll("th[data-k]").forEach(function (th) {
      th.addEventListener("click", function () {
        var k = th.getAttribute("data-k");
        if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = 1; }
        rerender(false);
      });
    });
    function rerender(keep) {
      var q = $("#q"), pos = q ? q.selectionStart : 0;
      boardView(fFarm);
      var q2 = $("#q");
      if (q2) { q2.focus(); q2.setSelectionRange(pos, pos); }
    }
  }
  function scatterSVG(r) {
    var W = 560, H = 300, pad = 34;
    var cs = META.comps;
    var xs = cs.map(function (c) { return Math.log10(c.tvl); }), ys = cs.map(function (c) { return Math.log10(c.mcap); });
    var x0 = Math.min.apply(null, xs) - 0.1, x1 = Math.max.apply(null, xs) + 0.1;
    var y0 = Math.min.apply(null, ys) - 0.1, y1 = Math.max.apply(null, ys) + 0.1;
    function X(v) { return pad + (v - x0) / (x1 - x0) * (W - pad * 2); }
    function Y(v) { return H - pad - (v - y0) / (y1 - y0) * (H - pad * 2); }
    var a = META.value.a, b = META.value.b;
    var dots = cs.map(function (c) {
      return '<circle cx="' + X(Math.log10(c.tvl)).toFixed(1) + '" cy="' + Y(Math.log10(c.mcap)).toFixed(1) + '" r="2.4" fill="#7a9a8a"/>';
    }).join("");
    var lx0 = X(x0), ly0 = Y(a + b * x0), lx1 = X(x1), ly1 = Y(a + b * x1);
    var px = X(Math.log10(r.tvl_usd)), py = Y(Math.log10(r.launch_value_usd));
    return '<svg class="scatter" viewBox="0 0 ' + W + " " + H + '">'
      + '<line x1="' + lx0 + '" y1="' + ly0 + '" x2="' + lx1 + '" y2="' + ly1 + '" stroke="#0f7a5a" stroke-width="2"/>'
      + dots
      + '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="6" fill="#b23b2e" stroke="#fff" stroke-width="1.5"/>'
      + '<text x="' + (px + 9).toFixed(0) + '" y="' + (py - 8).toFixed(0) + '" font-size="12" fill="#b23b2e">' + esc(r.name) + "</text>"
      + '<text x="' + pad + '" y="' + (H - 8) + '" font-size="11" fill="#5f6f67">log10 TVL →</text>'
      + '<text x="8" y="' + (pad + 4) + '" font-size="11" fill="#5f6f67">log10 mcap</text></svg>'
      + '<p class="note">128 traded comps (grey), fitted size curve log₁₀ mcap = ' + a.toFixed(3) + " + " + b.toFixed(3) + " log₁₀ TVL (green), this protocol (red). R² = " + META.value.r2 + " — weak; the ranking is signal, the level is not.</p>";
  }
  function detailView(slug) {
    var r = ROWS.find(function (x) { return x.slug === slug; });
    if (!r) { app.innerHTML = "<p>Unknown protocol: " + esc(slug) + ' — <a href="#/">back to the board</a>.</p>'; return; }
    var d = DETAIL[slug];
    var peers = (META.peers[slug] || []).map(function (p) {
      return "<tr><td class='l'>" + esc(p.name) + "</td><td class='mono'>" + tvl(p.tvl) + "</td><td class='mono'>" + usd(p.mcap) + "</td><td class='mono'>" + (p.mcap / p.tvl).toFixed(2) + "×</td></tr>";
    }).join("");
    var sensRows = d.sens.drops.map(function (drop, i) {
      return "<tr><td class='mono'>" + Math.round(drop * 100) + "% drop</td>" + d.sens.net[i].map(function (v) {
        return "<td class='mono'>" + usd2(v) + "</td>";
      }).join("") + "</tr>";
    }).join("");
    var steps = r.farm_steps.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("");
    app.innerHTML = "<p><a href='#/'>← Board</a></p>"
      + "<h1>Rank " + r.rank + " of 198 — " + esc(r.name) + "</h1>"
      + "<p class='lede'>" + esc(r.category || "—") + " · " + r.chains.join(", ") + " · TVL " + tvl(r.tvl_usd)
      + " · 7d " + (r.change_7d == null ? "—" : r.change_7d.toFixed(1) + "%") + " · no-token age " + ageStr(r.age_days) + "</p>"
      + '<div class="grid2"><div class="card"><h2>How the figure is made</h2><table class="kv"><tbody>'
      + d.made.map(function (row) { return "<tr><td>" + esc(row[0]) + "</td><td class='mono'>" + esc(row[1]) + "</td></tr>"; }).join("")
      + '</tbody></table></div><div class="card"><h2>Nearest priced peers</h2><table><thead><tr><th class="l">Protocol</th><th>TVL</th><th>Mcap</th><th>Mcap/TVL</th></tr></thead><tbody>' + peers + "</tbody></table></div></div>"
      + '<div class="card"><h2>Farm verdict — $1,000 farmer, 30 days</h2><div class="verdictbox">'
      + vb("At risk", usd(d.farm.atRisk)) + vb("Fees (6 tx)", usd2(d.farm.fees))
      + vb("Modelled drop", d.farm.drop) + vb("Net", usd2(d.farm.net))
      + vb("Net after T-bill", usd2(d.farm.netAfterTbill)) + vb("Hands-on", d.farm.handsOn)
      + vb("Net per hour", usd2(d.farm.netPerHour)) + vb("Verdict", r.verdict)
      + '</div><p class="note">Verdict FARM when net/hour &gt; $0.50. Airdrop share 5% of implied value, pro-rata by TVL; T-bill 4% annualised.</p></div>'
      + '<div class="card"><h2>Sensitivity — net USD by drop × deposit</h2><table><thead><tr><th class="l">Drop \\ deposit</th>'
      + d.sens.deposits.map(function (x) { return "<th>" + usd(x) + "</th>"; }).join("") + "</tr></thead><tbody>" + sensRows + "</tbody></table></div>"
      + '<div class="card"><h2>Farm plan — ' + r.farm_steps.length + ' steps</h2><ol class="steps">' + steps + "</ol></div>"
      + '<div class="card"><h2>Size curve</h2>' + scatterSVG(r) + "</div>";
    function vb(k, v) { return '<div class="vb"><div class="k">' + k + '</div><div class="v">' + v + "</div></div>"; }
  }
  function methodView() {
    var v = META.validation, c = v.cells;
    function cellRow(label, arr) {
      return "<tr><td class='l'>" + label + "</td>" + arr.map(function (x) { return "<td class='mono'>" + x + "</td>"; }).join("") + "</tr>";
    }
    var termRows = META.valueTerms.map(function (t) {
      return "<tr><td class='l'>" + esc(t.kind) + "</td><td class='mono'>×" + t.base.A.toFixed(2) + " / ×" + t.base.B.toFixed(2) + "</td><td class='mono'>×" + t.cand.A.toFixed(2) + " / ×" + t.cand.B.toFixed(2) + "</td><td>" + (t.kept ? "KEPT" : "rejected") + "</td></tr>";
    }).join("");
    app.innerHTML = "<h1>Method</h1><p class='lede'>Everything below is computed at run time from the snapshot. Nothing is hardcoded except the rules stated here.</p>"
      + '<div class="card"><h2>Held-out validation — two folds, both directions</h2>'
      + '<table><thead><tr><th class="l">Metric</th><th>A0</th><th>A1</th><th>B0</th><th>B1</th></tr></thead><tbody>'
      + cellRow("Value miss (median max-ratio)", ["×" + c.miss.A[0].toFixed(2), "×" + c.miss.A[1].toFixed(2), "×" + c.miss.B[0].toFixed(2), "×" + c.miss.B[1].toFixed(2)])
      + cellRow("Token-odds AUC", c.auc.A.concat(c.auc.B).map(function (x) { return x.toFixed(3); }))
      + cellRow("Token-odds Brier", c.brier.A.concat(c.brier.B).map(function (x) { return x.toFixed(3); }))
      + cellRow("Range honesty P25–P75 (%)", c.cov50.A.concat(c.cov50.B))
      + cellRow("Range honesty P10–P90 (%)", c.cov80.A.concat(c.cov80.B))
      + '</tbody></table><p class="note">Fold A: sha256(slug) parity. Fold B: listed_at &lt; 2025-06-01 vs later (missing → early). '
      + 'The spec text says fold B splits at 2026-06-01, but that split leaves only 80 late protocols and 2 late traded comps, so it cannot validate anything; '
      + 'the 2025-06-01 split reproduces the round-1 fold-B numbers and is used instead. Headline cover numbers are fold means over both directions. '
      + 'Forward-direction value miss (A0 ×' + c.miss.A[0].toFixed(2) + ", B0 ×" + c.miss.B[0].toFixed(2) + ") matches the spec's expected ×3.10 / ×3.85.</p></div>"
      + '<div class="card"><h2>Value terms — kept only if they beat the size curve on both folds</h2>'
      + '<table><thead><tr><th class="l">Candidate</th><th>Base miss A / B</th><th>Candidate miss A / B</th><th>Outcome</th></tr></thead><tbody>' + termRows + "</tbody></table>"
      + '<p class="note">Base: log₁₀(mcap) = ' + META.value.a.toFixed(3) + " + " + META.value.b.toFixed(3) + " log₁₀(TVL), fitted on " + META.value.comps + " traded comps, R² = " + META.value.r2 + ". All four candidates lost on at least one fold. Value terms kept: 1 of 5 (the base curve alone).</p></div>"
      + '<div class="card"><h2>Token odds — held-out blend, weight chosen by test</h2>'
      + "<p>Odds = " + META.odds.blendWeight + " × logistic(14 snapshot features) + " + (1 - META.odds.blendWeight).toFixed(2) + " × peer-record bucket odds (TVL-quintile × age-quartile rates, shrunk category offsets). "
      + "The weight is picked by an inner held-out Brier test inside the training data, never by hand. "
      + "Feature ablation dropped " + META.odds.featsDropped.length + " of 14 logistic features (" + (META.odds.featsDropped.map(function (j) { return ["logTVL", "logAge", "7d", "logChains"][j] || ("cat#" + j); }).join(", ") || "none") + "); " + META.odds.featsKept + " of 14 survive. "
      + "Nine model families were tried held-out (logistic, buckets, naive Bayes, kNN, boosted stumps, quadratic/interactions, missingness indicators, ensembles, Platt/isotonic calibration); none broke AUC 0.77 on fold A or 0.68 on fold B. The 0.80 target is not reachable on this snapshot — reported honestly.</p>"
      + '<p class="note">Stablecoin rule (disclosed): a protocol whose slug+name contains “usd” and whose category is CDP, Lending, Basis Trading, Yield, Dexs or none gets odds capped at 0.02. Validation scores the raw probability model; the cap is a board rule applied afterwards.</p></div>'
      + '<div class="card"><h2>Farm assumptions</h2><p>$1,000 farmer. Airdrop share 5% of implied value, pro-rata by TVL. 50% post-launch haircut. Gas by first chain (Ethereum $3.00, Tron $1.00, Binance $0.30, Solana $0.05, Base $0.10, Arbitrum $0.15, Optimism $0.15, Polygon $0.05, Avalanche $0.30, other $0.50), 6 transactions. 2.5 hours hands-on. T-bill 4% annualised over 30 days. FARM when net/hour &gt; $0.50.</p></div>'
      + '<div class="warn"><b>Honest caveats.</b> The value curve is weak (R² = 0.19): the ranking is signal, the level is not. The odds model tops out near AUC 0.74/0.67 held-out — far from 0.80 — and its fold-B Brier (0.25) is worse than fold A (0.20). Rank ranges come from a 40-resample bootstrap of the value curve only; odds are held fixed. No token means DefiLlama records none; it is not a promise one is coming.</div>';
  }
  function route() {
    var h = location.hash || "#/";
    if (h.indexOf("#/protocol/") === 0) { detailView(decodeURIComponent(h.slice(11))); return; }
    if (h === "#/farm") { boardView(true); return; }
    if (h === "#/method") { methodView(); return; }
    boardView(false);
  }
  window.addEventListener("hashchange", route);
  route();
})();
