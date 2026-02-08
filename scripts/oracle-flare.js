/* ============================================================
   ORACLE (COSTON2) - DEBUG MAX
============================================================ */

const { ethers } = require("ethers");
const { randomBytes } = require("crypto");
const fs = require("fs");
const path = require("path");

const RPC_URL = "https://coston2-api.flare.network/ext/bc/C/rpc";
const PRIVATE_KEY = process.env.ORACLE_KEY;

if (!PRIVATE_KEY) throw new Error("ORACLE_KEY not set");

function assertAddress(name, addr) {
  const v = (addr || "").trim();
  if (!ethers.isAddress(v)) throw new Error(`${name} invalid: "${addr}"`);
  return v;
}

function now() {
  return new Date().toISOString();
}

function log(type, payload) {
  const entry = { time: now(), type, payload };
  console.log(entry);
  fs.appendFileSync("oracle_log.jsonl", JSON.stringify(entry) + "\n");
}

function randUniform(min, max) {
  const r = parseInt(randomBytes(6).toString("hex"), 16) / 2 ** 48;
  return min + (max - min) * r;
}

function randInt(min, maxInclusive) {
  return Math.floor(randUniform(min, maxInclusive + 1));
}

function randNormal(mu, sigma) {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return mu + sigma * Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function compress(ids) {
  // turn [id,id,other] into { ids:[id,other], amounts:[2,1] }
  const m = new Map();
  for (const id of ids) m.set(id, (m.get(id) || 0) + 1);
  const outIds = [...m.keys()];
  const amounts = outIds.map((k) => m.get(k));
  return { outIds, amounts };
}

// Load deployments JSON written by deployAll.ts
const deploymentsPath = path.join(__dirname, "..", "deployments", "coston2.json");
const deployments = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));

const SHOP_ADDRESS  = assertAddress("SHOP_ADDRESS", deployments.shop);
const GAMES_ADDRESS = assertAddress("GAMES_ADDRESS", deployments.games);

const provider = new ethers.JsonRpcProvider(RPC_URL);
provider.pollingInterval = 3000;

const oracle = new ethers.Wallet(PRIVATE_KEY, provider);

// --- ABIs ---
const shopAbi = [
  "event PackPurchased(address indexed user, uint256 indexed packId, uint256 paid, uint256 price, uint256 extraPay, uint256 qPercent, uint256 epoch, uint256 purchasesThisEpoch, uint256 B, uint256 Bavg)",
  "event PackFinalized(address indexed user, uint256 indexed packId, uint256[] ids, uint256[] amounts)",
  "function packFinalized(uint256) view returns (bool)",
  "function packOwner(uint256) view returns (address)",
  "function packQ(uint256) view returns (uint256)",
  "function finalizePack(uint256 packId, uint256[] ids, uint256[] amounts)"
];

const gamesAbi = [
  "event AccumulatorPlayRegistered(uint256 indexed playId, address indexed player, uint8 indexed resource, uint256 totalPlays)",
  "event SabotagePlayRegistered(uint256 indexed playId, address indexed player, uint8 indexed resource)",
  "event ReversalPlayRegistered(uint256 indexed playId, address indexed player, uint8 indexed resource)",
  "event BeaconPlayRegistered(uint256 indexed playId, address indexed player, uint8 indexed resource)",
  "event RelationalPlayRegistered(uint256 indexed playId, address indexed player, uint8 resource1, uint8 resource2)",
  "event DeltaApplied(uint256 indexed playId, uint8 indexed resource, int256 delta, int256 newValue, uint256 totalPlays)",
  "function applyDeltaForPlay(uint256 playId, uint8 resource, int256 delta)",
  "function A() view returns (int256)",
  "function B() view returns (int256)",
  "function C() view returns (int256)",
  "function oracle() view returns (address)"
];

const shop = new ethers.Contract(SHOP_ADDRESS, shopAbi, oracle);
const games = new ethers.Contract(GAMES_ADDRESS, gamesAbi, oracle);

// --- Parameters ---
const MAX_GAS = 3_000_000;

// card IDs
const ACC_A = 0, ACC_B = 1, ACC_C = 2;
const SABOTAGE = 10, REVERSAL = 11, BEACON = 12, RELATIONAL = 13;
const RARE_A = 20, RARE_B = 21, RARE_C = 22;

// gameplay params
const CV = 0.5;
const MAX_FRACTIONAL_MOVE = 0.01;
const K_MIN = 0.4;
const K_MAX = 1.2;

let activeSabotage = null;
let activeReversal = null;

async function fetchState() {
  const [A, B, C] = await Promise.all([games.A(), games.B(), games.C()]);
  return { A: BigInt(A), B: BigInt(B), C: BigInt(C) };
}

function resourceToAccId(resource) {
  if (resource === 0) return ACC_A;
  if (resource === 1) return ACC_B;
  return ACC_C;
}
function resourceToRareId(resource) {
  if (resource === 0) return RARE_A;
  if (resource === 1) return RARE_B;
  return RARE_C;
}

async function finalizePack(packId, user, qPercent) {
  // Pack composition (oracle randomness)
  // - 3 cards per pack
  // - rare roll uses qPercent
  // - non-rare distribution: 70% accumulator, 15% sabotage, 15% reversal
  const slots = 3;
  const rawIds = [];

  for (let i = 0; i < slots; i++) {
    const rareRoll = randUniform(0, 100);
    const isRare = rareRoll < qPercent;

    if (isRare) {
      const r = randInt(0, 2);
      rawIds.push(resourceToRareId(r));
      continue;
    }

    const t = randUniform(0, 100);
    if (t < 70) {
      const r = randInt(0, 2);
      rawIds.push(resourceToAccId(r));
    } else if (t < 85) {
      rawIds.push(SABOTAGE);
    } else {
      rawIds.push(REVERSAL);
    }
  }

  const { outIds, amounts } = compress(rawIds);

  log("PACK_DECISION", { packId: packId.toString(), user, qPercent, rawIds, outIds, amounts });

  const tx = await shop.finalizePack(packId, outIds, amounts, { gasLimit: MAX_GAS });
  log("PACK_FINALIZE_TX_SENT", { packId: packId.toString(), txHash: tx.hash });

  const receipt = await tx.wait();
  log("PACK_FINALIZE_MINED", {
    packId: packId.toString(),
    txHash: tx.hash,
    status: receipt.status,
    gasUsed: receipt.gasUsed?.toString?.()
  });
}

// Catch-up scanning (so restarting the oracle doesn’t miss anything)
async function catchUp() {
  const latest = await provider.getBlockNumber();

  // Only scan a small recent window; Flare allows ~30 blocks per query
  const MAX_RANGE = 30;

  // We will scan the last 300 blocks in chunks of 30
  const START = Math.max(0, latest - 300);

  log("CATCHUP_START", { start: START, end: latest, chunk: MAX_RANGE });

  for (let from = START; from <= latest; from += MAX_RANGE) {
    const to = Math.min(from + MAX_RANGE - 1, latest);

    try {
      const events = await shop.queryFilter(
        shop.filters.PackPurchased(),
        from,
        to
      );

      if (events.length > 0) {
        log("CATCHUP_CHUNK_FOUND", {
          from,
          to,
          count: events.length,
        });
      }

      for (const e of events) {
        const packId = e.args.packId;
        const user = e.args.user;
        const q = Number(e.args.qPercent);

        const finalized = await shop.packFinalized(packId);
        if (finalized) continue;

        log("CATCHUP_FINALIZING_PACK", {
          packId: packId.toString(),
          user,
          q,
        });

        try {
          await finalizePack(packId, user, q);
        } catch (err) {
          log("CATCHUP_FINALIZE_ERROR", {
            packId: packId.toString(),
            error: String(err?.shortMessage || err?.message || err),
          });
        }
      }
    } catch (err) {
      // IMPORTANT: do NOT fatal — just log and continue
      log("CATCHUP_CHUNK_ERROR", {
        from,
        to,
        error: String(err?.shortMessage || err?.message || err),
      });
    }
  }

  log("CATCHUP_DONE", {});
}


async function main() {
  const net = await provider.getNetwork();
  const bal = await provider.getBalance(oracle.address);
  const onchainOracle = await games.oracle();

  log("ORACLE_BOOT", {
    chainId: net.chainId?.toString?.(),
    oracleAddress: oracle.address,
    oracleBalance: ethers.formatEther(bal),
    SHOP_ADDRESS,
    GAMES_ADDRESS,
    gamesOracleOnchain: onchainOracle
  });

  // If games.oracle is not set correctly, deltas will revert
  if (onchainOracle.toLowerCase() !== oracle.address.toLowerCase()) {
    log("WARNING", { msg: "games.oracle() != oracle.address — applyDeltaForPlay will revert until you setOracle" });
  }

  await catchUp();

  // Live listeners
  shop.on("PackPurchased", async (user, packId, paid, price, extraPay, qPercent, epoch, purchasesThisEpoch, B, Bavg, event) => {
    try {
      log("PACK_PURCHASED_EVENT", {
        user,
        packId: packId.toString(),
        paid: paid.toString(),
        price: price.toString(),
        extraPay: extraPay.toString(),
        qPercent: qPercent.toString(),
        epoch: epoch.toString(),
        purchasesThisEpoch: purchasesThisEpoch.toString(),
        B: B.toString(),
        Bavg: Bavg.toString(),
        txHash: event?.transactionHash,
        blockNumber: event?.blockNumber
      });

      const finalized = await shop.packFinalized(packId);
      if (finalized) {
        log("PACK_ALREADY_FINALIZED", { packId: packId.toString() });
        return;
      }

      await finalizePack(packId, user, Number(qPercent));
    } catch (err) {
      log("PACK_PURCHASED_HANDLER_ERROR", { error: String(err?.shortMessage || err?.message || err) });
    }
  });

  shop.on("PackFinalized", (user, packId, ids, amounts, event) => {
    log("PACK_FINALIZED_EVENT", {
      user,
      packId: packId.toString(),
      ids: ids.map((x) => x.toString()),
      amounts: amounts.map((x) => x.toString()),
      txHash: event?.transactionHash,
      blockNumber: event?.blockNumber
    });
  });

  games.on("SabotagePlayRegistered", async (playId, player, resource, event) => {
    activeSabotage = {
      playId: playId.toString(),
      player,
      resource: Number(resource),
      remaining: randInt(2, 6),
      k: randUniform(K_MIN, K_MAX),
      mode: Math.random() < 0.5 ? "DRIFT" : "VOL"
    };
    log("SABOTAGE_ACTIVATED", { ...activeSabotage, txHash: event?.transactionHash });
  });

  games.on("ReversalPlayRegistered", async (playId, player, resource, event) => {
    activeReversal = {
      playId: playId.toString(),
      player,
      resource: Number(resource),
      remaining: randInt(2, 6),
      k: randUniform(K_MIN, K_MAX),
      direction: Math.random() < 0.5 ? -1 : 1
    };
    log("REVERSAL_ACTIVATED", { ...activeReversal, txHash: event?.transactionHash });
  });

  games.on("AccumulatorPlayRegistered", async (playId, player, resourceBN, totalPlaysBN, event) => {
    const resource = Number(resourceBN);
    const playIdNum = BigInt(playId);

    try {
      const before = await fetchState();

      let mu = 10;
      let sigma = CV * Math.abs(mu);

      if (activeSabotage && activeSabotage.resource === resource) {
        if (activeSabotage.mode === "DRIFT") {
          mu -= activeSabotage.k * Math.abs(mu);
        } else {
          sigma *= (1 + activeSabotage.k);
        }
        activeSabotage.remaining -= 1;
        if (activeSabotage.remaining <= 0) activeSabotage = null;
      }

      if (activeReversal && activeReversal.resource === resource) {
        mu += activeReversal.k * activeReversal.direction * Math.abs(mu);
        activeReversal.remaining -= 1;
        if (activeReversal.remaining <= 0) activeReversal = null;
      }

      let delta = randNormal(mu, sigma);

      const base =
        resource === 0 ? Number(before.A) :
        resource === 1 ? Number(before.B) :
                         Number(before.C);

      const maxMove = Math.max(1, Math.floor(Math.abs(base) * MAX_FRACTIONAL_MOVE));
      delta = Math.max(-maxMove, Math.min(maxMove, delta));

      const intDelta = BigInt(Math.trunc(delta));

      log("ACC_PLAY_EVENT", {
        playId: playId.toString(),
        player,
        resource,
        totalPlays: totalPlaysBN.toString(),
        mu,
        sigma,
        proposedDelta: delta,
        intDelta: intDelta.toString(),
        stateBefore: { A: before.A.toString(), B: before.B.toString(), C: before.C.toString() },
        txHash: event?.transactionHash,
        blockNumber: event?.blockNumber
      });

      const tx = await games.applyDeltaForPlay(playIdNum, resource, intDelta, { gasLimit: MAX_GAS });
      log("DELTA_TX_SENT", { playId: playId.toString(), txHash: tx.hash });

      const receipt = await tx.wait();
      const after = await fetchState();

      log("DELTA_MINED", {
        playId: playId.toString(),
        txHash: tx.hash,
        status: receipt.status,
        gasUsed: receipt.gasUsed?.toString?.(),
        stateAfter: { A: after.A.toString(), B: after.B.toString(), C: after.C.toString() }
      });
    } catch (err) {
      log("ACC_HANDLER_ERROR", { playId: playId.toString(), error: String(err?.shortMessage || err?.message || err) });
    }
  });

  games.on("BeaconPlayRegistered", (playId, player, resource) => {
    log("BEACON_PLAYED", { playId: playId.toString(), player, resource: Number(resource) });
  });

  games.on("RelationalPlayRegistered", (playId, player, r1, r2) => {
    log("RELATIONAL_PLAYED", { playId: playId.toString(), player, r1: Number(r1), r2: Number(r2) });
  });

  log("ORACLE_LISTENING", {});
}

main().catch((e) => {
  log("ORACLE_FATAL", { error: String(e?.shortMessage || e?.message || e) });
  process.exit(1);
});
