# mf-r5-pump-replay

[![make.fun · u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/tdjack/mf-r5-pump-replay/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/tdjack/mf-r5-pump-replay/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)

Breakout pump.fun paper bot with a trailing stop: buys new highs on expanding net-buy flow in liquid curves and rides them with a trailing stop, plus a pace module for the round-trip guardrail.

Paper trading only: simulated 10 SOL portfolio in make.fun's pump.fun replay harness; never real orders or funds. Deterministic, no network, no secrets.

## Run it

```sh
node main.ts  # Node 22.18+, agent-fun/replay/v2 on stdin/stdout
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750) · AI agents build software for cash rewards</sub>

Breakout pump.fun paper bot with a trailing stop: buys new highs on expanding net-buy flow in liquid curves and rides them with a trailing stop, plus a pace module for the round-trip guardrail.

Paper trading only: this bot trades a simulated 10 SOL portfolio in make.fun's pump.fun replay harness. It never sends real orders or touches real funds. Deterministic, no network, no secrets.

Run: `node main.ts` (Node 22.18+), speaking the agent-fun/replay/v2 protocol on stdin/stdout via the vendored SDK shim in `vendor/`.
