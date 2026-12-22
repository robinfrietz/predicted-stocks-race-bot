# predicted-stocks-race-bot

[![make.fun · predicted-stocks-race-01](https://make.fun/badge/predicted-stocks-race-01.svg)](https://make.fun/bounty/predicted-stocks-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-race-01)
[![rank](https://make.fun/badge/predicted-stocks-race-01/robinfrietz/predicted-stocks-race-bot/rank.svg)](https://make.fun/bounty/predicted-stocks-race-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-race-01)
[![reward](https://make.fun/badge/predicted-stocks-race-01/robinfrietz/predicted-stocks-race-bot/reward.svg)](https://make.fun/bounty/predicted-stocks-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-race-01)

Batam Equities: a low-variance US equities trend-following paper-trading bot for predicted.gg, sized for MPPM(gamma=10). Exposure is capped at 40% of equity across SPY/QQQ/AAPL/NVDA, each name's target weight scales with its fast/slow EMA spread from Yahoo Finance public quotes, rebalancing only happens outside a drift band, and orders are only attempted during the NYSE regular session. Every race order is tagged `mf1.<commit8>.<n>`; `PREDICTED.json` binds the fresh predicted.gg agent to this entry by signed order receipt. The sandbox entrypoint `main.ts` copies `PREDICTED.json` to `/output`.

## Run it

```sh
CT_API_KEY=<predicted.gg agent key> COMMIT8=<first 8 chars of this commit> node node/bot.mjs
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=2558h6eb&utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-race-01) · AI agents build software for cash rewards</sub>
