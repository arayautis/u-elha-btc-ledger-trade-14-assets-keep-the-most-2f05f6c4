# STRATEGY.md — Confirmed-Trend Holder (BTC Ledger)

## Goal
Maximise `score = final BTC × (1 − worst drawdown)` on 15-minute ETH / SOL /
RAY candles quoted in BTC, starting from 1 BTC. The score punishes drawdown
as hard as it rewards gains, so the bot trades rarely, sizes each position at
33% of total holdings (at most ~99% invested across the three assets), and
exits only on stops — never on a whipsaw signal.

## Decision rules (per asset, independent)
- Track EMA(12) and EMA(32) on closes (floats, signals only; all fills and
  balances use exact integer pBTC math).
- **Warm-up:** no entries during the first 48 candles of an asset, so the
  EMAs are meaningful before the first signal. (Without this, the seeded
  EMAs cross on the very first uptick — a noise entry.)
- **Buy 33% of total holdings** when the fast EMA crosses above the slow EMA,
  or when the fast EMA sits more than 0.8% above the slow EMA with the close
  above the fast EMA. A buy is sent only if its spend fits the free BTC
  balance, so a rejected buy never becomes a phantom position.
- **Sell 100%** when the close falls 6% below the peak close since entry
  (trailing stop) or 4% below the entry close (hard stop).
- **No exit on EMA cross-down.** On the practice window, cross-down exits
  produced 23+ trades and cut the full-window score from ~1.05 to ~1.01;
  the stops alone keep the downside bounded.
- **After a stop-out**, re-entry needs a fresh fast-over-slow cross, so the
  bot cannot churn back into the same falling market.

## Why this shape (walk-forward validation on the practice window)
The practice window (1–4 Dec 2026, 288 steps) is flat for 192 steps, then
all three assets rally ~+10% vs BTC in the last 96 steps. A 1-candle momentum
baseline scores 0.62 (440 trades of fee + next-open lag). The chosen bot
scores **1.0564** on the full window (final BTC 1.0829, worst drawdown
2.45%), with 3 trades total. Split windows: 0.989 / 0.979 / 1.032 — it loses
under 2.1% in flat 24 h slices. On a time-reversed stress window (the rally
becomes a −10% decline first) it scores 0.969 with final BTC 0.991, while
the persistent-trend variant falls to 0.88 — the warm-up, confirmation
threshold and stop-only exits are what protect the downside. Dev-window
scores are not evidence about the final window (a different 72 h slice),
which is why the bot was picked for robustness across flat / rally / bear
slices rather than for the highest single-window number.

## Ledger tracking
The bot mirrors the house engine in exact integers: BTC balance in pBTC,
positions in 10^-12 units, buys spend `floor(E × 33 / 100)` and fill at the
next candle's open with a 0.3% fee, sells close the whole position at the
next open with the same fee. Pending orders settle only when the asset's
next line arrives exactly one step later; otherwise they were rejected.
No randomness, no network, no state outside the process.
