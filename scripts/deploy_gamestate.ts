import { ethers } from "hardhat";

async function main() {
  const GameState = await ethers.getContractFactory("GameState");

  // Initial A, B, C values
  const initialA = 1000;
  const initialB = 1000;
  const initialC = 1000;

  const gameState = await GameState.deploy(
    initialA,
    initialB,
    initialC
  );

  // ethers v6 deployment wait
  await gameState.waitForDeployment();

  console.log("GameState deployed to:", await gameState.getAddress());
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});