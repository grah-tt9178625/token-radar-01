# Token Radar — Variant C: Field Manual / Operations

Model **radar-4**, snapshot DefiLlama as of **2026-11-14** (758 protocols,
floor $50M, watchlist 40). Style C: high-contrast utility — white paper,
black ink, one signal-red accent, ruled lines, checklist farm plans, cost
first. Every number below was computed at runtime from the snapshot by
`main.ts`; nothing on the cover is hardcoded.

## Model card (actual fitted numbers from this run)

**Value model.** `implied = TVL × base × growth × maturity × chain × size`,
base clamped to [0.05, 0.80].

- **Size curve**, OLS on `log(mcap) = a + b·log(tvl)` over the 128
  token-bearing comps: **a = 6.9646, b = 0.5223, R² = 0.1939**.
- **Base**: category median mcap/TVL where the category has ≥ 3 comps,
  else the size curve's implied ratio.
- Growth: `1 + clamp(change_7d, −60, 80)/100 × 0.75` (missing 7d → 0).
  Maturity: `0.6 + min(age_days, 1095)/1095 × 0.4` (unknown age → 365d).
  Chain: `1 + 0.02 × min(chains − 1, 3)`. Size: ×1.05 at TVL ≥ $1B,
  ×1.02 at TVL ≥ $250M.

**Held-out validation** (every 5th slug, two offsets; train-only fits):

| Metric | In-sample | Held-out, offset 0 (n=26) | Held-out, offset 1 (n=26) |
|---|---|---|---|
| Size curve alone — median abs error | 84.8% | 85.4% | 85.0% |
| Full model — median abs error | 86.0% | **87.9%** | **129.4%** |
| Full model — log-ratio bias (median) | −0.12 | −1.37 | +0.83 |
| Size curve alone — log-ratio bias | −0.07 | −1.13 | +0.37 |

Stated plainly: **held-out median miss ~88% / ~129% — TVL alone is a weak
predictor of market cap; the ranking is a fitted ordering, not a price.**
The two splits disagree (bias −1.37 vs +0.83): the model is noisy. The
offset-1 full-model miss (129.4%) is worse than the ~88–91% the shared
spec's reference run suggested; it is reported as computed, not adjusted
to match the reference.

**Token odds** — logistic regression on log10(TVL), age in years,
7-day change / 100, chain count. Launched class = the 128 token-bearing
comps; not-launched class = the strict pre-token pool (198). Standardised
on the training set; 2,000 gradient-descent steps at learning rate 0.1
from zero weights. Odds are a **proxy**: how much a protocol resembles
launched peers — not a forecast of any team's plans.

| Metric | In-sample | Held-out, offset 0 (n=66) | Held-out, offset 1 (n=65) |
|---|---|---|---|
| AUC | 0.745 | 0.711 | 0.682 |
| Brier | 0.196 | 0.234 | 0.227 |
| Calibration (mean predicted vs actual rate) | 0.393 vs 0.393 | 0.368 vs 0.455 | 0.364 vs 0.385 |

**Farm economics.** Gas per transaction (assumed, not measured):
Ethereum $8.00, Arbitrum $0.50, Base $0.30, Solana $0.05, BNB Chain $0.30,
other chains $1.00. Test deposits are recoverable and are **not** counted
as cost; only gas and fees are. Expected value = odds × implied value ×
0.0001 (a 1-basis-point capture share for a single farmer). Net $/hour =
(EV − total cost) / total hours. **Worth farming (net $/hour > 0): 193 of
198 rows.** Five rows carry a negative verdict and say so: Shift DeFi
(#58, −$14.14/hr), Monolith Market (#182, −$3.16/hr), Mezzanine (#194,
−$6.02/hr), Swan DAO (#196, −$7.69/hr), Flying Tulip ftUSD (#197,
−$5.37/hr).

## Top 10 rows

| Rank | Protocol | Category | Implied value | Odds | Net $/hr |
|---|---|---|---|---|---|
| 1 | USDD | CDP | $156,742,086 | 0.508 | $6,822.86 |
| 2 | Steakhouse Financial | Risk Curators | $120,342,425 | 0.579 | $5,971.48 |
| 3 | Sentora Curator | Risk Curators | $116,931,301 | 0.460 | $4,596.29 |
| 4 | BitFi Basis | Basis Trading | $114,648,115 | 0.492 | $4,832.73 |
| 5 | Bittensor dTAO | Dexs | $77,481,767 | 0.235 | $1,983.90 |
| 6 | Gauntlet | Risk Curators | $73,061,845 | 0.573 | $3,587.44 |
| 7 | Veda | Onchain Capital Allocator | $67,794,411 | 0.615 | $3,571.59 |
| 8 | OnRe | RWA | $67,430,776 | 0.386 | $2,230.48 |
| 9 | OpenTrade | RWA | $58,527,907 | 0.489 | $2,451.01 |
| 10 | Plume Vaults | RWA | $52,582,646 | 0.519 | $2,325.03 |

**USDD is a stablecoin** (CDP, $1.05B TVL). It ranks #1 because it is on
the watchlist; a launch there would be a governance token, not a new
stablecoin. Its farm plan and field sheet say so up front.

## Ledger — all 758 protocols accounted for

| | Count |
|---|---|
| Ranked — watchlist 40/40 + below floor 158 | 198 |
| Token-bearing — 12 shown live, 116 not shown | 128 |
| Recorded mcap of 0 or less — EXCLUDED | 16 |
| Token on record, no mcap — EXCLUDED | 272 |
| Pre-token, excluded — category (Bridge, Liquid Staking/Restaking, Restaked BTC, Canonical Bridge, CEX) — EXCLUDED | 128 |
| Pre-token, excluded — wrapped / staked name — EXCLUDED | 5 |
| Pre-token, excluded — exchange name — EXCLUDED | 0 |
| Pre-token, excluded — versioned name — EXCLUDED | 11 |
| Pre-token pool, not selected | 0 |
| **TOTAL** | **758** |

Note on the spec's pool figure: the shared spec says the strict pre-token
pool is 208, but the rules as written (no token on record; category not
excluded; name without whole word wrapped/staked/staking; no exchange-name
prefix; no version marker) yield **198** — the whole pool is ranked, and
0 pre-token protocols are left unselected. The runtime count governs;
the 208 figure does not reproduce from the snapshot under these rules.

## Dashboard

`dashboard/` is 27,836 bytes total (index.html 6,006 + app.css 7,204 +
app.js 14,626), under the 65,536-byte cap, no external URLs. Working
features: sortable columns (click a heading, including NET $/HR), search,
category filter, min-TVL filter, live-token toggle, detail view on row
click (model breakdown, odds, checklist farm plan, verdict leading with
net $/hour). The cover leads with a six-KPI verification strip (held-out
median miss, odds calibration, Brier, held-out item counts, worth-farming
count, watchlist 40/40), then the fitted-vs-held-out validation table and
the 758-protocol ledger.

Screenshots are real Firefox 161 headless captures at 1440×900
(`screenshots/1-board.png` 206.0 KiB, `2-detail.png` 196.3 KiB,
`3-filtered.png` 165.4 KiB): full board; detail on #3 Sentora Curator
(the spec's "#2 Sentora" is #3 under radar-4 — #2 is Steakhouse
Financial — so the detail shot uses the top-10 row the spec allows);
category RWA filtered, showing "16 of 198 rows". The detail/filter
states were applied with a synchronous inline script in a **temp copy**
of the page only; the header was hidden in those temp copies so the
target section sits in frame. The submitted dashboard is untouched.

## Files

- `main.ts` — Node 22+, standard library only, deterministic. Reads
  `--input <snapshot.json>`, writes `board.json`, `data.js`,
  `dashboard/`, `screenshots/`, `dossier.json` to `MAKEFUN_OUTPUT_DIR`.
  All code written by hand; the only vendored file is the kit library
  `vendor/makefun-board.ts` (`buildDossier`).
- `dashboard/index.html`, `dashboard/app.css`, `dashboard/app.js`
- `screenshots/1-board.png`, `2-detail.png`, `3-filtered.png`
- `gate.mjs`, `gate.txt` — gate-mirror verification, **30/30 checks pass**
  (rows, ranks 1..198, watchlist 40/40, farm steps, verdict arithmetic
  reconciled on all 198 rows, screenshot sizes/dimensions, dashboard
  byte cap, no http/https, dossier byte-for-byte match, determinism
  across two runs).
- `out/` — the program's output directory (board.json, data.js,
  dashboard/, screenshots/, dossier.json 804,361 bytes).

## Reproduce

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/token-radar-01-kit/input/snapshot.json
node gate.mjs   # writes gate.txt; exit 0 only if every check passes
```

No submission, registration, keypair, or GitHub action was taken from
this variant. Nothing here has been submitted anywhere.
