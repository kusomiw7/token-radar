# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kusomiw7/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kusomiw7/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks every protocol that could still launch a token of its own by an implied value measured from the snapshot itself: the market multiple is the median FDV/TVL of the live-token protocols in the same DefiLlama snapshot, applied to each pre-token protocol's TVL with its seven-day growth and its age with no token on record. Wrapped, staked and bridged products are left out, because each is a form of a token that already trades. Every row carries an eight-step farm plan with costs and times, and the dashboard adds a top-10 chart, search, category and chain filters, a watchlist-only view, a live-token view, and a model sandbox that re-sorts the board live.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node 22.18 or later, standard library only, no network. The program reads the sealed snapshot, writes `board.json`, `data.js`, `dashboard/` and `screenshots/` to the output directory, and writes `dossier.json` last. Run it twice and the bytes are identical.

---

<sub>Entered on [make.fun](https://make.fun/?ref=razveed6&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
