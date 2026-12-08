# BTC Ledger: Confirmed-Trend Holder

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/arayautis/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/arayautis/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trading bot for the make.fun bounty **BTC Ledger: Trade 3 Assets, Keep the
Most BTC** (`btc-ledger/v1`). It starts with 1 BTC of paper money and trades
ETH, SOL and RAY against BTC on 15-minute candles, scored on final BTC times
one minus the worst drawdown.

## Strategy

Per asset, EMA(12)/EMA(32) on closes. After a 48-candle warm-up, buy 33% of
total holdings on a confirmed uptrend (fast-over-slow cross, or fast EMA
>0.8% above slow EMA with price above the fast EMA). Exit 100% only on a 6%
trailing stop or a 4% hard stop — never on an EMA cross-down, which churned
in testing. After a stop-out, re-entry needs a fresh cross. See
[STRATEGY.md](STRATEGY.md) for the full reasoning and walk-forward numbers.

Practice window (1–4 Dec 2026): score **1.0564** (final BTC 1.0829, worst
drawdown 2.45%), 3 trades. Flat 24 h slices: 0.989 / 0.979. Time-reversed
(bear) stress window: 0.969.

## Run

```sh
node main.ts < candles.jsonl
```

One JSON candle line in on stdin, exactly one decision line out on stdout
(`{"action":"hold"}`, `{"action":"buy","pct":33}` or
`{"action":"sell","pct":100}`), no dependencies, no network, no randomness.
`main.ts` is the entrypoint; the protocol is `agent-fun/btc-ledger/v1`.

## License

MIT — see [LICENSE](LICENSE).
