/* Token Radar dashboard, radar-3 edition.
 * Reads window.RADAR from data.js (rows + live[]), no network.
 * Views: the ranked board, or the live-token list behind the toggle.
 * Sort by clicking a column header (Rank, TVL, 7d, Implied); the
 * sort button cycles rank / implied for touch users. Filters
 * (search, category, min TVL) apply to the board view only.
 */
const boardRows = window.RADAR.rows;
const liveRows = window.RADAR.live || [];
const tbody = document.querySelector('#board tbody');
const thead = document.querySelector('#board thead tr');
const catSel = document.getElementById('cat');
const q = document.getElementById('q');
const minTvl = document.getElementById('minTvl');
const countEl = document.getElementById('count');
const detail = document.getElementById('detail');
const sortBtn = document.getElementById('sortBtn');
const liveBtn = document.getElementById('liveBtn');

let view = 'board'; // 'board' | 'live'
let sortKey = 'rank';
let sortDir = 1;

const cats = [...new Set(boardRows.map(r => r.category).filter(Boolean))].sort();
cats.forEach(c => { const o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o); });

function fmt(n){ return n == null ? '—' : n.toLocaleString('en-US'); }
function pct(n){ return n == null ? '—' : n; }

/** Build one table row for a board entry. */
function renderRow(r){
  const tr = document.createElement('tr');
  tr.innerHTML = '<td>' + r.rank + '</td>'
    + '<td>' + escapeHtml(r.name) + '</td>'
    + '<td>' + escapeHtml(r.category || '—') + '</td>'
    + '<td>' + r.chains.map(escapeHtml).join(', ') + '</td>'
    + '<td class="num">' + fmt(r.tvl_usd) + '</td>'
    + '<td class="num">' + pct(r.change_7d) + '</td>'
    + '<td class="num">' + fmt(r.age_days) + '</td>'
    + '<td class="num">' + fmt(r.implied_value_usd) + '</td>';
  tr.addEventListener('click', () => showDetail(r));
  return tr;
}

/** Build one table row for a live (already-traded) token. */
function renderLiveRow(r, i){
  const tr = document.createElement('tr');
  tr.innerHTML = '<td>' + (i + 1) + '</td>'
    + '<td>' + escapeHtml(r.name) + '</td>'
    + '<td>' + escapeHtml(r.category || '—') + '</td>'
    + '<td>' + r.chains.map(escapeHtml).join(', ') + '</td>'
    + '<td class="num">' + fmt(r.tvl_usd) + '</td>'
    + '<td class="num">' + pct(r.change_7d) + '</td>'
    + '<td class="num">—</td>'
    + '<td class="num">' + fmt(r.mcap_usd) + '</td>';
  tr.addEventListener('click', () => showLiveDetail(r));
  return tr;
}

function escapeHtml(s){
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sortList(list){
  const key = sortKey;
  const dir = sortDir;
  const val = (r) => {
    if(key === 'tvl') return r.tvl_usd || 0;
    if(key === 'change') return r.change_7d == null ? -Infinity : r.change_7d;
    if(key === 'implied') return r.implied_value_usd || r.mcap_usd || 0;
    return r.rank || 0;
  };
  return [...list].sort((a, b) => (val(a) - val(b)) * dir);
}

function filteredBoard(){
  const term = q.value.trim().toLowerCase();
  const cat = catSel.value;
  const min = Number(minTvl.value) || 0;
  return boardRows.filter(r =>
    (!cat || r.category === cat)
    && r.tvl_usd >= min
    && (!term || r.name.toLowerCase().includes(term) || r.slug.includes(term)));
}

function render(){
  tbody.innerHTML = '';
  if(view === 'live'){
    const list = sortList(liveRows);
    countEl.textContent = list.length + ' live tokens (market cap, not a launch ranking)';
    thead.innerHTML = '<tr><th data-k="rank">#</th><th>Name</th><th>Category</th><th>Chains</th><th data-k="tvl">TVL $</th><th data-k="change">7d %</th><th>Age d</th><th data-k="implied">Mcap $</th></tr>';
    list.forEach((r, i) => tbody.appendChild(renderLiveRow(r, i)));
    if(list.length) showLiveDetail(list[0]);
    return;
  }
  const list = sortList(filteredBoard());
  countEl.textContent = list.length + ' of ' + boardRows.length + ' rows';
  thead.innerHTML = '<tr><th data-k="rank">Rank</th><th>Name</th><th>Category</th><th>Chains</th><th data-k="tvl">TVL $</th><th data-k="change">7d %</th><th>Age d</th><th data-k="implied">Implied $</th></tr>';
  list.slice(0, 200).forEach(r => tbody.appendChild(renderRow(r)));
  if(list.length) showDetail(list[0]);
}

function showDetail(r){
  detail.innerHTML = '<h2>#' + r.rank + ' ' + escapeHtml(r.name) + '</h2>'
    + '<p>Category: ' + escapeHtml(r.category || '—') + ' · Chains: ' + r.chains.map(escapeHtml).join(', ')
    + ' · TVL $' + fmt(r.tvl_usd) + ' · 7d ' + (r.change_7d == null ? '—' : r.change_7d + '%')
    + ' · Age ' + (r.age_days == null ? '—' : r.age_days + ' days')
    + ' · Implied value $' + fmt(r.implied_value_usd)
    + '. Snapshot records no token for this protocol.</p>'
    + '<h3>Farm plan</h3><ol>' + r.farm_steps.map(s => '<li>' + escapeHtml(s) + '</li>').join('') + '</ol>';
}

function showLiveDetail(r){
  detail.innerHTML = '<h2>' + escapeHtml(r.name) + ' — live token</h2>'
    + '<p>Category: ' + escapeHtml(r.category || '—') + ' · Chains: ' + r.chains.map(escapeHtml).join(', ')
    + ' · TVL $' + fmt(r.tvl_usd) + ' · 7d ' + (r.change_7d == null ? '—' : r.change_7d + '%')
    + ' · Market cap $' + fmt(r.mcap_usd)
    + '. This token already trades: it is shown for comparison, never ranked as a launch.</p>';
}

// Click a column header to sort by it; click again to reverse.
thead.addEventListener('click', (ev) => {
  const th = ev.target.closest('th[data-k]');
  if(!th) return;
  const k = th.getAttribute('data-k');
  if(sortKey === k){ sortDir = -sortDir; } else { sortKey = k; sortDir = k === 'rank' ? 1 : -1; }
  sortBtn.textContent = 'Sort: ' + sortKey;
  render();
});

sortBtn.addEventListener('click', () => {
  sortKey = sortKey === 'rank' ? 'implied' : 'rank';
  sortDir = sortKey === 'rank' ? 1 : -1;
  sortBtn.textContent = 'Sort: ' + sortKey;
  render();
});

liveBtn.addEventListener('click', () => {
  view = view === 'board' ? 'live' : 'board';
  liveBtn.textContent = view === 'live' ? 'Show board' : 'Live tokens';
  liveBtn.classList.toggle('active', view === 'live');
  render();
});

[q, catSel, minTvl].forEach(el => el.addEventListener('input', render));
render();
