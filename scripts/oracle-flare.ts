import { ethers } from "ethers";
import { randomBytes } from "crypto";
import fs from "fs";

/* ============================================================
   CONFIG
============================================================ */

const RPC_URL = "https://coston2-api.flare.network/ext/bc/C/rpc";
const PRIVATE_KEY = process.env.ORACLE_KEY!;
const SHOP_ADDRESS = "0x67Eea3479f7fc0bafE9Fe19d30c0637f56b404B3";
const GAMESTATE_ADDRESS = "0x985871D595648d1BD0447963D3e2E874f45488C5";

const BATCH_SIZE = 50;
const MAX_GAS = 3_000_000;

// Card IDs
const ACC_A = 0;
const ACC_B = 1;
const ACC_C = 2;
const SABOTAGE = 10;
const REVERSAL = 11;

// Gameplay parameters
const CV = 0.5;
const MAX_FRACTIONAL_MOVE = 0.01;
const SABOTAGE_FRACTION = 0.05;
const K_MIN = 0.4;
const K_MAX = 1.2;

/* ============================================================
   PROVIDER + SIGNER
============================================================ */

const provider = new ethers.JsonRpcProvider(RPC_URL);
const oracle = new ethers.Wallet(PRIVATE_KEY, provider);

/* ============================================================
   ABIs
============================================================ */

const shopAbi = [
  "event PackPurchased(address indexed user, uint256 paid, uint256 Qn)",
  "function finalizePack(address user, bool[] isRare)"
];

const gameAbi = [
  "event AccumulatorPlayRegistered(address indexed player, uint8 resource, uint256 totalPlays)",
  "function applyDelta(uint8 resource, int256 delta)"
];

const shop = new ethers.Contract(SHOP_ADDRESS, shopAbi, oracle);
const game = new ethers.Contract(GAMESTATE_ADDRESS, gameAbi, oracle);

/* ============================================================
   STATE MIRROR
============================================================ */

type Resource = 0 | 1 | 2;

let state = {
  A: 1000,
  B: 1000,
  C: 1000,
  totalPlays: 0,
};

let stats = {
  packsOpened: 0,
  cardsMinted: {
    accumulator: 0,
    sabotage: 0,
    reversal: 0,
    rare: 0,
  },
  playsResolved: 0,
  sabotageAttempts: 0,
  sabotageSuccess: 0,
};

/* ============================================================
   ACTIVE EFFECTS
============================================================ */

interface ActiveSabotage {
  resource: Resource;
  remaining: number;
  k: number;
  mode: "DRIFT" | "VOL";
  startValue: number;
}

let activeSabotage: ActiveSabotage | null = null;

interface ActiveReversal {
  resource: Resource;
  remaining: number;
  k: number;
  direction: 1 | -1;
}

let activeReversal: ActiveReversal | null = null;

/* ============================================================
   UTILS
============================================================ */

function randUniform(min: number, max: number): number {
  const r = parseInt(randomBytes(6).toString("hex"), 16) / 2 ** 48;
  return min + (max - min) * r;
}

function randNormal(mu: number, sigma: number): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return mu + sigma * Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function log(type: string, payload: any) {
  const entry = {
    time: new Date().toISOString(),
    type,
    payload,
    state: { ...state },
    stats: { ...stats },
  };
  console.log(entry);
  fs.appendFileSync("oracle_log.jsonl", JSON.stringify(entry) + "\n");
}

/* ============================================================
   PACK ENGINE
============================================================ */

shop.on("PackPurchased", async (user, paid, Qn) => {
  stats.packsOpened++;

  const cardsPerPack = 3;
  const isRare: boolean[] = [];

  for (let i = 0; i < cardsPerPack; i++) {
    const roll = Math.random() * 100;
    isRare.push(roll < Number(Qn));
    if (isRare[i]) stats.cardsMinted.rare++;
    else stats.cardsMinted.accumulator++;
  }

  await shop.finalizePack(user, isRare, { gasLimit: MAX_GAS });

  log("PACK_FINALIZED", { user, Qn: Number(Qn), isRare });
});

/* ============================================================
   PLAY ENGINE
============================================================ */

game.on("AccumulatorPlayRegistered", async (player, resource) => {
  const r = resource as Resource;

  let mu = 10;
  let sigma = CV * Math.abs(mu);

  // Apply sabotage
  if (activeSabotage && activeSabotage.resource === r) {
    if (activeSabotage.mode === "DRIFT") {
      mu -= activeSabotage.k * Math.abs(mu);
    } else {
      sigma *= (1 + activeSabotage.k);
    }
    activeSabotage.remaining--;

    if (activeSabotage.remaining === 0) {
      const endValue = state[r === 0 ? "A" : r === 1 ? "B" : "C"];
      const dropPct = ((activeSabotage.startValue - endValue) / activeSabotage.startValue) * 100;
      if (dropPct > 5) stats.sabotageSuccess++;
      activeSabotage = null;
    }
  }

  // Apply reversal
  if (activeReversal && activeReversal.resource === r) {
    mu += activeReversal.k * activeReversal.direction * Math.abs(mu);
    activeReversal.remaining--;
    if (activeReversal.remaining === 0) activeReversal = null;
  }

  let delta = randNormal(mu, sigma);
  const base = r === 0 ? state.A : r === 1 ? state.B : state.C;
  delta = Math.max(-base * MAX_FRACTIONAL_MOVE, Math.min(base * MAX_FRACTIONAL_MOVE, delta));

  await game.applyDelta(r, Math.floor(delta), { gasLimit: MAX_GAS });

  if (r === 0) state.A += delta;
  if (r === 1) state.B += delta;
  if (r === 2) state.C += delta;

  state.totalPlays++;
  stats.playsResolved++;

  log("PLAY_RESOLVED", { player, resource: r, delta });
});

/* ============================================================
   SABOTAGE / REVERSAL INIT (SIMULATED)
============================================================ */

// You can call this manually for testing
function triggerSabotage(resource: Resource) {
  stats.sabotageAttempts++;
  activeSabotage = {
    resource,
    remaining: Math.max(1, Math.floor(SABOTAGE_FRACTION * state.totalPlays)),
    k: randUniform(K_MIN, K_MAX),
    mode: Math.random() < 0.5 ? "DRIFT" : "VOL",
    startValue: resource === 0 ? state.A : resource === 1 ? state.B : state.C,
  };
  log("SABOTAGE_STARTED", activeSabotage);
}

/* ============================================================
   MAIN LOOP
============================================================ */

async function main() {
  console.log("Oracle running on Coston2...");
}

main().catch(console.error);