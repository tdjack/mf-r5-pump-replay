// Breakout paper bot with a trailing stop, for the pump.fun replay.
// Coordinator revision: trailing stop, not a fixed target — the runners
// that pay for a session are exactly the ones a fixed target cuts short.
//
// The coins that pay for a whole session are the ones that break to a new
// high on expanding volume and keep going. This bot buys only that moment:
// price within 3% of its all-time (window) peak, at least 3x its first trade,
// real reserves of 14-80 SOL so the curve can absorb the entry, and a recent
// flow burst of at least 4 SOL net buying from 15+ distinct buyers with a
// 65%+ buy share. It then rides with a trailing stop that arms at +20% and
// exits 12% below the peak, banks +120% outright, cuts at -15%, and leaves
// on time stops if the breakout stalls.
//
// A small pace module keeps the entry rate high enough to clear the
// competition's minimum round-trip guardrail inside a 6-hour window, using
// small quick trades on liquid young coins when breakouts are scarce.
// Deterministic: no clock, no randomness, no network. Paper trading only.

import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

const SOL = Number(LAMPORTS_PER_SOL);

// Breakout parameters.
const MIN_REAL_SOL = 14;
const MAX_REAL_SOL = 80;
const MAX_AGE_SLOTS = 9000;
const MIN_UP_FROM_FIRST = 3.0;
const NEAR_PEAK = 0.97; // price must be at least this fraction of the peak
const FLOW_WINDOW_SLOTS = 200;
const MIN_NET_FLOW_SOL = 4;
const MIN_BUYERS = 15;
const MIN_BUY_SHARE = 0.65;
const STAKE_LAMPORTS = 350_000_000n;
const MIN_STAKE_LAMPORTS = 50_000_000n;
const TAKE_PROFIT = 2.2;
const STOP_LOSS = 0.85;
const TRAIL_ARM = 1.2;
const TRAIL_GAP = 0.88;
const SOFT_TIME_SLOTS = 1200;
const HARD_TIME_SLOTS = 7200;

// Pace (guardrail) module.
const PACE_TARGET = 24;
const PACE_WINDOW_SLOTS = 54_000;
const PACE_STAKE = 40_000_000n;
const PACE_MIN_STAKE = 15_000_000n;

const MAX_ENTRIES = 400;

interface Tracked {
  bornSlot: number | null;
  firstPrice: number | null;
  peakPrice: number;
  flow: { slot: number; signed: number; buyer: string | null }[];
}

interface Open {
  kind: 'breakout' | 'pace';
  entryPrice: number;
  entrySlot: number;
  peakPrice: number;
  exiting: boolean;
}

const tracked = new Map<string, Tracked>();
const open = new Map<string, Open>();
const awaiting = new Map<string, string>();
let entries = 0;
let counter = 0;
let firstSlotSeen: number | null = null;

const spot = (vq: bigint, vt: bigint): number => (vt > 0n ? Number(vq) / Number(vt) : 0);

function flowOf(coin: Tracked, slot: number) {
  let buy = 0;
  let sell = 0;
  const buyers = new Set<string>();
  for (const tick of coin.flow) {
    if (tick.slot < slot - FLOW_WINDOW_SLOTS) continue;
    if (tick.signed >= 0) {
      buy += tick.signed;
      if (tick.buyer) buyers.add(tick.buyer);
    } else {
      sell -= tick.signed;
    }
  }
  return { buy, sell, buyers: buyers.size };
}

await runBot({
  onBatch(state, batch) {
    const slot = batch.slot;
    if (firstSlotSeen === null) firstSlotSeen = slot;
    const orders: OrderInput[] = [];
    const budget = state.hello.caps.max_orders_per_batch;

    for (const fill of batch.fills) {
      const mint = awaiting.get(fill.client_id);
      if (!mint) continue;
      awaiting.delete(fill.client_id);
      const pos = open.get(mint);
      if (!pos) continue;
      if (fill.status !== 'filled') {
        if (fill.side === 'buy') open.delete(mint);
        else pos.exiting = false;
      } else if (fill.side === 'buy' && Number(fill.token_amount) > 0) {
        pos.entryPrice = Number(fill.quote_lamports) / Number(fill.token_amount);
        pos.peakPrice = Math.max(pos.peakPrice, pos.entryPrice);
      }
    }

    const touched: string[] = [];
    const seen = new Set<string>();
    for (const e of batch.events) {
      let coin = tracked.get(e.mint);
      if (!coin) {
        coin = {
          bornSlot: e.event === 'CreateEvent' ? slot : null,
          firstPrice: null,
          peakPrice: 0,
          flow: [],
        };
        tracked.set(e.mint, coin);
      }
      if (e.event !== 'TradeEvent') continue;
      const curve = state.curves.get(e.mint);
      if (curve) {
        const p = spot(curve.virtual_quote_reserves, curve.virtual_token_reserves);
        if (p > 0) {
          if (coin.firstPrice === null) coin.firstPrice = p;
          if (p > coin.peakPrice) coin.peakPrice = p;
        }
      }
      const amount = Number(e.sol_amount);
      coin.flow.push({ slot, signed: e.is_buy ? amount : -amount, buyer: e.is_buy ? e.user : null });
      while (coin.flow.length && coin.flow[0].slot < slot - FLOW_WINDOW_SLOTS) coin.flow.shift();
      if (!seen.has(e.mint)) {
        seen.add(e.mint);
        touched.push(e.mint);
      }
    }

    // Exits: trailing stop does the heavy lifting on winners.
    for (const [mint, pos] of open) {
      const holding = state.positions.get(mint);
      if (!holding) {
        if (slot - pos.entrySlot > 3000) open.delete(mint);
        continue;
      }
      if (pos.exiting || orders.length >= budget) continue;
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) continue;
      const price = spot(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (price <= 0 || pos.entryPrice <= 0) continue;
      if (price > pos.peakPrice) pos.peakPrice = price;
      const gain = price / pos.entryPrice;
      const age = slot - pos.entrySlot;
      const exit =
        pos.kind === 'breakout'
          ? gain <= STOP_LOSS ||
            gain >= TAKE_PROFIT ||
            (pos.peakPrice >= pos.entryPrice * TRAIL_ARM && price <= pos.peakPrice * TRAIL_GAP) ||
            age >= HARD_TIME_SLOTS ||
            (age >= SOFT_TIME_SLOTS && gain < 1.1)
          : gain <= 0.9 || gain >= 1.22 || age >= 1500 || (age >= 500 && gain < 1.03);
      if (exit) {
        const id = `out${++counter}`;
        orders.push({
          side: 'sell',
          mint,
          token_amount: holding.token_amount,
          max_slippage_bps: 4000,
          client_id: id,
        });
        awaiting.set(id, mint);
        pos.exiting = true;
      }
    }

    if (entries >= MAX_ENTRIES) return orders;
    let slotsFree = state.hello.caps.max_open_positions - state.committedPositionCount();
    let freeCash = state.freeCashLamports();
    const tx = state.txFeeLamports();

    const enter = (mint: string, stake: bigint, kind: Open['kind'], price: number): boolean => {
      if (slotsFree <= 0 || orders.length >= budget || freeCash < stake + tx) return false;
      const id = `in${++counter}`;
      orders.push({ side: 'buy', mint, quote_lamports: stake, max_slippage_bps: 2500, client_id: id });
      awaiting.set(id, mint);
      open.set(mint, { kind, entryPrice: price, entrySlot: slot, peakPrice: price, exiting: false });
      freeCash -= stake + tx;
      slotsFree -= 1;
      entries += 1;
      return true;
    };

    // Breakout candidates, ranked by net inflow relative to reserves.
    const candidates: { score: number; mint: string; stake: bigint; price: number }[] = [];
    for (const mint of touched) {
      if (open.has(mint) || state.positions.has(mint)) continue;
      const coin = tracked.get(mint);
      const curve = state.curves.get(mint);
      if (!coin || !curve || curve.complete || !coin.firstPrice || coin.bornSlot === null) continue;
      if (slot - coin.bornSlot > MAX_AGE_SLOTS) continue;
      const realSol = Number(curve.real_quote_reserves) / SOL;
      if (realSol < MIN_REAL_SOL || realSol > MAX_REAL_SOL) continue;
      const price = spot(curve.virtual_quote_reserves, curve.virtual_token_reserves);
      if (price <= 0 || coin.peakPrice <= 0) continue;
      if (price / coin.firstPrice < MIN_UP_FROM_FIRST) continue;
      if (price < coin.peakPrice * NEAR_PEAK) continue;
      const { buy, sell, buyers } = flowOf(coin, slot);
      if (buyers < MIN_BUYERS) continue;
      if (buy - sell < MIN_NET_FLOW_SOL * SOL) continue;
      if (buy + sell <= 0 || buy / (buy + sell) < MIN_BUY_SHARE) continue;
      const capStake = (state.maxBuyLamports(mint) * 65n) / 100n;
      const stake = STAKE_LAMPORTS < capStake ? STAKE_LAMPORTS : capStake;
      if (stake < MIN_STAKE_LAMPORTS) continue;
      candidates.push({
        score: (buy - sell) / Math.max(Number(curve.real_quote_reserves), 1),
        mint,
        stake,
        price,
      });
    }
    candidates.sort((a, b) => b.score - a.score || (a.mint < b.mint ? -1 : 1));
    for (const c of candidates) enter(c.mint, c.stake, 'breakout', c.price);

    // Pace module for the round-trip guardrail.
    const elapsed = slot - (firstSlotSeen ?? slot);
    const paceTarget = Math.min(PACE_TARGET, Math.floor((elapsed / PACE_WINDOW_SLOTS) * PACE_TARGET) + 2);
    if (entries < paceTarget && slotsFree > 1) {
      for (const mint of touched) {
        if (entries >= paceTarget || slotsFree <= 1 || orders.length >= budget) break;
        if (open.has(mint) || state.positions.has(mint)) continue;
        const coin = tracked.get(mint);
        const curve = state.curves.get(mint);
        if (!coin || !curve || curve.complete || !coin.firstPrice || coin.bornSlot === null) continue;
        if (slot - coin.bornSlot > 2400) continue;
        const realSol = Number(curve.real_quote_reserves) / SOL;
        if (realSol < 2.5 || realSol > 12) continue;
        const price = spot(curve.virtual_quote_reserves, curve.virtual_token_reserves);
        if (price <= 0) continue;
        const up = price / coin.firstPrice;
        if (up < 0.9 || up > 2.5) continue;
        const { buy, sell, buyers } = flowOf(coin, slot);
        if (buyers < 5 || buy + sell <= 0 || buy / (buy + sell) < 0.55) continue;
        const capStake = (state.maxBuyLamports(mint) * 65n) / 100n;
        const stake = PACE_STAKE < capStake ? PACE_STAKE : capStake;
        if (stake < PACE_MIN_STAKE) continue;
        enter(mint, stake, 'pace', price);
      }
    }
    return orders;
  },
});
