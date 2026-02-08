import { state } from "./state";
import { GameSnapshot } from "./types";
import { requireRelayer, addRelayer } from "./permissions";

// ---- Setup ----
// Call once at genesis / boot
addRelayer("0xYOUR_ORACLE_ADDRESS");

export function pushSnapshot(
  sender: string,
  snapshot: GameSnapshot
) {
  requireRelayer(sender);

  if (snapshot.epoch <= state.latestEpoch) {
    throw new Error("epoch regression");
  }

  state.latestEpoch = snapshot.epoch;
  state.snapshots.set(snapshot.epoch, snapshot);
}