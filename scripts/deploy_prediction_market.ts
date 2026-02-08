import { ethers } from "hardhat";

async function main() {
  // 🔁 REPLACE THESE WITH REAL ADDRESSES
  const PAYMENT_TOKEN = "0x9316b1de7137eAF64c62A2Ba1f43fCD9C514767d";
  const GAMESTATE = "0x7e8a759c5C5BC540385CAA4c3AE728374e2eE699";

  console.log("Deploying PredictionMarket...");
  console.log("Payment token:", PAYMENT_TOKEN);
  console.log("GameState:", GAMESTATE);

  const PredictionMarket = await ethers.getContractFactory("PredictionMarket");

  const market = await PredictionMarket.deploy(
    PAYMENT_TOKEN,
    GAMESTATE
  );

  await market.waitForDeployment();

  const address = await market.getAddress();
  console.log("PredictionMarket deployed to:", address);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});