import { ethers } from "hardhat";
import fs from "fs";
import path from "path";
import readline from "readline";

function resToIdx(r: string): number {
  if (r === "A") return 0;
  if (r === "B") return 1;
  if (r === "C") return 2;
  throw new Error("resource must be A, B, or C");
}

async function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

function help() {
  console.log(`
Commands (multi-player + market):
  help
  players                 # show available player accounts
  use <1..4>              # select active player (index)
  balance                 # show active player's GAME and cards
  mint <amount>           # mint GAME to active player (dev token only)
  approve                 # approve Shop to spend active player's GAME
  open-pack               # buy pack as active player
  wait-pack               # wait a short while for oracle
  play-acc <A|B|C>
  play-sabotage <A|B|C>
  play-reversal <A|B|C>
  play-beacon <A|B|C>
  play-relational <A|B|C>
  approve-cards           # approve Shop to manage active player's cards
  state                   # world A,B,C
  snapshot                # force snapshot
  market                  # list active marketplace listings
  list <tokenId> <amt> <price>   # list your token for sale
  cancel <listingId>      # cancel your listing
  buy <listingId> <amt>   # buy amount from listing
  exit
`);
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });

  const signers = await ethers.getSigners();
  const players = signers.slice(0, 4); // up to 4 players
  let activeIndex = 0;
  let active = players[activeIndex];

  const deploymentsPath = path.join(__dirname, "..", "deployments", "coston2.json");
  const d = JSON.parse(fs.readFileSync(deploymentsPath, "utf8"));

  const token = await ethers.getContractAt("TestToken", d.token);
  const cards = await ethers.getContractAt("Cards", d.cards);
  const games = await ethers.getContractAt("GameState", d.games);
  const shop  = await ethers.getContractAt("Shop", d.shop);

  const decimals = 18; // avoid calling decimals() (stale ABIs)
  console.log("=== MARKET/DEMO CLI ===");
  console.log("Players:");
  players.forEach((p, i) => console.log(`  ${i+1}: ${p.address}`));
  console.log("Active player:", players[activeIndex].address);
  console.log("Type `help`");

  rl.prompt();

  rl.on("line", async (line) => {
    const parts = line.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) { rl.prompt(); return; }
    const cmd = parts[0];
    const args = parts.slice(1);

    try {
      switch (cmd) {
        case "help": help(); break;

        case "players":
          players.forEach((p, i) => console.log(`${i+1}: ${p.address}${i===activeIndex?" (active)":""}`));
          break;

        case "use":
          if (!args[0]) throw new Error("use <1..4>");
          const idx = Number(args[0]) - 1;
          if (isNaN(idx) || idx < 0 || idx >= players.length) throw new Error("invalid index");
          activeIndex = idx;
          active = players[activeIndex];
          console.log("Active player:", active.address);
          break;

        case "balance": {
          const addr = await active.getAddress();
          const bal = await token.balanceOf(addr);
          console.log("GAME:", ethers.formatUnits(bal, decimals));
          // try getOwnedCards helper if available
          try {
            const res = await cards.getOwnedCards(addr);
            const ids = res[0], bals = res[1];
            for (let i = 0; i < ids.length; i++) {
              if (bals[i] > 0n) console.log(" card", ids[i].toString(), "→", bals[i].toString());
            }
          } catch {
            // fallback to checking a few ids
            for (let id = 0; id < 20; id++) {
              const b = await cards.balanceOf(await active.getAddress(), id);
              if (b > 0n) console.log(" card", id, "→", b.toString());
            }
          }
          break;
        }

        case "mint": {
          if (!args[0]) throw new Error("mint <amount>");
          const amt = ethers.parseUnits(args[0], decimals);
          await (await token.connect(active).mint(await active.getAddress(), amt)).wait();
          console.log("Minted", args[0], "to", (await active.getAddress()));
          break;
        }

        case "approve": {
          await (await token.connect(active).approve(await shop.getAddress(), ethers.MaxUint256)).wait();
          console.log("Approved shop for GAME");
          break;
        }

        case "open-pack": {
          await (await shop.connect(active).buyPack(0, 1, 0, { gasLimit: 3_000_000 })).wait();
          console.log("Bought pack (tx submitted)");
          break;
        }

        case "wait-pack": {
          console.log("Waiting 6s for oracle actions...");
          await sleep(6000);
          break;
        }

        case "play-acc": {
          if (!args[0]) throw new Error("play-acc <A|B|C>");
          const r = resToIdx(args[0]);
          await (await games.connect(active).playAccumulator(r, { gasLimit: 3_000_000 })).wait();
          console.log("Played accumulator on", args[0]);
          break;
        }

        case "play-sabotage": {
          if (!args[0]) throw new Error("play-sabotage <A|B|C>");
          const r = resToIdx(args[0]);
          // you must implement playSabotageFromPlayer in games if using that signature; minimal demo uses direct call
          if (games.connect(active).playSabotage) {
            await (await games.connect(active).playSabotage( r, { gasLimit: 3_000_000 })).wait();
            console.log("Played sabotage on", args[0]);
          } else {
            console.log("playSabotageFromPlayer not implemented in GameState");
          }
          break;
        }

        case "play-reversal": {
          if (!args[0]) throw new Error("play-reversal <A|B|C>");
          const r = resToIdx(args[0]);
            // you must implement playReversalFromPlayer in games if using that signature; minimal demo uses direct call
          if (games.connect(active).playReversal) {
            await (await games.connect(active).playReversal( r, { gasLimit: 3_000_000 })).wait();
            console.log("Played reversal on", args[0]);
          } else {
            console.log("playReversalFromPlayer not implemented in GameState");
          }
          break;
        }

        case "play-beacon": {
          if (!args[0]) throw new Error("play-beacon <A|B|C>");
          const r = resToIdx(args[0]);
          // you must implement playBeaconFromPlayer in games if using that signature; minimal demo uses direct call
          if (games.connect(active).playBeacon) {
            await (await games.connect(active).playBeacon( r, { gasLimit: 3_000_000 })).wait();
            console.log("Played beacon on", args[0]);
          } else {
            console.log("playBeaconFromPlayer not implemented in GameState");
          }
          break;
        }

        case "play-relational": {
          if (!args[0]) throw new Error("play-relational <A|B|C> <A|B|C>");
          const r = resToIdx(args[0]);
          const s = resToIdx(args[1]);
            // you must implement playRelationalFromPlayer in games if using that signature; minimal demo uses direct call
          if (games.connect(active).playRelational) {
            await (await games.connect(active).playRelational( r, s, {gasLimit: 3_000_000 })).wait();
            console.log("Played relational on", args[0], args[1]);
          } else {
            console.log("playRelationalFromPlayer not implemented in GameState");
          }
          break;
        }

        case "approve-cards": {
            await (await cards.connect(active).setApprovalForAll(
                await shop.getAddress(),
                true
            )).wait();
            console.log("Approved Shop to manage cards");
            break;
        }


        case "state": {
          const A = await games.A(); const B = await games.B(); const C = await games.C();
          const epoch = await games.epoch();
          console.log({ A: A.toString(), B: B.toString(), C: C.toString(), epoch: epoch.toString() });
          break;
        }

        case "snapshot": {
          await (await games.emitSnapshot({ gasLimit: 200_000 })).wait();
          console.log("Snapshot emitted");
          break;
        }

        // -------------- MARKET --------------
        case "market": {
          console.log("Active listings:");
          for (let lid = 1; lid < (await shop.nextListingId()) ? Number((await shop.nextListingId()).toString()) : 1; lid++) {
            try {
              const L = await shop.listings(lid);
              if (L.active) {
                console.log(` ${lid}: seller=${L.seller}, tokenId=${L.tokenId.toString()}, amount=${L.amount.toString()}, price=${L.price.toString()}`);
              }
            } catch {
              // skip missing
            }
          }
          break;
        }

        case "list": {
          if (args.length < 3) throw new Error("list <tokenId> <amount> <price>");
          const tokenId = Number(args[0]);
          const amount = Number(args[1]);
          const price = ethers.parseUnits(args[2], decimals);
          // Ensure owner approved cards to shop
          // Seller must call cards.setApprovalForAll(shop, true) via separate script or UI
          await (await shop.connect(active).listForSale(tokenId, amount, price)).wait();
          console.log("Listed token", tokenId, "amount", amount, "price", args[2]);
          break;
        }

        case "cancel": {
          if (!args[0]) throw new Error("cancel <listingId>");
          const listingId = Number(args[0]);
          await (await shop.connect(active).cancelListing(listingId)).wait();
          console.log("Cancelled listing", listingId);
          break;
        }

        case "buy": {
          if (args.length < 2) throw new Error("buy <listingId> <amount>");
          const listingId = Number(args[0]);
          const amount = Number(args[1]);
          // Ensure active player approved Shop to spend GAME
          await (await shop.connect(active).buyFromListing(listingId, amount)).wait();
          console.log("Bought from", listingId, "amount", amount);
          break;
        }

        case "exit": rl.close(); return;
        default: console.log("Unknown command. Type help."); break;
      }
    } catch (e: any) {
      console.error("Error:", e?.message ?? e);
    }

    rl.prompt();
  });

  rl.on("close", () => { console.log("Bye"); process.exit(0); });
}

main().catch(e => { console.error(e); process.exit(1); });
