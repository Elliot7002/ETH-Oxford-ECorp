import { ethers } from "hardhat";
import fs from "fs";
import path from "path";

async function main() {
  const [alice, bob, charlie, oracle, diana] = await ethers.getSigners();
  const deployer = alice; // Use Alice as the deployer
  // Oracle address from ORACLE_KEY (preferred) or ORACLE_ADDRESS
  const ORACLE_KEY = process.env.ORACLE_KEY;
  const ORACLE_ADDRESS =
    ORACLE_KEY ? new ethers.Wallet(ORACLE_KEY).address : process.env.ORACLE_ADDRESS;

  if (!ORACLE_ADDRESS) {
    throw new Error("Set ORACLE_KEY (preferred) or ORACLE_ADDRESS in env");
  }

  console.log("Deployer:", await deployer.getAddress());
  console.log("Alice:", await alice.getAddress());
  console.log("Oracle address:", ORACLE_ADDRESS);

  // Deploy TestToken
  const Token = await ethers.getContractFactory("TestToken");
  const token = await Token.deploy();
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  console.log("TestToken:", tokenAddr);

  // Mint tokens for demo
  await (await token.mint(await alice.getAddress(), ethers.parseEther("1000"))).wait();
  console.log("Minted 1000 GAME to Alice");

  // Deploy Cards
  const Cards = await ethers.getContractFactory("Cards");
  const cards = await Cards.deploy("ipfs://QmYourBaseURI/{id}.json");
  await cards.waitForDeployment();
  const cardsAddr = await cards.getAddress();
  console.log("Cards:", cardsAddr);

  // Deploy Games (GameState)
  const GameState = await ethers.getContractFactory("GameState");
  const games = await GameState.deploy(1000, 1000, 1000);
  await games.waitForDeployment();
  const gamesAddr = await games.getAddress();
  console.log("Games:", gamesAddr);

  // Deploy Shop
  const Shop = await ethers.getContractFactory("Shop");
  const shop = await Shop.deploy(tokenAddr, cardsAddr, ORACLE_ADDRESS);
  await shop.waitForDeployment();
  const shopAddr = await shop.getAddress();
  console.log("Shop:", shopAddr);

  // Wire Cards roles
  await (await cards.setShop(shopAddr)).wait();
  await (await cards.setGames(gamesAddr)).wait();
  console.log("Cards wired: shop + games");

  // Mark tradeable / rarity flags (optional but useful)
  const tradeableIds = [0, 1, 2, 10, 11, 12, 13, 20, 21, 22];
  for (const id of tradeableIds) {
    await (await cards.setTradeable(id, true)).wait();
  }
  await (await cards.setRare(20, true)).wait();
  await (await cards.setRare(21, true)).wait();
  await (await cards.setRare(22, true)).wait();
  console.log("Cards metadata configured");

  // Wire Games
  await (await games.setCards(cardsAddr)).wait();
  await (await games.setOracle(ORACLE_ADDRESS)).wait();
  console.log("Games wired: cards + oracle");

  // Save deployment addresses for oracle + demos
  const out = {
    network: "coston2",
    token: tokenAddr,
    cards: cardsAddr,
    games: gamesAddr,
    shop: shopAddr,
    oracle: ORACLE_ADDRESS
  };

  const deploymentsDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(deploymentsDir, { recursive: true });
  fs.writeFileSync(path.join(deploymentsDir, "coston2.json"), JSON.stringify(out, null, 2));
  console.log("Wrote deployments/coston2.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
