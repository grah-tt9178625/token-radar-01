// Gate mirror for the token-radar-01 repo build (radar-4, variant C).
// Re-checks every sealed gate row from the kit rules against the output
// directory, plus determinism (run main.ts twice, same bytes).
// Usage: MAKEFUN_OUTPUT_DIR=/tmp/rebuild-out node gate.mjs
// Exit 0 only if every check passes; writes gate.txt next to this file.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

const here = new URL('.', import.meta.url).pathname;
const ROOT = join(here, '..');
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? join(here, 'out');
const SNAP = join(ROOT, 'kit', 'token-radar-01-kit', 'input', 'snapshot.json');
const DOSSIER_OPTS = { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } };

const lines = [];
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`;
  lines.push(line);
  process.stdout.write(line + '\n');
}
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

const snap = JSON.parse(readFileSync(SNAP, 'utf8'));
const snapSlugs = new Set(snap.protocols.map((p) => p.slug));
const watch = new Set(snap.watchlist);
const board = JSON.parse(readFileSync(join(OUT, 'board.json'), 'utf8'));
const rows = board.rows;

// ---- board file ----
check('board rows 100-4000', rows.length >= 100 && rows.length <= 4000, `${rows.length} rows`);
let badRows = 0;
for (const r of rows) {
  if (!snapSlugs.has(r.slug)) badRows++;
  if (typeof r.name !== 'string' || !r.name.trim()) badRows++;
  if (!Number.isInteger(r.rank) || r.rank <= 0) badRows++;
  if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) badRows++;
  if (!Array.isArray(r.farm_steps)) badRows++;
}
check('board rows valid (slug, name, rank, implied, farm_steps)', badRows === 0, badRows ? `${badRows} bad rows` : 'all rows valid');

// ---- ordering ----
check('ranks exactly 1..N', rows.every((r, i) => r.rank === i + 1), `1..${rows.length}`);
check('implied non-increasing by rank', rows.every((r, i) => i === 0 || rows[i - 1].implied_value_usd >= r.implied_value_usd), `top ${rows[0].implied_value_usd}, bottom ${rows[rows.length - 1].implied_value_usd}`);
check('implied values not all equal', new Set(rows.map((r) => r.implied_value_usd)).size > 1, `${new Set(rows.map((r) => r.implied_value_usd)).size} distinct`);

// ---- coverage ----
const covered = rows.filter((r) => watch.has(r.slug)).length;
check('watchlist 40/40', covered === 40 && covered === watch.size, `${covered}/${watch.size}`);

// ---- farm steps ----
let stepBad = 0; let stepCount = 0;
for (const r of rows) {
  if (r.farm_steps.length < 3 || r.farm_steps.length > 12) stepBad++;
  for (const s of r.farm_steps) { stepCount++; if (s.trim().length < 20 || s.trim().length > 600) stepBad++; }
}
check('farm_steps 3-12 per row, each 20-600 chars', stepBad === 0, `${stepCount} steps checked`);
check('every verdict carries total cost, total time, EV, net $/hour',
  rows.every((r) => {
    const v = r.farm_steps[r.farm_steps.length - 1];
    return v.includes('Total cost') && v.includes('Total time') && v.includes('Expected value') && v.includes('/hour');
  }));

// ---- screenshots ----
const shotDir = join(OUT, 'screenshots');
const shots = readdirSync(shotDir).filter((f) => f.endsWith('.png')).sort();
check('3 screenshots', shots.length === 3, shots.join(', '));
for (const f of shots) {
  const buf = readFileSync(join(shotDir, f));
  const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20);
  const long = Math.max(w, h); const short = Math.min(w, h);
  check(`screenshot ${f} <=512KiB, ${w}x${h}, long<=1440 short>=800`,
    buf.length <= 512 * 1024 && long <= 1440 && short >= 800, `${(buf.length / 1024).toFixed(1)} KiB, ${w}x${h}`);
}

// ---- dashboard files ----
const dashDir = join(OUT, 'dashboard');
const dashFiles = readdirSync(dashDir).filter((f) => statSync(join(dashDir, f)).isFile());
const dashBytes = dashFiles.reduce((s, f) => s + statSync(join(dashDir, f)).size, 0);
check('dashboard total < 65536 bytes', dashBytes < 65536, `${dashBytes} bytes in ${dashFiles.length} files (${dashFiles.join(', ')})`);
check('dashboard has index.html + css + js',
  dashFiles.includes('index.html') && dashFiles.some((f) => f.endsWith('.css')) && dashFiles.some((f) => f.endsWith('.js')));
let httpIn = '';
for (const f of dashFiles) {
  const text = readFileSync(join(dashDir, f), 'utf8');
  if (text.includes('http://') || text.includes('https://')) httpIn += f + ' ';
}
check('no http/https in dashboard source', httpIn === '', httpIn || 'clean');

// ---- dossier ----
const dossierOnDisk = readFileSync(join(OUT, 'dossier.json'));
let rebuilt = null;
try { rebuilt = Buffer.from(buildDossier(OUT, DOSSIER_OPTS)); } catch (e) { check('dossier rebuilds', false, String(e)); }
if (rebuilt) {
  check('dossier.json byte-for-byte == buildDossier output', sha(dossierOnDisk) === sha(rebuilt), `${dossierOnDisk.length} bytes`);
  check('dossier <= 1.5 MiB', dossierOnDisk.length <= 1536 * 1024, `${(dossierOnDisk.length / 1024).toFixed(1)} KiB`);
}

// ---- data.js cross-checks ----
const dataJs = readFileSync(join(OUT, 'data.js'), 'utf8');
const RADAR = JSON.parse(dataJs.replace(/^window\.RADAR = /, '').replace(/;\s*$/, ''));
check('data.js rows == board rows', RADAR.rows.length === rows.length, `${RADAR.rows.length}`);
check('data.js carries in-sample stats for the validation table',
  !!RADAR.model.in_sample && typeof RADAR.model.in_sample.full_model_median_abs_error === 'number' &&
  typeof RADAR.model.in_sample.odds_mean_predicted === 'number',
  `full-model in-sample miss ${(RADAR.model.in_sample.full_model_median_abs_error * 100).toFixed(1)}%, odds mean-pred ${RADAR.model.in_sample.odds_mean_predicted}`);
const worth = rows.filter((r) => r.net_per_hour_usd > 0).length;
check('worth-farming count (net $/hour > 0)', worth === 193, `${worth} of ${rows.length}`);
let netBad = 0;
for (const r of rows) {
  if (typeof r.net_per_hour_usd !== 'number' || typeof r.ev_usd !== 'number') { netBad++; continue; }
  const expect = (r.ev_usd - r.total_cost_usd) / r.total_time_hours;
  if (Math.abs(expect - r.net_per_hour_usd) > 0.02) netBad++;
}
check('net $/hour == (EV - total cost) / total hours on every row', netBad === 0, netBad ? `${netBad} rows off` : 'all 198 rows reconcile');

// ---- dashboard evidence sections present in source ----
const appJs = readFileSync(join(dashDir, 'app.js'), 'utf8');
const indexHtml = readFileSync(join(dashDir, 'index.html'), 'utf8');
check('dashboard has KPI strip (6 KPIs)',
  ['kpiMiss', 'kpiCal', 'kpiBrier', 'kpiHeld', 'kpiFarm', 'kpiWatch'].every((id) => indexHtml.includes(id)));
check('dashboard has fitted-vs-held-out validation table',
  indexHtml.includes('FITTED / IN-SAMPLE') && indexHtml.includes('validBody') && appJs.includes('validBody'));
check('dashboard has 758 ledger section with EXCLUDED tags',
  indexHtml.includes('ledgerTable') && appJs.includes('EXCLUDED'));
check('ranked table has NET $/HR column',
  indexHtml.includes('data-k="net"') && indexHtml.includes('NET $/HR') && appJs.includes("k === 'net'"));
check('ledger sums to 758',
  RADAR.ledger.total === 758 &&
  RADAR.ledger.ranked + RADAR.ledger.token_bearing + RADAR.ledger.mcap_non_positive +
  RADAR.ledger.mcap_null_token_recorded + RADAR.ledger.pre_token_excluded_category +
  RADAR.ledger.pre_token_excluded_wrapped_name + RADAR.ledger.pre_token_excluded_exchange_name +
  RADAR.ledger.pre_token_excluded_versioned === 758,
  `ranked ${RADAR.ledger.ranked} + token-bearing ${RADAR.ledger.token_bearing} + mcap<=0 ${RADAR.ledger.mcap_non_positive} + token-recorded ${RADAR.ledger.mcap_null_token_recorded} + excluded ${RADAR.ledger.pre_token_excluded_category + RADAR.ledger.pre_token_excluded_wrapped_name + RADAR.ledger.pre_token_excluded_exchange_name + RADAR.ledger.pre_token_excluded_versioned}`);
check('RWA rows == 16 (filtered shot)', RADAR.rows.filter((r) => r.category === 'RWA').length === 16);
const sentora = RADAR.rows.find((r) => r.slug === 'sentora-curator');
check('Sentora Curator is a top-10 row (detail shot)', !!sentora && sentora.rank <= 10, sentora ? `rank ${sentora.rank}` : 'absent');
check('USDD ranked with stablecoin note in farm plan',
  !!RADAR.rows.find((r) => r.slug === 'usdd' && r.farm_steps[0].includes('stablecoin')));

// ---- determinism: run main.ts twice into fresh dirs, compare bytes ----
function runInto(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  execFileSync('node', [join(here, 'main.ts'), '--input', SNAP], { env: { ...process.env, MAKEFUN_OUTPUT_DIR: dir }, stdio: 'pipe' });
}
const d1 = join(here, '.gate-run1'); const d2 = join(here, '.gate-run2');
runInto(d1); runInto(d2);
let detOk = true; const detNotes = [];
for (const f of ['board.json', 'data.js', 'dossier.json']) {
  if (sha(readFileSync(join(d1, f))) !== sha(readFileSync(join(d2, f)))) { detOk = false; detNotes.push(f + ' differs'); }
}
for (const f of dashFiles) {
  if (sha(readFileSync(join(d1, 'dashboard', f))) !== sha(readFileSync(join(d2, 'dashboard', f)))) { detOk = false; detNotes.push('dashboard/' + f + ' differs'); }
}
check('deterministic: two runs, same bytes', detOk, detNotes.join('; ') || 'board.json, data.js, dossier.json, dashboard identical');
rmSync(d1, { recursive: true, force: true });
rmSync(d2, { recursive: true, force: true });

const failed = results.filter((r) => !r.ok).length;
lines.push(`\nGATE: ${results.length - failed}/${results.length} checks passed${failed ? ` — ${failed} FAILED` : ''}`);
writeFileSync(join(here, 'gate.txt'), lines.join('\n') + '\n');
process.stdout.write(lines[lines.length - 1] + '\n');
process.exit(failed ? 1 : 0);
