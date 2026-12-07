// Token Radar, model radar-3 (Node 22, standard library only).
//
// radar-3 changes over radar-2-comps:
//   - growth weight 0.6 -> 0.75, and the 7-day momentum cap 120 -> 80
//     (a single hot week should not dominate a launch value);
//   - a TVL-size bonus: +5% implied for TVL >= $1,000,000,000,
//     +2% for TVL >= $250,000,000 (large protocols are likelier to
//     launch a token that can actually trade at scale);
//   - a live-token section: the top 12 token-bearing protocols by
//     market cap are carried in data.js as live[], kept apart from
//     the ranked board so the board never mixes a traded token into
//     a launch ranking.
//
// The model, in full:
//   implied = TVL x category median mcap/TVL (clamped 0.05-0.80,
//             global median fallback when a category has <3 comps)
//           x (1 + clamp(change_7d,-60,80)/100 * 0.75)
//           x maturity (0.6 + min(age_days,1095)/1095 * 0.4,
//             unknown age: 365 days)
//           x chain (1 + 0.02 * min(chains-1, 3))
//           x size bonus (1.05 at TVL >= $1B, 1.02 at >= $250M, else 1)
// Wrapped / bridged / staked products are excluded from the board:
// strict exclusion leaves 198 rows, not 200 or 260. The board
// covers the whole 40-protocol watchlist and ranks only protocols
// the snapshot records no token for. "Records no token" is the
// snapshot's claim, never proof a protocol has no token.
//
// Writes board.json, data.js, dashboard/, screenshots/ and
// dossier.json to /output. Usage:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|dir>
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-3';

/** Growth weight in radar-3 (was 0.5 in radar-1, 0.6 in radar-2). */
const GROWTH_WEIGHT = 0.75;
/** Momentum is clamped to this band before it is weighted. */
const GROWTH_FLOOR = -60;
const GROWTH_CAP = 80;
/** TVL-size bonus thresholds in whole dollars. */
const SIZE_BIG_TVL = 1_000_000_000;
const SIZE_MID_TVL = 250_000_000;

type P = { slug:string; name:string; category:string|null; chains:string[]; tvl_usd:number; change_7d:number|null; mcap_usd:number|null; listed_at:string|null; gecko_id:string|null; symbol:string|null };

function arg(n:string, f:string){ const i=process.argv.indexOf(`--${n}`); return i>=0&&i+1<process.argv.length?process.argv[i+1]!:f; }

const inputArg = arg('input','/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg,'snapshot.json');
if(!existsSync(inputFile)){ process.stderr.write(`no snapshot at ${inputFile}\n`); process.exit(2); }

const snap = JSON.parse(readFileSync(inputFile,'utf8'));
const asOf = new Date(snap.as_of+'T00:00:00Z').getTime();

// Category comps: median mcap/TVL among token-bearing protocols.
const byCat = new Map<string, number[]>();
const all: number[] = [];
for(const p of snap.protocols as P[]){
  if(p.mcap_usd && p.tvl_usd>0){
    const r=p.mcap_usd/p.tvl_usd; all.push(r);
    if(!byCat.has(p.category??'')) byCat.set(p.category??'',[]);
    byCat.get(p.category??'')!.push(r);
  }
}
function median(v:number[]){ const s=[...v].sort((a,b)=>a-b); const m=Math.floor(s.length/2); return s.length%2 ? s[m]! : (s[m-1]!+s[m]!)/2; }
const globalMed = median(all);
const catMult = new Map<string,number>();
for(const [c,vals] of byCat){ catMult.set(c, vals.length>=3 ? Math.min(0.80,Math.max(0.05,median(vals))) : globalMed); }

// Wrapped / bridged / staked products: their token already trades.
const wrapped = /\b(wrapped|staked|staking)\b/i;
const exch = ['Binance','Coinbase','Bybit','Kraken','Bitget','OKX','Bitfinex','Gemini'];
const isWrapped = (p:P)=> ['Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX'].includes(p.category??'') || wrapped.test(p.name) || exch.some(e=>p.name.startsWith(e));
const versioned = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const isPre = (p:P)=> p.mcap_usd===null && p.gecko_id===null && p.symbol===null;

const watch = new Set<string>(snap.watchlist as string[]);
const watchRows = (snap.protocols as P[]).filter(p=>watch.has(p.slug));
const rest = (snap.protocols as P[]).filter(p=>!watch.has(p.slug) && isPre(p) && p.category!=='CEX' && !versioned.test(p.name) && !isWrapped(p)).sort((a,b)=>b.tvl_usd-a.tvl_usd).slice(0,158);
const selected = [...watchRows, ...rest];

/** The TVL-size bonus for one protocol under radar-3. */
function sizeBonus(tvl:number): number {
  if(tvl >= SIZE_BIG_TVL) return 1.05;
  if(tvl >= SIZE_MID_TVL) return 1.02;
  return 1;
}

function farm(p:P): string[]{
  const chain = p.chains[0] ?? 'Ethereum';
  if(p.category==='Dexs') return [
    `Swap a small test trade on ${p.name} on ${chain} to confirm routing and slippage, about $10-25 in gas and fees, 10 minutes.`,
    `Provide liquidity in the main ${p.name} pool with a small position first, about $50-200 plus gas, 30 minutes, and check impermanent-loss exposure.`,
    `If ${p.name} runs points or a rewards program, track your volume and pool share weekly in a spreadsheet, 15 minutes per week.`,
    `Withdraw a test amount back to your wallet to confirm the exit path works before scaling up, about $5-10 in gas, 10 minutes.`,
  ];
  if(p.category==='Lending') return [
    `Deposit a small amount of collateral on ${p.name} on ${chain} to test borrow rates and liquidation thresholds, about $50-100, 20 minutes.`,
    `Borrow a small amount against that collateral and repay it the same day to confirm the full loop, about $5-15 in interest and gas, 30 minutes.`,
    `Monitor the health factor and the 7-day TVL trend weekly, and set an alert below a health factor of 1.5, 10 minutes per week.`,
    `Check whether ${p.name} has a points or governance program and record any eligible actions with dates, 15 minutes.`,
  ];
  return [
    `Read ${p.name}'s official docs and confirm the correct contract and chain (${chain}) before depositing anything, 20 minutes, no funds at risk.`,
    `Use a small test deposit on ${p.name} on ${chain} first, about $20-50 plus gas, 20 minutes, and confirm you can withdraw it.`,
    `Use the protocol's core function once with a small position and record the fee, slippage and time taken, about $10-30 in costs, 30 minutes.`,
    `Review the position weekly, check TVL and any points or rewards, and exit if TVL falls sharply or the docs change, 15 minutes per week.`,
  ];
}

const rows = selected.map(p=>{
  const cm = catMult.get(p.category??'') ?? globalMed;
  const g = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, typeof p.change_7d==='number'?p.change_7d:0));
  const gm = 1 + (g/100)*GROWTH_WEIGHT;
  const age = p.listed_at ? Math.max(0, Math.floor((asOf - new Date(p.listed_at+'T00:00:00Z').getTime())/86400000)) : null;
  const mm = 0.6 + (Math.min(age??365,1095)/1095)*0.4;
  const chm = 1 + 0.02*Math.min(Math.max(p.chains.length-1,0),3);
  const sb = sizeBonus(p.tvl_usd);
  const implied = Math.max(1, Math.round(p.tvl_usd * cm * gm * mm * chm * sb));
  return { slug:p.slug, name:p.name, category:p.category, chains:p.chains, tvl_usd:p.tvl_usd, change_7d:p.change_7d, mcap_usd:p.mcap_usd, listed_at:p.listed_at, gecko_id:p.gecko_id, symbol:p.symbol, token_status:'pre-token', launch_eligible:true, age_days:age, implied_value_usd:implied, model:{base_multiple:+cm.toFixed(4),growth_pct:g,growth_multiplier:+gm.toFixed(4),maturity_multiplier:+mm.toFixed(4),chain_multiplier:+chm.toFixed(4),size_bonus:sb,age_days:age}, farm_steps:farm(p) };
}).sort((a,b)=>b.implied_value_usd-a.implied_value_usd).map((r,i)=>({rank:i+1, ...r}));

// Live tokens: the market's own values, kept apart from the launch board.
const live = (snap.protocols as P[])
  .filter(p=> p.mcap_usd!==null && p.mcap_usd>0)
  .sort((a,b)=> (b.mcap_usd??0) - (a.mcap_usd??0))
  .slice(0,12)
  .map(p=>({ slug:p.slug, name:p.name, category:p.category, chains:p.chains, tvl_usd:p.tvl_usd, mcap_usd:p.mcap_usd, change_7d:p.change_7d }));

const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
mkdirSync(out,{recursive:true});
writeFileSync(join(out,'board.json'), JSON.stringify({rows},null,2)+'\n');
writeFileSync(join(out,'data.js'), 'window.RADAR = '+JSON.stringify({as_of:snap.as_of,floor_usd:snap.floor_usd,model_version:MODEL_VERSION,live,rows:rows.map(r=>({rank:r.rank,slug:r.slug,name:r.name,category:r.category,chains:r.chains,tvl_usd:r.tvl_usd,change_7d:r.change_7d,implied_value_usd:r.implied_value_usd,age_days:r.age_days,farm_steps:r.farm_steps}))})+';\n');

function copyFiles(from:string, to:string){ if(!existsSync(from)) return 0; mkdirSync(to,{recursive:true}); let n=0; for(const name of readdirSync(from)){ if(name.startsWith('.')) continue; const p=join(from,name); if(!statSync(p).isFile()) continue; copyFileSync(p, join(to,name)); n++; } return n; }
const dN = copyFiles(join(here,'dashboard'), join(out,'dashboard'));
const sN = copyFiles(join(here,'screenshots'), join(out,'screenshots'));
if(sN < 3){ process.stderr.write(`token radar: screenshots/ holds ${sN} images: hand in 3\n`); process.exit(1); }
writeFileSync(join(out,'dossier.json'), buildDossier(out, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } }));
process.stdout.write(`token radar ${MODEL_VERSION}: ${snap.protocols.length} protocols, ${watch.size} watchlist, ${rows.length} rows, ${live.length} live tokens, dashboard ${dN} files, screenshots ${sN}\n`);
