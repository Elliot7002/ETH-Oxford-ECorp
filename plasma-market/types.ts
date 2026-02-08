export type Resource = "A" | "B" | "C";

export interface GameSnapshot {
  epoch: number;
  A: bigint;
  B: bigint;
  C: bigint;
}

export interface Market {
  id: number;
  epoch: number;
  resource: Resource;
  threshold: bigint;
  greaterThan: boolean;
  closeTime: number;

  yesShares: bigint;
  noShares: bigint;

  resolved: boolean;
  outcome?: boolean;
}