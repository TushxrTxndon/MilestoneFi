// Fills the local chain with demo campaigns, one in each state.
// Run after deploy.js. It moves chain time forward, so only use it on the local Hardhat node.
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const ETH = (n) => ethers.parseEther(String(n));
const HOUR = 3600;
const DAY = 24 * HOUR;
const evidenceDir = path.join(__dirname, "..", "demo-evidence");

// Saves an evidence file to demo-evidence/ and returns its SHA-256 (same hash the browser computes).
function evidence(name, text) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const bytes = Buffer.from(text, "utf8");
  fs.writeFileSync(path.join(evidenceDir, name), bytes);
  return ethers.sha256(bytes);
}

async function main() {
  const deployment = require("../frontend/src/deployment.json");
  const [, creator, backerA, backerB, backerC] = await ethers.getSigners();
  const factory = await ethers.getContractAt("CampaignFactory", deployment.factory);

  // milestones: [[title, percent], ...]
  async function create(title, description, goal, duration, milestones, votingPeriod = DAY) {
    const titles = milestones.map((m) => m[0]);
    const percents = milestones.map((m) => m[1]);
    await (await factory.connect(creator).createCampaign(title, description, ETH(goal), duration, titles, percents, votingPeriod, 50)).wait();
    const all = await factory.getCampaigns();
    console.log(`  + ${title}`);
    return ethers.getContractAt("MilestoneCampaign", all[all.length - 1]);
  }

  // Submit evidence, have the given backers approve it, wait out the vote, then count it.
  async function approveMilestone(c, hash, voters) {
    await (await c.connect(creator).submitEvidence(hash)).wait();
    for (const v of voters) await (await c.connect(v).vote(true)).wait();
    await time.increase(DAY);
    await (await c.finalizeMilestone()).wait();
  }

  console.log("Seeding campaigns...");

  // 1. Missed its deadline -> Refundable, nothing paid out.
  const lib = await create("Library e-reader pilot",
    "Twenty e-readers preloaded with open textbooks for the department library.",
    8, HOUR, [["Devices bought and loaded", 50], ["Lending desk live", 50]]);
  await lib.connect(backerA).contribute({ value: ETH(2) });
  await lib.connect(backerB).contribute({ value: ETH(1.5) });
  await time.increase(2 * HOUR);
  await (await lib.finalizeFunding()).wait();

  // 2. Milestone 1 paid, milestone 2 rejected -> Refundable over what's left.
  const rain = await create("Hostel rainwater harvesting",
    "Rooftop rainwater collection and filtration for Hostel Block C.",
    5, 7 * DAY, [["Survey and tank design", 40], ["Installation", 60]]);
  await rain.connect(backerA).contribute({ value: ETH(2.5) });
  await rain.connect(backerB).contribute({ value: ETH(1.5) });
  await rain.connect(backerC).contribute({ value: ETH(1) });
  await approveMilestone(rain, evidence("rainwater-m1-survey.txt",
    "Hostel C rooftop survey\nCatchment area: 420 m2\nTank: 10,000 L\nSigned off by estate office.\n"), [backerA, backerB]);
  await (await rain.connect(creator).submitEvidence(evidence("rainwater-m2-install.txt", "Installation photos: TODO\n"))).wait();
  await (await rain.connect(backerA).vote(false)).wait();
  await (await rain.connect(backerB).vote(false)).wait();
  await (await rain.connect(backerC).vote(true)).wait();
  await time.increase(DAY);
  await (await rain.finalizeMilestone()).wait();

  // 3. Every milestone approved and paid -> Completed.
  const printer = await create("Makerspace 3D printer",
    "A shared resin printer for student projects.",
    2, 7 * DAY, [["Printer purchased", 60], ["Setup and safety training", 40]]);
  await printer.connect(backerA).contribute({ value: ETH(1.2) });
  await printer.connect(backerC).contribute({ value: ETH(0.8) });
  await approveMilestone(printer, evidence("printer-m1-invoice.txt",
    "Invoice #MS-2291\nResin printer x1, wash and cure station x1\nPaid in full.\n"), [backerA, backerC]);
  await approveMilestone(printer, evidence("printer-m2-training.txt",
    "Safety training attendance sheet\n31 students certified\n"), [backerA]);

  // 4. Milestone 1 paid, milestone 2 vote open right now -> Active.
  const map = await create("Open-source campus map",
    "An offline campus map app with wheelchair-friendly routes.",
    6, 10 * DAY, [["Design and building survey", 30], ["Beta app", 30], ["Public release", 40]]);
  await map.connect(backerA).contribute({ value: ETH(3) });
  await map.connect(backerB).contribute({ value: ETH(2) });
  await map.connect(backerC).contribute({ value: ETH(1) });
  await approveMilestone(map, evidence("campus-map-m1-design.txt",
    "Campus map v0.1 design document\n- 48 buildings surveyed\n- Step-free routes mapped for blocks A-F\n"), [backerA, backerB]);
  await (await map.connect(creator).submitEvidence(evidence("campus-map-m2-beta.txt",
    "Campus map beta release notes\nAndroid APK build 0.4.2\nOffline tiles: 18 MB\n"))).wait();
  await (await map.connect(backerC).vote(true)).wait();

  // 5. Fresh campaign for the live demo, with a short 10-minute vote. Created last so its clock is fresh.
  await create("Robotics club competition kit",
    "Motors, sensors and a spare controller so the robotics club can enter the national contest.",
    3, 14 * DAY, [["Motors and sensors bought", 30], ["Robot assembled", 30], ["Competition entry", 40]], 10 * 60);

  console.log("Done. Evidence files are in demo-evidence/");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
