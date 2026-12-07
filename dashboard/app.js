/* Token Radar dashboard: sortable, filterable, detail view. Reads window.RADAR from data.js, no network. */
const rows = window.RADAR.rows;
const tbody = document.querySelector('#board tbody');
const catSel = document.getElementById('cat');
const q = document.getElementById('q');
const minTvl = document.getElementById('minTvl');
const countEl = document.getElementById('count');
const detail = document.getElementById('detail');
const sortBtn = document.getElementById('sortBtn');
let sortKey = 'rank';
const cats = [...new Set(rows.map(r => r.category).filter(Boolean))].sort();
cats.forEach(c => { const o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o); });
function fmt(n){ return n==null ? '—' : n.toLocaleString('en-US'); }
function filtered(){
  const term = q.value.trim().toLowerCase();
  const cat = catSel.value;
  const min = Number(minTvl.value)||0;
  let list = rows.filter(r => (!cat || r.category===cat) && r.tvl_usd>=min && (!term || r.name.toLowerCase().includes(term) || r.slug.includes(term)));
  list = [...list].sort((a,b)=> sortKey==='implied' ? b.implied_value_usd-a.implied_value_usd : a.rank-b.rank);
  return list;
}
function render(){
  const list = filtered();
  countEl.textContent = list.length + ' of ' + rows.length + ' rows';
  tbody.innerHTML = '';
  list.slice(0,200).forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td>'+r.rank+'</td><td>'+r.name+'</td><td>'+(r.category||'—')+'</td><td>'+r.chains.join(', ')+'</td><td class="num">'+fmt(r.tvl_usd)+'</td><td class="num">'+(r.change_7d==null?'—':r.change_7d)+'</td><td class="num">'+(r.age_days==null?'—':r.age_days)+'</td><td class="num">'+fmt(r.implied_value_usd)+'</td>';
    tr.addEventListener('click', ()=> showDetail(r));
    tbody.appendChild(tr);
  });
  if(list.length) showDetail(list[0]);
}
function showDetail(r){
  detail.innerHTML = '<h2>#'+r.rank+' '+r.name+'</h2><p>Category: '+(r.category||'—')+' · Chains: '+r.chains.join(', ')+' · TVL $'+fmt(r.tvl_usd)+' · 7d '+(r.change_7d==null?'—':r.change_7d+'%')+' · Age '+(r.age_days==null?'—':r.age_days+' days')+' · Implied value $'+fmt(r.implied_value_usd)+'. Snapshot records no token for this protocol.</p><h3>Farm plan</h3><ol>'+r.farm_steps.map(s=>'<li>'+s+'</li>').join('')+'</ol>';
}
sortBtn.addEventListener('click', ()=>{ sortKey = sortKey==='rank' ? 'implied' : 'rank'; sortBtn.textContent = 'Sort: '+sortKey; render(); });
[q,catSel,minTvl].forEach(el=> el.addEventListener('input', render));
render();
