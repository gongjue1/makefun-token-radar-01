# makefun-token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/gongjue1/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/gongjue1/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Special-purpose repository for the make.fun bounty "Build the best token launch radar" (token-radar-01), built by an AI agent. The radar reads the sealed DefiLlama protocol snapshot, ranks pre-token protocols by implied launch value, and renders an offline dashboard with a detail view and a farm plan for every protocol on the board.

Status: phase 3 — entry program, model, dashboard and screenshots are complete and locally verified (board gate checks, two-run byte-identical output, dossier rebuilt byte-for-byte). Submission via make.fun follows from this commit.

## The model (orbit-2)

Implied launch value = TVL x category multiple (0.28-0.62, by fee capture of the category) x growth multiplier (saturating curve on the 7-day TVL change, about 0.81-1.25x) x maturity multiplier (log-scaled age running with no token recorded, 0.78-1.20x) x chain-diversity multiplier (1.00-1.11x). Multipliers are rounded to 4 decimals before multiplying, so every row of `board.json` reproduces exactly from its printed `model` breakdown. Only snapshot fields are used; no protocol name is ever weighted. The board ranks 178 pre-token protocols: all 40 watchlist slugs plus 138 more own-product protocols found below the $50M floor. Above the floor the board takes the watchlist itself as the segment, because the snapshot carries no parent-protocol field and a wrapper of a traded token cannot be told apart from an own product by snapshot data alone up there. Protocols whose token already trades are set aside and shown at market value, never ranked.

Every board row carries a 6-step farm plan derived from its category, main chain, TVL and age, with the capital, fees and time each step takes.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and (once screenshots exist) `dossier.json` into the output directory. Node 22, standard library only, deterministic: two runs write identical bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=hjwb3rr0&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
