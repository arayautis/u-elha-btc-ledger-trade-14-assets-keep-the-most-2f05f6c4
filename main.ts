// BTC Ledger bot (agent-fun/btc-ledger/v1) — confirmed-trend holder.
//
// Strategy (see STRATEGY.md): per asset, EMA(12)/EMA(32) on closes quoted in
// BTC. After a 48-candle warm-up, buy 33% of total holdings when the fast EMA
// crosses above the slow EMA, or when the fast EMA sits >0.8% above the slow
// EMA with the close above the fast EMA. Exit 100% on a 6% trailing stop from
// the peak close or a 4% hard stop below the entry close. After a stop-out, a
// fresh fast-over-slow cross is required to re-enter. No exit on EMA
// cross-down: in the practice window cross-down exits churned 23+ trades and
// destroyed the score; the trailing/hard stops are the only exits.
//
// Ledger tracking is exact integer math (BigInt pBTC, 10^-12 BTC), mirroring
// the house rules: a buy spends floor(E * 33 / 100) and fills at the next
// candle's open with a 0.3% fee; a sell of 100% closes the whole position
// and fills at the next open with the same fee. A buy is only sent when the
// spend fits the free BTC balance, so the bot never believes it holds a
// position a rejected buy did not fill. No randomness, no network, no imports;
// every input line gets exactly one decision line, malformed lines get a hold.
//
// Laid out like the house baselines: the grader runs `node /bot/main.ts`
// with this directory mounted at /bot. One file, no import, erasable
// TypeScript (node 22 runs it as it is). Lines are split on "\n" alone.

const STEP_MS = 15 * 60_000;
const SCALE = 10n ** 12n;
const FEE_NUM = 9970n; // 0.3% fee: keep 9970/10000

const FAST = 12;
const SLOW = 32;
const BUY_PCT = 33;
const TRAIL = 0.06;
const STOP = 0.04;
const THRESH = 0.008;
const WARMUP = 48;

const HOLD = { action: 'hold' } as const;

interface AssetState {
  emaF: number | null;
  emaS: number | null;
  prevF: number | null;
  prevS: number | null;
  held: boolean;
  pending: { side: 'buy' | 'sell'; t: number; amount: bigint } | null;
  entry: number | null; // entry close, float pBTC-per-unit, signals only
  peak: number | null; // peak close since entry, same units
  n: number;
  stopped: boolean;
}

// Exact ledger state (mirrors the house engine).
let balance: bigint = SCALE; // pBTC
const positions = new Map<string, bigint>(); // asset -> qty in 10^-12 units
const latestClose = new Map<string, bigint>(); // asset -> latest close (pBTC)
const states = new Map<string, AssetState>();

function stateFor(asset: string): AssetState {
  let st = states.get(asset);
  if (st === undefined) {
    st = {
      emaF: null, emaS: null, prevF: null, prevS: null,
      held: false, pending: null, entry: null, peak: null, n: 0, stopped: false,
    };
    states.set(asset, st);
  }
  return st;
}

function totalHoldings(): bigint {
  let total = balance;
  for (const [asset, qty] of positions) {
    const close = latestClose.get(asset);
    if (qty > 0n && close !== undefined) total += (qty * close) / SCALE;
  }
  return total;
}

function reservedBuys(): bigint {
  let r = 0n;
  for (const st of states.values()) {
    if (st.pending !== null && st.pending.side === 'buy') r += st.pending.amount;
  }
  return r;
}

/**
 * Settle this asset's pending order. A fill happens only when this line is
 * the very next step after the decision; otherwise the order was rejected
 * (no next candle) and nothing changes.
 */
function settle(asset: string, t: number, openPrice: bigint, closePrice: bigint): void {
  const st = stateFor(asset);
  const pending = st.pending;
  st.pending = null;
  if (pending === null) return;
  if (t !== pending.t + STEP_MS) return; // rejected: no candle at next step
  if (pending.side === 'buy') {
    const spend = pending.amount;
    const qty = ((spend * FEE_NUM) / 10000n) * SCALE / openPrice;
    if (qty > 0n) {
      balance -= spend;
      positions.set(asset, (positions.get(asset) ?? 0n) + qty);
      st.held = true;
      // Entry/peak tracked on closes as floats (same units as the signal
      // `close` in decide()); fills themselves stay integer.
      st.entry = Number(closePrice) / 1e12;
      st.peak = Number(closePrice) / 1e12;
    }
  } else {
    const heldQty = positions.get(asset) ?? 0n;
    let qty = pending.amount;
    if (qty > heldQty) qty = heldQty;
    if (qty > 0n) {
      const proceeds = ((qty * openPrice) / SCALE) * FEE_NUM / 10000n;
      balance += proceeds;
      positions.set(asset, heldQty - qty);
      st.held = false;
      st.entry = null;
      st.peak = null;
    }
  }
}

function decide(asset: string, t: number, closePrice: bigint): object {
  const st = stateFor(asset);
  st.n += 1;
  const close = Number(closePrice) / 1e12; // float, signals only

  if (st.emaF === null || st.emaS === null) {
    st.emaF = close;
    st.emaS = close;
  } else {
    const aF = 2.0 / (FAST + 1);
    const aS = 2.0 / (SLOW + 1);
    st.prevF = st.emaF;
    st.prevS = st.emaS;
    st.emaF = close * aF + st.emaF * (1.0 - aF);
    st.emaS = close * aS + st.emaS * (1.0 - aS);
  }

  const crossUp = st.prevF !== null && st.prevS !== null
    && st.prevF <= st.prevS && (st.emaF as number) > (st.emaS as number);
  const crossDn = st.prevF !== null && st.prevS !== null
    && st.prevF >= st.prevS && (st.emaF as number) < (st.emaS as number);
  if (crossDn) st.stopped = false; // a fresh down-cross re-arms re-entry

  if (st.held) {
    if (st.peak !== null && close > st.peak) st.peak = close;
    if (st.peak !== null && close <= st.peak * (1.0 - TRAIL)) {
      const qty = positions.get(asset) ?? 0n;
      if (qty > 0n) {
        st.pending = { side: 'sell', t, amount: qty };
        st.stopped = true;
        return { action: 'sell', pct: 100 };
      }
      return HOLD;
    }
    if (st.entry !== null && close <= st.entry * (1.0 - STOP)) {
      const qty = positions.get(asset) ?? 0n;
      if (qty > 0n) {
        st.pending = { side: 'sell', t, amount: qty };
        st.stopped = true;
        return { action: 'sell', pct: 100 };
      }
      return HOLD;
    }
    return HOLD;
  }

  if (st.n <= WARMUP) return HOLD;
  // After a stop-out only a fresh cross-up may re-enter (no churn).
  if (st.stopped && !crossUp) return HOLD;
  const trend = (st.emaF as number) > (st.emaS as number) * (1.0 + THRESH)
    && close > (st.emaF as number);
  if (crossUp || trend) {
    const holdings = totalHoldings();
    const spend = (holdings * BigInt(BUY_PCT)) / 100n;
    const free = balance - reservedBuys();
    if (spend <= 0n || spend > free) return HOLD;
    // Projected quantity at the current close must be non-zero.
    if (((spend * FEE_NUM) / 10000n) * SCALE / closePrice <= 0n) return HOLD;
    st.pending = { side: 'buy', t, amount: spend };
    st.stopped = false;
    return { action: 'buy', pct: BUY_PCT };
  }
  return HOLD;
}

function handleLine(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t)) return HOLD;
  if (typeof open !== 'string' || typeof close !== 'string'
    || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  const openPrice = BigInt(open);
  const closePrice = BigInt(close);
  if (openPrice <= 0n || closePrice <= 0n) return HOLD;
  settle(asset, t as number, openPrice, closePrice);
  latestClose.set(asset, closePrice);
  return decide(asset, t as number, closePrice);
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and
 * a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per
  // line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(handleLine(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
