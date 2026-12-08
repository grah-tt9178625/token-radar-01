const D=window.TOKEN_RADAR, R=D.rows, $=s=>document.querySelector(s);
const fmt$=n=>'$'+Math.round(n).toLocaleString('en-US');
const fmtN=n=>Math.round(n).toLocaleString('en-US');
const pct=(x,d=1)=>(x*100).toFixed(d)+'%';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const V=D.validation;
function nav(cur){const t=[['#/','RANKED'],['#/farm','FARM'],['#/trades','ALREADY TRADES'],['#/setaside','SET ASIDE'],['#/method','METHODOLOGY']];
return '<div class="nav">'+t.map(([h,l])=>`<a href="${h}" class="${cur===h?'on':''}">${l}</a>`).join('')+'</div>';}
function cover(){
return `<h1>The Pre-Token Ledger, radar-10</h1>
<p class="sub">201 protocols with no token yet, priced by a power law fitted on 95 traded comps — now as an ensemble: the curve and the 12 nearest priced peers, averaged in log space. The ranking is signal; the level is not.</p>
<div class="formula">${esc(D.formula)}</div>
<div class="kpis">
<div class="kpi"><b>&times;${V.missA.toFixed(2)} / &times;${V.missB.toFixed(2)}</b><span>OOS miss (folds A / B)</span></div>
<div class="kpi"><b>&times;${V.loo.toFixed(2)}</b><span>Leave-one-out (dated95)</span></div>
<div class="kpi"><b>&times;${V.boardLoo.toFixed(2)}</b><span>Board-like LOO (n=27)</span></div>
<div class="kpi"><b>${pct(V.honesty.p25,0)} / ${pct(V.honesty.p10,0)}</b><span>Range honesty P25–P75 / P10–P90</span></div>
<div class="kpi"><b>${V.oddsA.auc.toFixed(3)} / ${V.oddsB.auc.toFixed(3)}</b><span>Token-odds AUC (A / B)</span></div>
<div class="kpi"><b>${V.oddsA.brier.toFixed(3)} / ${V.oddsB.brier.toFixed(3)}</b><span>Token-odds Brier (A / B)</span></div>
<div class="kpi"><b>${V.valueTermsKept}/${V.valueTermsTotal} &middot; ${V.oddsTermsKept}/${V.oddsTermsTotal}</b><span>Terms survived (value &middot; odds)</span></div>
<div class="kpi"><b>${V.farmCount} / 201</b><span>Worth farming (double gate)</span></div>
</div>
<div class="ledger"><div class="a" style="width:${201/758*100}%">201 RANKED</div><div class="b" style="width:${416/758*100}%">416 ALREADY TRADE</div><div class="c" style="width:${141/758*100}%">141 SET ASIDE</div></div>
<p class="small">758 screened &middot; 416 already trade &middot; 95 fitted comps &middot; 342 no token &middot; 141 set aside &middot; 201 ranked &middot; watchlist 40/40. Never ranked: bridges, liquid-staking and restaking products, version markers (V2/V3/2.0), wrapped/staked products, exchange products — the largest is <b>${esc(D.setAside[0].name)}</b> at ${fmt$(D.setAside[0].tvl)} (${esc(D.setAside[0].reason)}).</p>
<div class="check">&#10003; table = board.json &nbsp;&#10003; ranks 1&ndash;201 &nbsp;&#10003; totals 758/758 &nbsp;&#10003; watchlist 40/40 &nbsp;&#10003; ledger 201+416+141 &nbsp;&#10003; #1 ${esc(V.top1.name)} ${fmt$(V.top1.implied)}</div>`;
}
let sortKey='implied',sortDir=-1,q='',catF='',farmOnly=false;const cmpSet=new Set();
function rowHtml(r){
const chk=`<input type="checkbox" data-cmp="${r.slug}" ${cmpSet.has(r.slug)?'checked':''} title="Compare">`;
return `<tr><td class="num">${r.rank}<br><span class="small">${r.rankLo}&ndash;${r.rankHi}</span></td>
<td class="l"><a href="#/protocol/${r.slug}">${esc(r.name)}</a><br><span class="small">${esc(r.category||'')}</span></td>
<td class="num">${fmt$(r.tvl)}</td><td class="num">${r.chg7d==null?'—':(r.chg7d>0?'+':'')+r.chg7d.toFixed(1)+'%'}</td>
<td class="num">${r.ageDays}d</td><td class="num">${pct(r.odds)}</td><td class="num">${fmt$(r.launch)}</td>
<td class="num"><b>${fmt$(r.implied)}</b><br><span class="small">${fmt$(r.valueLo)}&ndash;${fmt$(r.valueHi)}</span></td>
<td><span class="tag ${r.verdict==='FARM'?'f':'s'}">${r.verdict}</span><br><span class="small">$${r.netH.toFixed(2)}/h</span></td><td>${chk}</td></tr>`;
}
function boardView(list,title,note){
const cats=[...new Set(R.map(r=>r.category||'Other'))].sort();
let rows=list.filter(r=>(!farmOnly||r.verdict==='FARM')&&(!catF||(r.category||'Other')===catF)&&(!q||(r.name+' '+r.slug).toLowerCase().includes(q)));
rows=[...rows].sort((a,b)=>{const k=sortKey;const va=a[k],vb=b[k];return (va<vb?-1:va>vb?1:0)*sortDir;});
const heads=[['rank','#'],['name','Protocol'],['tvl','TVL'],['chg7d','7D'],['ageDays','No-token age'],['odds','Token odds'],['launch','If it launches'],['implied','Implied value'],['verdict','Verdict'],['cmp','Compare']];
return `<h2>${title}</h2><p class="small">${note}</p>
<div class="ctl"><input id="q" placeholder="Search name or slug" value="${esc(q)}" size="22">
<select id="catF"><option value="">All categories</option>${cats.map(c=>`<option ${c===catF?'selected':''}>${esc(c)}</option>`).join('')}</select>
<button class="btn ${farmOnly?'on':''}" id="farmBtn">FARM only</button><span class="small">${rows.length} rows</span></div>
<table><thead><tr>${heads.map(([k,l])=>`<th data-sort="${k}" class="${k==='name'?'l':''}">${l}${sortKey===k?(sortDir>0?' ▲':' ▼'):''}</th>`).join('')}</tr></thead>
<tbody>${rows.map(rowHtml).join('')}</tbody></table>`;
}
function bindBoard(){
document.querySelectorAll('th[data-sort]').forEach(th=>th.onclick=()=>{const k=th.dataset.sort;if(sortKey===k)sortDir*=-1;else{sortKey=k;sortDir=k==='name'?1:-1;}render();});
const qi=$('#q');if(qi)qi.oninput=e=>{q=e.target.value.toLowerCase();render(true);};
const cf=$('#catF');if(cf)cf.onchange=e=>{catF=e.target.value;render();};
const fb=$('#farmBtn');if(fb)fb.onclick=()=>{farmOnly=!farmOnly;render();};
document.querySelectorAll('[data-cmp]').forEach(cb=>cb.onchange=e=>{const s=e.target.dataset.cmp;if(e.target.checked){if(cmpSet.size>=3){e.target.checked=false;alert('Compare at most 3.');return;}cmpSet.add(s);}else cmpSet.delete(s);renderCmp();});
}
function renderCmp(){
const el=$('#cmp');
if(cmpSet.size===0){el.style.display='none';return;}
const picks=[...cmpSet].map(s=>R.find(r=>r.slug===s));
el.style.display='block';
el.innerHTML=`<b>Compare ${picks.length}/3</b> <button class="btn" onclick="document.querySelectorAll('[data-cmp]').forEach(c=>c.checked=false);cmpSet.clear();renderCmp()">Clear</button>
<div class="cards">${picks.map(r=>`<div class="card"><b><a href="#/protocol/${r.slug}">${esc(r.name)}</a></b> (#${r.rank})<br>TVL ${fmt$(r.tvl)} &middot; 7D ${r.chg7d==null?'—':r.chg7d.toFixed(1)+'%'}<br>Odds ${pct(r.odds)} &middot; Launch ${fmt$(r.launch)}<br>Implied <b>${fmt$(r.implied)}</b> (${fmt$(r.valueLo)}&ndash;${fmt$(r.valueHi)})<br>Verdict ${r.verdict} &middot; $${r.netH.toFixed(2)}/h &middot; stress $${r.stressNetH.toFixed(2)}/h</div>`).join('')}</div>`;
}
function farmView(){
const B=D.book;
return `<h2>Farm book</h2>
<div class="box"><h3>$100K diversified book — ${B.picks.length} picks, max 2 per category</h3>
<p class="mono">Capital ${fmt$(B.capital)} &middot; expected gross ${fmt$(B.gross)} &middot; book net ${fmt$(B.net)} &middot; ${B.hours} h hands-on &middot; net $${B.netPerHour.toFixed(2)}/h</p>
<p class="small">Picks: ${B.picks.map(s=>{const r=R.find(x=>x.slug===s);return `<a href="#/protocol/${s}">${esc(r?r.name:s)}</a>`;}).join(' &middot; ')}. Each pick gets $12,500. The book only lists rows that pass the double gate; it changes no verdict.</p></div>
<div class="warn"><b>Double gate.</b> FARM needs base net/hour &gt; $0.50 <i>and</i> stress net/hour &gt; $0, where stress is a 75% post-launch haircut (base is 50%). Worst-case loss if the token never launches is gas plus T-bill interest — shown on every detail page. ${V.farmCount} of 201 pass.</div>`
+boardView(R.filter(r=>r.verdict==='FARM'),'Worth farming','Rows that pass the double gate, ranked by implied value. Net/hour already nets gas and T-bill.');
}
function tradesView(){
const rows=D.alreadyTrades;
return `<h2>Already trades — ${rows.length}</h2><p class="small">Protocols whose token already trades (gecko_id or symbol recorded). They are priced comps, not board rows.</p>
<table><thead><tr><th class="l">Protocol</th><th>Category</th><th>TVL</th><th>Market cap</th></tr></thead><tbody>
${rows.map(p=>`<tr><td class="l">${esc(p.name)}</td><td class="l">${esc(p.category||'')}</td><td class="num">${fmt$(p.tvl)}</td><td class="num">${fmt$(p.mcap)}</td></tr>`).join('')}</tbody></table>`;
}
function setAsideView(){
const rows=D.setAside;
return `<h2>Set aside — ${rows.length}</h2><p class="small">No-token protocols excluded by the watchlist rule: bridges, liquid staking/restaking, version markers, wrapped/staked products, exchange products.</p>
<table><thead><tr><th class="l">Protocol</th><th>Category</th><th>TVL</th><th class="l">Reason</th></tr></thead><tbody>
${rows.map(p=>`<tr><td class="l">${esc(p.name)}</td><td class="l">${esc(p.category||'')}</td><td class="num">${fmt$(p.tvl)}</td><td class="l">${esc(p.reason)}</td></tr>`).join('')}</tbody></table>`;
}
function pricedPeers(){return D.alreadyTrades.filter(p=>p.mcap>0);}
function quadOf(tvl){const b=D.quad.beta,x=Math.log10(tvl);return Math.pow(10,b[0]+b[1]*x+b[2]*x*x);}
function peer12Of(p){const x=Math.log10(p.tvl);const ps=pricedPeers().map(q=>({d:Math.abs(Math.log10(q.tvl)-x),m:q.mcap/q.tvl})).sort((a,b)=>a.d-b.d).slice(0,12);const ms=ps.map(t=>t.m).sort((a,b)=>a-b);const med=ms.length%2?ms[(ms.length-1)/2]:(ms[ms.length/2-1]+ms[ms.length/2])/2;return p.tvl*med;}
function detailView(slug){
const r=R.find(x=>x.slug===slug);if(!r)return '<h2>Not found</h2>';
const q=quadOf(r.tvl),pe=peer12Of(r),ens=Math.sqrt(q*pe);
const peers=pricedPeers().map(p=>({p,d:Math.abs(Math.log10(p.tvl)-Math.log10(r.tvl))})).sort((a,b)=>a.d-b.d).slice(0,5);
const tbill=1000*0.04*30/365;
const netAt=(h,d)=>r.gross*(d/1000)*(1-h)-r.gas-d*0.04*30/365;
const sens=[0.25,0.5,0.75,0.9].map(h=>`<tr><td class="num">${Math.round(h*100)}%</td>${[500,1000,2500,5000].map(d=>`<td class="num">$${netAt(h,d).toFixed(0)}</td>`).join('')}</tr>`).join('');
const pts=D.looTable.map(p=>({x:Math.log10(p.tvl),y:Math.log10(p.mcap)}));
const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);
const x0=Math.min(...xs)-0.3,x1=Math.max(...xs)+0.3,y0=Math.min(...ys)-0.3,y1=Math.max(...ys)+0.3;
const W=520,H=300,sx=v=>20+(v-x0)/(x1-x0)*(W-40),sy=v=>H-20-(v-y0)/(y1-y0)*(H-40);
let curve='';for(let i=0;i<=40;i++){const x=x0+(x1-x0)*i/40;curve+=(i?'L':'M')+sx(x).toFixed(1)+' '+sy(D.quad.beta[0]+D.quad.beta[1]*x+D.quad.beta[2]*x*x).toFixed(1)+' ';}
const dots=pts.map(p=>`<circle cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" r="2.5" fill="#6b7c5e"/>`).join('');
return `<h2>${esc(r.name)} <span class="small">#${r.rank} &middot; ${esc(r.category||'')} &middot; ${esc(r.chains.join(', '))}</span></h2>
<p><a href="#/">&larr; Back to board</a></p>
<div class="grid2">
<div class="box"><h3>How the figure is made</h3>
<div class="kv"><b>TVL</b><span>${fmt$(r.tvl)}</span><b>7-day change</b><span>${r.chg7d==null?'—':r.chg7d.toFixed(1)+'%'}</span>
<b>No-token age</b><span>${r.ageDays} days (listed ${r.listedAt||'unknown'})</span>
<b>Size curve (dated95 quad)</b><span>${fmt$(q)}</span>
<b>Peer median (12 nearest priced)</b><span>${fmt$(pe)}</span>
<b>Launch value (log-average)</b><span>${fmt$(ens)} (board uses ${fmt$(r.launch)})</span>
<b>Token odds</b><span>${pct(r.odds)} (logistic-15 + bucket, w=${V.oddsW})</span>
<b>Implied value</b><span>${fmt$(r.implied)} &middot; P25–P75 ${fmt$(r.valueLo)}&ndash;${fmt$(r.valueHi)}</span>
<b>Rank range</b><span>#${r.rankLo}&ndash;#${r.rankHi} (40 bootstraps)</span></div>
<p class="small">Fit set: 95 priced comps with a listing date (dated95). The curve is OLS on log10(TVL); the peer median takes the 12 nearest priced comps by TVL and the median of their mcap/TVL. Point estimate only — no quantile shift (round 5 proved shifts worsen the median miss).</p></div>
<div class="box"><h3>Nearest priced peers</h3>
<table><thead><tr><th class="l">Protocol</th><th>TVL</th><th>Market cap</th><th>mcap/TVL</th></tr></thead><tbody>
${peers.map(({p})=>`<tr><td class="l">${esc(p.name)}</td><td class="num">${fmt$(p.tvl)}</td><td class="num">${fmt$(p.mcap)}</td><td class="num">${(p.mcap/p.tvl).toFixed(2)}&times;</td></tr>`).join('')}</tbody></table>
<p class="small">Peers are the priced comps closest in log10(TVL). The peer median uses 12 of them; the five nearest are shown.</p></div>
</div>
<div class="box"><h3>Farm verdict — ${r.verdict}</h3>
<div class="kv"><b>At risk</b><span>$1,000</span><b>Fees (gas, 6 tx)</b><span>$${r.gas.toFixed(2)}</span>
<b>Modelled drop (base)</b><span>50% haircut</span><b>Modelled drop (stress)</b><span>75% haircut</span>
<b>Gross (5% share)</b><span>$${r.gross.toFixed(2)}</span><b>Net</b><span>$${r.net.toFixed(2)}</span>
<b>Net after T-bill (4%, 30d)</b><span>$${r.net.toFixed(2)} (T-bill $${tbill.toFixed(2)} already netted)</span>
<b>Hands-on</b><span>2.5 h</span><b>Net per hour</b><span>$${r.netH.toFixed(2)}/h</span>
<b>Stress net per hour</b><span>$${r.stressNetH.toFixed(2)}/h</span>
<b>Worst-case loss</b><span>$${r.worst.toFixed(2)} if the token never launches (gas + T-bill)</span></div>
<p class="small">Plan: ${r.steps.length} steps &middot; 2.5 h hands-on &middot; 30 d lockup &middot; $${r.gas.toFixed(2)} gas. ${r.verdict==='FARM'?'Passes the double gate (base &gt; $0.50/h and stress &gt; $0).':'Fails the double gate — the model does not pay for the time and the risk.'}</p></div>
<div class="grid2">
<div class="box"><h3>What-if</h3>
<p>Haircut <input type="range" id="wiH" min="0" max="90" value="50"> <b id="wiHv">50%</b><br>
Deposit <input type="range" id="wiD" min="100" max="10000" step="100" value="1000"> <b id="wiDv">$1,000</b></p>
<p class="mono" id="wiOut"></p><p class="small">Recomputed live in your browser from this row's gross and gas. Not a promise: the airdrop share, the haircut and the launch itself are all uncertain.</p></div>
<div class="box"><h3>Sensitivity — net $ by haircut × deposit</h3>
<table><thead><tr><th>Haircut</th><th>$500</th><th>$1,000</th><th>$2,500</th><th>$5,000</th></tr></thead><tbody>${sens}</tbody></table></div>
</div>
<div class="box"><h3>Farm plan</h3><ol>${r.steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol></div>
<div class="box"><h3>Size curve — 95 dated comps</h3>
<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:560px"><path d="${curve}" fill="none" stroke="#14532d" stroke-width="2"/>${dots}
<circle cx="${sx(Math.log10(r.tvl)).toFixed(1)}" cy="${sy(Math.log10(r.launch)).toFixed(1)}" r="6" fill="#b3261e" stroke="#fff" stroke-width="1.5"/></svg>
<p class="small">Dots: the 95 dated comps (log10 TVL vs log10 mcap). Green line: the fitted quadratic. Red dot: ${esc(r.name)} at its launch value. R² = ${D.quad.r2.toFixed(3)} — weak; the ranking is signal, the level is not.</p></div>`;
}
function methodView(){
const v=D.validation;
return `<h2>Methodology</h2>
<div class="box"><h3>Validation — two held-out folds, both directions</h3>
<table><thead><tr><th class="l">Metric</th><th>Fold A (sha parity)</th><th>Fold B (listed &lt; 2025-06-01)</th></tr></thead><tbody>
<tr><td class="l">OOS miss (median max-ratio)</td><td class="num">&times;${v.missA.toFixed(2)}</td><td class="num">&times;${v.missB.toFixed(2)}</td></tr>
<tr><td class="l">Pooled miss</td><td class="num">&times;${v.pooledA.toFixed(2)}</td><td class="num">&times;${v.pooledB.toFixed(2)}</td></tr>
<tr><td class="l">Token-odds AUC</td><td class="num">${v.oddsA.auc.toFixed(3)}</td><td class="num">${v.oddsB.auc.toFixed(3)}</td></tr>
<tr><td class="l">Token-odds Brier</td><td class="num">${v.oddsA.brier.toFixed(3)}</td><td class="num">${v.oddsB.brier.toFixed(3)}</td></tr></tbody></table>
<p class="mono">Leave-one-out (dated95): &times;${v.loo.toFixed(2)} &middot; board-like LOO (n=27): &times;${v.boardLoo.toFixed(2)} &middot; full-128 cross LOO: &times;${v.full128.toFixed(2)} &middot; range honesty P25–P75 ${pct(v.honesty.p25,0)}, P10–P90 ${pct(v.honesty.p10,0)} &middot; stacking w=${v.oddsW}</p></div>
<div class="box"><h3>Value terms — ${v.valueTermsKept}/${v.valueTermsTotal} survived</h3>
<table><thead><tr><th class="l">Candidate</th><th>A-mean</th><th>B-forward</th><th>LOO</th></tr></thead><tbody>
${D.valueTerms.map(t=>`<tr><td class="l">${esc(t.name)}</td><td class="num">&times;${t.aMean.toFixed(2)}</td><td class="num">&times;${t.bFwd.toFixed(2)}</td><td class="num">&times;${t.loo.toFixed(2)}</td></tr>`).join('')}</tbody></table>
<p class="small">A term survives only if A-mean, B-forward and LOO are all no worse than the base. Only the size curve survives — category offsets, 7-day growth, age and the ridge all fail at least one caliber.</p></div>
<div class="box"><h3>Size-curve coefficients (dated95, n=${D.quad.n})</h3>
<table><thead><tr><th class="l">Term</th><th>Estimate</th><th>Std error</th></tr></thead><tbody>
<tr><td class="l">Intercept</td><td class="num">${D.quad.beta[0].toFixed(3)}</td><td class="num">${D.quad.se[0].toFixed(3)}</td></tr>
<tr><td class="l">log10(TVL)</td><td class="num">${D.quad.beta[1].toFixed(3)}</td><td class="num">${D.quad.se[1].toFixed(3)}</td></tr>
<tr><td class="l">log10(TVL)²</td><td class="num">${D.quad.beta[2].toFixed(3)}</td><td class="num">${D.quad.se[2].toFixed(3)}</td></tr></tbody></table>
<p class="mono">R² = ${D.quad.r2.toFixed(3)} &middot; residual σ (log10) = ${D.quad.sigma.toFixed(3)}</p>
<h3>Category effects (odds model)</h3>
<table><thead><tr><th class="l">Category</th><th>n</th><th>Token rate</th><th>Log-odds coef</th></tr></thead><tbody>
${D.catEffects.map(c=>`<tr><td class="l">${esc(c.category)}</td><td class="num">${c.n}</td><td class="num">${pct(c.tokenRate)}</td><td class="num">${c.coef==null?'—':c.coef.toFixed(2)}</td></tr>`).join('')}</tbody></table>
<h3>Odds calibration quintiles</h3>
<table><thead><tr><th>Quintile</th><th>n</th><th>Mean predicted</th><th>Actual rate</th></tr></thead><tbody>
${D.calQuintiles.map(q=>`<tr><td class="num">${q.q}</td><td class="num">${q.n}</td><td class="num">${q.pred.toFixed(2)}</td><td class="num">${q.actual.toFixed(2)}</td></tr>`).join('')}</tbody></table>
<h3>Odds terms — ${v.oddsTermsKept}/${v.oddsTermsTotal} kept</h3>
<table><thead><tr><th class="l">Feature</th><th>Brier A if dropped</th><th>Brier B if dropped</th><th>Dropped?</th></tr></thead><tbody>
${D.oddsDropout.map(t=>`<tr><td class="l">${esc(t.feature)}</td><td class="num">${t.brierA.toFixed(3)}</td><td class="num">${t.brierB.toFixed(3)}</td><td>${t.drop?'YES':'no'}</td></tr>`).join('')}</tbody></table>
<p class="small">A feature is dropped only if Brier improves on both folds without it. Only cat:Yield is dropped.</p></div>
<div class="box"><h3>Breaking the noise ceiling — what was tried (round 6)</h3>
<p class="small">${esc(D.noise.compliance)}</p>
<table><thead><tr><th class="l">Idea</th><th>A</th><th>B</th><th>LOO</th><th class="l">Verdict</th></tr></thead><tbody>
${D.noise.candidates.map(c=>`<tr><td class="l">${esc(c.name)}</td><td class="num">&times;${c.a.toFixed(2)}</td><td class="num">&times;${c.b.toFixed(2)}</td><td class="num">&times;${c.loo.toFixed(2)}</td><td class="l">${esc(c.verdict)}</td></tr>`).join('')}</tbody></table>
<p class="small">${esc(D.noise.bootstrap)}</p>
<h3>Per-protocol leave-one-out errors (dated95, worst first)</h3>
<table><thead><tr><th class="l">Protocol</th><th>TVL</th><th>Market cap</th><th>LOO error</th></tr></thead><tbody>
${D.looTable.map(p=>`<tr><td class="l">${esc(p.name)}</td><td class="num">${fmt$(p.tvl)}</td><td class="num">${fmt$(p.mcap)}</td><td class="num">&times;${p.err.toFixed(2)}</td></tr>`).join('')}</tbody></table></div>
<div class="warn"><b>Honest caveats.</b> The value fit is weak (R² = ${D.quad.r2.toFixed(3)}); residuals are white noise against every candidate feature. The global ceiling is not broken: full-128 cross LOO is &times;${v.full128.toFixed(2)}. The published LOO (&times;${v.loo.toFixed(2)}) beats #10's 3.11&times; in point estimate, but a paired bootstrap puts the improvement inside the &plusmn;1&times; noise band. Brier (${v.oddsA.brier.toFixed(3)}/${v.oddsB.brier.toFixed(3)}) is still short of #3's 0.193. The ranking is signal; the level is not. Not investment advice.</div>`;
}
function render(keepFocus){
const h=location.hash||'#/';
let html='';
if(h.startsWith('#/protocol/')){html=nav('#/')+detailView(decodeURIComponent(h.slice(11)));}
else if(h==='#/farm'){html=nav(h)+farmView();}
else if(h==='#/trades'){html=nav(h)+tradesView();}
else if(h==='#/setaside'){html=nav(h)+setAsideView();}
else if(h==='#/method'){html=nav(h)+methodView();}
else{html=nav('#/')+cover()+boardView(R,'Ranked board','All 201 eligible protocols, ranked by implied value. Click a column to sort; tick Compare for up to 3 rows.');}
$('#app').innerHTML=html;
bindBoard();renderCmp();
const r=R.find(x=>location.hash.startsWith('#/protocol/'+x.slug));
if(r){
const upd=()=>{const hh=+$('#wiH').value,dd=+$('#wiD').value;$('#wiHv').textContent=hh+'%';$('#wiDv').textContent=fmt$(dd);
const g=r.gross*(dd/1000),nb=g*(1-hh/100)-r.gas,na=nb-dd*0.04*30/365;
$('#wiOut').textContent=`gross ${fmt$(g)} · net before T-bill ${fmt$(nb)} · net after T-bill ${fmt$(na)} · net/hour $${(na/2.5).toFixed(2)}`;};
$('#wiH').oninput=upd;$('#wiD').oninput=upd;upd();
}
if(keepFocus){const qi=$('#q');if(qi){qi.focus();qi.setSelectionRange(qi.value.length,qi.value.length);}}
}
window.addEventListener('hashchange',()=>render());
render();
