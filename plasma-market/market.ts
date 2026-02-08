import { state } from "./state";
import { Market, Resource } from "./types";
import { priceYes, priceNo } from "./lmsr";

export function createMarket(
  epoch: number,
  resource: Resource,
  threshold: bigint,
  greaterThan: boolean,
  closeTime: number
): number {
  const id = state.nextMarketId++;

  state.markets.set(id, {
    id,
    epoch,
    resource,
    threshold,
    greaterThan,
    closeTime,
    yesShares: 0n,
    noShares: 0n,
    resolved: false,
  });

  return id;
}

export function buyYes(
  user: string,
  marketId: number,
  amount: bigint,
  now: number
) {
  const m = state.markets.get(marketId);
  if (!m) throw new Error("market not found");
  if (now >= m.closeTime) throw new Error("market closed");

  m.yesShares += amount;

  if (!state.yesBalances.has(user)) {
    state.yesBalances.set(user, new Map());
  }

  const bal = state.yesBalances.get(user)!;
  bal.set(marketId, (bal.get(marketId) ?? 0n) + amount);
}

export function buyNo(
  user: string,
  marketId: number,
  amount: bigint,
  now: number
) {
  const m = state.markets.get(marketId);
  if (!m) throw new Error("market not found");
  if (now >= m.closeTime) throw new Error("market closed");

  m.noShares += amount;

  if (!state.noBalances.has(user)) {
    state.noBalances.set(user, new Map());
  }

  const bal = state.noBalances.get(user)!;
  bal.set(marketId, (bal.get(marketId) ?? 0n) + amount);
}

export function getPrices(marketId: number) {
  const m = state.markets.get(marketId);
  if (!m) throw new Error("market not found");

  return {
    yes: priceYes(m.yesShares, m.noShares),
    no: priceNo(m.yesShares, m.noShares),
  };
}

export function resolveMarket(marketId: number) {
  const m = state.markets.get(marketId);
  if (!m) throw new Error("market not found");
  if (m.resolved) throw new Error("already resolved");

  const snap = state.snapshots.get(m.epoch + 1);
  if (!snap) throw new Error("no snapshot yet");

  const value =
    m.resource === "A" ? snap.A :
    m.resource === "B" ? snap.B :
                         snap.C;

  m.outcome = m.greaterThan
    ? value >= m.threshold
    : value <= m.threshold;

  m.resolved = true;
}

export function claim(
  user: string,
  marketId: number
): bigint {
  const m = state.markets.get(marketId);
  if (!m || !m.resolved) throw new Error("not resolved");

  let payout = 0n;

  if (m.outcome) {
    payout = state.yesBalances.get(user)?.get(marketId) ?? 0n;
    state.yesBalances.get(user)?.set(marketId, 0n);
  } else {
    payout = state.noBalances.get(user)?.get(marketId) ?? 0n;
    state.noBalances.get(user)?.set(marketId, 0n);
  }

  // Binary payout (1:1)
  return payout * 2n;
}