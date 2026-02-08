import { ethers } from "hardhat";

async function main() {
  const Cards = await ethers.getContractFactory("Cards");

  const cards = await Cards.deploy(
    "ipfs://QmYourBaseURI/{id}.json"
  );

  await cards.waitForDeployment();

  console.log("Cards deployed to:", await cards.getAddress());
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});