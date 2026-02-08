import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

async function main() {
  console.log("🎲 STARTING MARKET SIMULATION 🎲");
  console.log("------------------------------------------------");

  // 1. SETUP ACCOUNTS
  const [deployer, alice, bob, oracle] = await ethers.getSigners();
  console.log(`Oracle: ${oracle.address}`);
  console.log(`Alice:  ${alice.address} (The Optimist)`);
  console.log(`Bob:    ${bob.address}   (The Skeptic)`);

  // 2. DEPLOY CONTRACT
  const MarketFactory = await ethers.getContractFactory("PlasmaXPLMarket");
  const market = await MarketFactory.deploy(oracle.address);
  await market.waitForDeployment();
  const marketAddress = await market.getAddress();
  console.log(`\n✅ Market Contract Deployed at: ${marketAddress}`);

  // 3. CREATE A MARKET (Condition: Will 'A' increase by at least 10?)
  // Params: Variable "A", isDelta=true, target=10, Op=GTE (0), duration=1 hour, currentVal=50
  console.log("\n📊 Oracle creates market: 'Will A increase by >= 10?'");
  const txCreate = await market.connect(oracle).createMarket("A", true, 10, 0, 3600, 50);
  await txCreate.wait();
  const marketId = 0; // First market is ID 0

  // 4. PLACING BETS
  const betAmount = ethers.parseEther("10.0"); // 10 XPL

  console.log("\n💰 Alice bets 10 XPL on YES...");
  await market.connect(alice).placeBet(marketId, true, { value: betAmount });

  console.log("💰 Bob bets 10 XPL on NO...");
  await market.connect(bob).placeBet(marketId, false, { value: betAmount });

  // Check Pool Status
  const m = await market.markets(marketId);
  console.log(`   [Pool Status] YES: ${ethers.formatEther(m.totalYes)} | NO: ${ethers.formatEther(m.totalNo)}`);

  // 5. TIME TRAVEL & GAMEPLAY
  console.log("\n⏳ Simulating 1 hour passing...");
  await time.increase(3601);

  // 6. RESOLVE MARKET
  // Scenario: 'A' jumped from 50 to 65. (Delta = 15).
  // Target was 10. Since 15 >= 10, YES wins.
  const finalValue = 65;
  console.log(`🏁 Game Ends! Final Value of A is ${finalValue} (Delta = +15)`);
  
  await market.connect(oracle).resolveMarket(marketId, finalValue);
  const mFinal = await market.markets(marketId);
  console.log(`   [Result] Winner is YES? ${mFinal.winnerIsYes}`);

  // 7. CLAIM WINNINGS
  const aliceBalanceBefore = await ethers.provider.getBalance(alice.address);
  
  console.log("\n🏆 Alice claims winnings...");
  await market.connect(alice).claimWinnings(marketId);
  
  const aliceBalanceAfter = await ethers.provider.getBalance(alice.address);
  const profit = aliceBalanceAfter - aliceBalanceBefore;

  console.log("------------------------------------------------");
  console.log(`🎉 Alice's Payout: +${ethers.formatEther(profit)} XPL`);
  console.log(`   (She got her 10 back + Bob's 10)`);
  console.log("------------------------------------------------");
  console.log("✅ DEMO COMPLETE");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});