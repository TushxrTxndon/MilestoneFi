// Deploys CampaignFactory and saves its address + ABIs to a file the frontend imports.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const factory = await hre.ethers.deployContract("CampaignFactory");
  await factory.waitForDeployment();
  const address = await factory.getAddress();

  const out = {
    factory: address,
    abi: {
      CampaignFactory: (await hre.artifacts.readArtifact("CampaignFactory")).abi,
      MilestoneCampaign: (await hre.artifacts.readArtifact("MilestoneCampaign")).abi,
    },
  };
  const file = path.join(__dirname, "..", "frontend", "src", "deployment.json");
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`CampaignFactory deployed to ${address}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
