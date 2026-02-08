import { GameSnapshot, Market } from "./types";

export const state = {
  // ---- GameState mirror ----
  latestEpoch: 0,
  snapshots: new Map<number, GameSnapshot>(),

  // ---- Markets ----
  markets: new Map<number, Market>(),
  nextMarketId: 0,

  // ---- Balances ----
  yesBalances: new Map<string, Map<number, bigint>>(),
  noBalances: new Map<string, Map<number, bigint>>(),
};