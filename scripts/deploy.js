// Deploys CampaignFactory and writes its address + ABIs where the frontend reads them.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const factory = await hre.ethers.deployContract("CampaignFactory");
  await factory.waitForDeployment();
  const address = await factory.getAddress();
  const { chainId } = await hre.ethers.provider.getNetwork();

  const out = {
    chainId: Number(chainId),
    factory: address,
    deployBlock: await hre.ethers.provider.getBlockNumber(),
    abi: {
      CampaignFactory: (await hre.artifacts.readArtifact("CampaignFactory")).abi,
      MilestoneCampaign: (await hre.artifacts.readArtifact("MilestoneCampaign")).abi,
    },
  };
  const file = path.join(__dirname, "..", "frontend", "src", "deployment.json");
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`CampaignFactory deployed to ${address} (chain ${chainId})`);
  console.log(`Wrote ${path.relative(process.cwd(), file)}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
