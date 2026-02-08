import { ethers } from "hardhat";

async function main() {
  const Shop = await ethers.getContractFactory("Shop");

  // 🔁 REPLACE THESE
  const PAYMENT_TOKEN = "0xeffAe18418B913779a2E5CaAFABDfF628C6Bd46f";
  const CARDS_ADDRESS = "0xAc72E819800F61d99bcECea3ca8379D6e1dceb9f";
  const ORACLE_ADDRESS = "0x3203A5d3a362B199820d4CB396279F59dBF3E2C8";

  const shop = await Shop.deploy(
    PAYMENT_TOKEN,
    CARDS_ADDRESS,
    ORACLE_ADDRESS
  );

  await shop.waitForDeployment();

  console.log("Shop deployed to:", await shop.getAddress());
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});