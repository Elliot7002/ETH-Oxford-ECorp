import readline from "readline";
import { ethers } from "hardhat";

// Plasma imports
import { pushSnapshot } from "../plasma-market/app";
import {
  createMarket,
  buyYes,
  buyNo,
  getPrices,
  resolveMarket,
  claim
} from "../plasma-market/market";
import { addRelayer } from "../plasma-market/permissions";
import { state } from "../plasma-market/state";

async function main() {
  const [ alice, bob, charlie , oracle, diana] = await ethers.getSigners();

  // Setup relayer
  addRelayer(oracle.address);

  console.log("\n=== Plasma Prediction Market CLI Demo ===");
  console.log("Actors:");
  console.log(" oracle:", oracle.address);
  console.log(" alice :", alice.address);
  console.log(" bob   :", bob.address);
  console.log("\nCommands:");
  console.log(" snapshot <epoch> <A> <B> <C>");
  console.log(" create <epoch> <A|B|C> <threshold> <>=|<=> <closeSeconds>");
  console.log(" buy <alice|bob> <marketId> <yes|no> <amount>");
  console.log(" prices <marketId>");
  console.log(" resolve <marketId>");
  console.log(" claim <alice|bob> <marketId>");
  console.log(" exit\n");

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true
  });

  rl.on("line", (line) => {
    try {
      const args = line.trim().split(/\s+/);
      const cmd = args[0];

      if (cmd === "exit") {
        rl.close();
        process.exit(0);
      }

      // ---- SNAPSHOT ----
      if (cmd === "snapshot") {
        const [epoch, A, B, C] = args.slice(1).map(BigInt);
        pushSnapshot(oracle.address, {
          epoch: Number(epoch),
          A,
          B,
          C
        });
        console.log("✔ snapshot pushed");
      }

      // ---- CREATE MARKET ----
      if (cmd === "create") {
        const epoch = Number(args[1]);
        const resource = args[2] as "A" | "B" | "C";
        const threshold = BigInt(args[3]);
        const greaterThan = args[4] === ">=";
        const closeSeconds = Number(args[5]);

        const id = createMarket(
          epoch,
          resource,
          threshold,
          greaterThan,
          Date.now() + closeSeconds * 1000
        );

        console.log("✔ market created with id:", id);
      }

      // ---- BUY ----
      if (cmd === "buy") {
        const who = args[1];
        const marketId = Number(args[2]);
        const side = args[3];
        const amount = BigInt(args[4]);
        const now = Date.now();

        const user =
          who === "alice" ? alice.address :
          who === "bob" ? bob.address :
          null;

        if (!user) throw new Error("unknown user");

        if (side === "yes") {
          buyYes(user, marketId, amount, now);
        } else {
          buyNo(user, marketId, amount, now);
        }

        console.log(`✔ ${who} bought ${side.toUpperCase()} shares`);
      }

      // ---- PRICES ----
      if (cmd === "prices") {
        const marketId = Number(args[1]);
        const p = getPrices(marketId);
        console.log("Prices:", p);
      }

      // ---- RESOLVE ----
      if (cmd === "resolve") {
        const marketId = Number(args[1]);
        resolveMarket(marketId);
        console.log("✔ market resolved:", state.markets.get(marketId));
      }

      // ---- CLAIM ----
      if (cmd === "claim") {
        const who = args[1];
        const marketId = Number(args[2]);

        const user =
          who === "alice" ? alice.address :
          who === "bob" ? bob.address :
          null;

        if (!user) throw new Error("unknown user");

        const payout = claim(user, marketId);
        console.log(`✔ ${who} claimed payout:`, payout.toString());
      }

    } catch (e: any) {
      console.error("✖ error:", e.message);
    }
  });
}

main().catch(console.error);