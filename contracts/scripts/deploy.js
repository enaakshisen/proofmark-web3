const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const net = await hre.ethers.provider.getNetwork();
  console.log(`Deploying with ${deployer.address} on chainId ${net.chainId}...`);

  const verifier = await hre.ethers.deployContract("Verifier");
  await verifier.waitForDeployment();
  const address = await verifier.getAddress();

  console.log("\nVerifier deployed to:", address);
  if (net.chainId === 11155111n) {
    console.log("Etherscan:", `https://sepolia.etherscan.io/address/${address}`);
    console.log("\nVerify source with:");
    console.log(`  npm run verify:sepolia -- ${address}`);
  }
  console.log("\nPut this in frontend/.env :");
  console.log(`VITE_CONTRACT_ADDRESS=${address}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });