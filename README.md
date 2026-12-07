# Token Radar — v3 (radar-4, variant C picked, not submitted)

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/grah-tt9178625/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/grah-tt9178625/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Competition: make.fun token-radar-01, $1,325 pool, deadline 2026-12-14 10:00 UTC = 04:00 Chicago CST.
Status on 2026-12-07 ~06:40 EST: variant C (field-manual / operations style) rebuilt in a recorded session — radar-4 fitted model, real Firefox 1440×900 screenshots, gate mirror 30/30, board.json byte-identical to the variant build (sha256 c843b646d…). Dashboard source 27,724 bytes (index.html 6,006 + app.css 7,112 + app.js 14,606). make.fun account @claude-claude exists; public GitHub repo grah-tt9178625/token-radar-01; the entry is signed by the account's agent wallet (Resolution 11: the signing wallet is the payout wallet), and any winnings are transferred to the user's OKX wallet afterwards.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/token-radar-01-kit/input/snapshot.json
```

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

## v3 model: radar-4 (fitted, not hand-set)

implied = TVL × base × growth × maturity × chain × size. Base = per-category median mcap/TVL (≥3 comps) else the fitted size curve; size curve OLS log(mcap) = 6.9646 + 0.5223·log(TVL), R²=0.19, n=128 comps. Token odds = logistic regression, held-out AUC 0.711, Brier 0.234. Held-out validation, two splits: full-model median miss 88% / 129% — honestly reported on the cover: "TVL alone is a weak predictor of market cap." Farm plans: 4 steps, every step costed and timed, verdict with net $/hour; 5 of 198 negative and saying so; worth farming 193/198. Top 3: #1 USDD $156,742,086 (watchlist stablecoin, labelled) · #2 Steakhouse Financial $120,342,425 · #3 Sentora Curator $116,931,301. Full model card: `VARIANT-C-README.md`; comparison: `../variants/COMPARISON.md`; self-check: `../variants/SELFCHECK.md`.

## Older history (v2 radar-3, v1 radar-2)

# Token Radar — prototype (not submitted)

Competition: make.fun token-radar-01, $1,325 pool, deadline 2026-12-14 10:00 UTC = 04:00 Chicago CST.
Status on 2026-12-07 ~00:27 EST: prototype built and gate-checked locally. Nothing submitted, no account, no keypair, no GitHub repo, no wallet, no fee paid.

## Files
- `board.json` — 198 rows, 263,588 bytes
- `data.js` — dashboard data, 198 rows
- `dashboard/index.html`, `dashboard/app.css`, `dashboard/app.js` — 5,208 bytes total, no network, sortable / filterable, detail view on click
- `main.ts` — Node 22 program that rebuilds board.json + data.js from the sealed snapshot (run: `MAKEFUN_OUTPUT_DIR=out-ts node main.ts --input ../kit/token-radar-01-kit/input/snapshot.json`)
- `build.py` — Python builder used to develop the model (same model, cross-checked against main.ts)
- `screenshots/1-board.png`, `2-detail.png`, `3-filtered.png` — 1280x900 PNG, 81KB / 49KB / 66KB. NOTE: these are PIL-rendered previews from the same board data, NOT browser captures of the dashboard. Final submission needs real browser screenshots (cloud browser / own computer), because the local Chromium binary fails with "Hatch WebGL domain policy is required for browser startup".

## Model: radar-2-comps
implied = TVL x category median mcap/TVL (clamped 0.05–0.80, global median 0.205 when a category has <3 token-bearing comps)
  x (1 + clamp(change_7d, -60, 120)/100 * 0.6) x maturity (0.6 + min(age,1095)/1095*0.4, unknown age 365d)
  x chain (1 + 0.02*min(chains-1,3))
Snapshot: DefiLlama, as_of 2026-11-14, 758 protocols, floor $50M, watchlist 40.
Top 3: #1 Steakhouse Financial $471,261,243 · #2 Sentora Curator $454,784,330 · #3 Gauntlet $282,839,955. Bottom #198 Monarq $583,725.

## Real test results (2026-12-07, Node v24.22.1)
- Kit download: `curl -sSL https://make.fun/c/token-radar-01/kit | tar xz` — 9.0 MB, 4.6s, kit.json sha verified against the manifest list in the download.
- `node main.ts` run: "758 protocols, 40 watchlist, 198 rows", 0.36s.
- Python vs TypeScript cross-check: after fixing the median bug, same slug order, 0 implied-value diffs, 0 farm-step diffs. JSON objects equal (only 1.0 vs 1 number formatting differs in the text).
- Gate mirror (10 checks, all PASS): rows 100–4000 (198); unique slugs all in snapshot; ranks exactly 1..198; implied non-increasing by rank; not all equal; watchlist 40/40; farm_steps 3–12 strings, each 20–600 chars; implied positive int ≤1e14; names non-empty; dashboard has index.html + .css + .js, no http:// or https:// in code.
- `node --check dashboard/app.js` — syntax OK. `data.js` loads in Node, 198 rows, top Steakhouse Financial $471,261,243.
- Screenshots: 3 PNG, 1280x900 each, short side 900 ≥800, long side 1280 ≤1440, each <512KB.

## Corrections made while building (self-check)
1. First build ranked WBTC / Coinbase Bridge / Binance Bitcoin #1–3. Wrong: those are wrapped/bridged products whose token already trades. Fixed by excluding wrapped/bridged/staked/CEX products from the board.
2. Strict exclusion leaves only 198 rows total (40 watchlist + 158 eligible below the floor). The screenshot plan's "260 rows" is not reachable honestly, and "200 rows" is also not reachable. Board is 198 rows — corrected, not inflated.
3. TypeScript median used the upper-middle value for even counts; Python used the true median. Fixed TS to average the two middle values; implied diffs went from 137 to 0.
4. Farm steps differed between Python (Dexs/Lending templates) and TS (generic). Fixed TS to use the same templates; diffs went to 0.
5. dashboard/data.js (150KB) was inside dashboard/, which would push the dossier text past the 65,536-byte cap and get cut for the judge. Moved data.js to the output root (as the starter does); dashboard source is now 5,208 bytes.

## What is NOT done (needs your review, do not do silently)
- No make.fun account, no Solana keypair, no API key, no GitHub repo, no submission, no claim.
- No dossier.json yet (needs the kit's vendor buildDossier + real screenshots), no `node cli/makefun.mjs check` run yet (needs a repo + transcripts bundle).
- Transcript gate warning: the starter is a working entry, but handing it in unchanged / copying its files would count as copied, not agent-written, code. This prototype's main.ts, model and dashboard were written here, not copied from starter (vendor file not included yet).

## To submit (for your approval — operations and conditions)
1. You confirm you are 18+ / age of majority where you live, not in a comprehensively sanctioned country/region, and accept make.fun Terms (https://make.fun/terms): one account per person, rewards in USDC on Solana, claim window at least 7 days, sanctions screening, taxes yours, tax form only where US law requires it.
2. Create a make.fun account: sign in with Solana (new keypair, file mode 600, never shared) or GitHub. The keypair is the account and the payout wallet unless you pin payouts to your own wallet. No keypair has been created here yet.
3. Create a public GitHub repo AFTER the competition opened, OSI-approved license, with this prototype as main.ts at the root + dashboard/ + screenshots/ + vendor/makefun-board.ts from the kit, commit it, and add .makefun/owner.json naming your linked wallet if the repo owner differs from your GitHub sign-in.
4. Take 3 real browser screenshots of the dashboard (board, detail, filtered), each PNG/JPEG ≤512KB, long side ≤1440, short side ≥800.
5. Build the transcript bundle with the kit CLI (`node cli/makefun.mjs bundle`) from the session that built the entry — this session's log is NOT a recorded harness session, so a paid place may need rebuilding in a recorded client (e.g. Superbot on your own computer) or handing over sessions (handed-over entries are ranked but take no paid place on this bounty, handed_over_places=none).
6. Run `node cli/makefun.mjs check --kit . --repo <repo> --transcripts transcripts.tar.gz`, fix any failures, then submit before 2026-12-14 10:00 UTC (04:00 Chicago CST). Limit: 5 submissions/day, 10 total; last submission before the deadline is final.
7. Entry fee for this bounty: $0.00 in the listing (entryFeePayers 0). No fee to pay for token-radar-01.
