// Simple LMSR pricing
// Polymarket-style, purpose-built

const B = 1_000n;

export function priceYes(yes: bigint, no: bigint): number {
  const ey = Math.exp(Number(yes) / Number(B));
  const en = Math.exp(Number(no) / Number(B));
  return ey / (ey + en);
}

export function priceNo(yes: bigint, no: bigint): number {
  return 1 - priceYes(yes, no);
}