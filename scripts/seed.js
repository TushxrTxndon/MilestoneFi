// Seeds the local chain with campaigns in every interesting state for the demo.
// Run after deploy.js. Uses time travel, so only run it against a local Hardhat node.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const ETH = (n) => ethers.parseEther(String(n));
const HOUR = 3600;
const DAY = 24 * HOUR;
const evidenceDir = path.join(__dirname, "..", "demo-evidence");

// Writes an evidence file and returns its SHA-256, exactly as the browser computes it.
function evidence(name, text) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const bytes = Buffer.from(text, "utf8");
  fs.writeFileSync(path.join(evidenceDir, name), bytes);
  return ethers.sha256(bytes);
}

async function main() {
  const deployment = require("../frontend/src/deployment.json");
  if (!deployment.factory) throw new Error("Run `npm run deploy` first");
  const [, creator, b1, b2, b3, b4] = await ethers.getSigners();
  const factory = await ethers.getContractAt("CampaignFactory", deployment.factory);

  // milestones: [title, percent, due N days after the fundraising deadline]
  async function create(signer, title, description, target, duration, milestones, votingPeriod = DAY, quorum = 5000) {
    const inputs = milestones.map(([t, pct, days]) => ({ title: t, bps: pct * 100, dueAfter: Math.round(days * DAY) }));
    const tx = await factory.connect(signer).createCampaign(title, description, ETH(target), duration, inputs, votingPeriod, quorum);
    const rc = await tx.wait();
    const ev = rc.logs.map((l) => factory.interface.parseLog(l)).find((e) => e?.name === "CampaignCreated");
    console.log(`  + ${title} -> ${ev.args.campaign}`);
    return ethers.getContractAt("MilestoneCampaign", ev.args.campaign);
  }
  const post = async (c, who, text) => (await c.connect(who).post(text)).wait();
  async function approveCurrent(c, hash, note, voters) {
    await (await c.connect(creator).submitEvidence(hash, note)).wait();
    for (const v of voters) await (await c.connect(v).vote(true)).wait();
    await time.increase(DAY);
    await (await c.finalizeMilestone()).wait();
  }

  console.log("Seeding campaigns...");

  // 0. Funded, first milestone overdue and the creator has gone quiet.
  const solar = await create(creator, "Solar charging benches",
    "Two benches outside the library with solar panels and USB-C ports for charging phones and laptops.",
    1.5, 2 * HOUR, [["Benches built and installed", 50, 1], ["Panels wired and certified", 50, 4]]);
  await solar.connect(b2).contribute({ value: ETH(1) });
  await solar.connect(b4).contribute({ value: ETH(0.5) });
  await post(solar, creator, "Fully funded, thank you! Bench frames are ordered from the campus workshop.");

  // 1. Missed its deadline -> Refundable, nothing released.
  const lib = await create(creator, "Library e-reader pilot",
    "Twenty e-readers preloaded with open textbooks for the department library, lent out like books.",
    8, HOUR, [["Devices bought and loaded", 50, 7], ["Lending desk live", 50, 21]]);
  await lib.connect(b1).contribute({ value: ETH(2) });
  await lib.connect(b2).contribute({ value: ETH(1.5) });
  await time.increase(2 * HOUR);
  await (await lib.finalizeFunding()).wait();

  // 2. First tranche paid, second rejected by backers -> Refundable over the remaining escrow.
  const rain = await create(creator, "Hostel rainwater harvesting",
    "Rooftop collection and filtration for Hostel Block C. Stage one: survey and design. Stage two: installation.",
    5, 7 * DAY, [["Survey and tank design", 40, 5], ["Installation", 60, 20]]);
  await rain.connect(b1).contribute({ value: ETH(2.5) });
  await rain.connect(b2).contribute({ value: ETH(1.5) });
  await rain.connect(b3).contribute({ value: ETH(1) });
  await approveCurrent(rain, evidence("rainwater-m1-survey.txt",
    "Hostel C rooftop survey\nCatchment area: 420 m2\nTank: 10,000 L\nSigned off by estate office.\n"),
    "Site survey and tank design", [b1, b2]);
  await post(rain, creator, "Survey approved. Installation crew booked for next week.");
  await (await rain.connect(creator).submitEvidence(
    evidence("rainwater-m2-install.txt", "Installation photos: TODO\n"), "Installation complete")).wait();
  await post(rain, b1, "The installation evidence is a text file that says 'photos: TODO'. Voting no until we see the real install.");
  await (await rain.connect(b1).vote(false)).wait();
  await (await rain.connect(b2).vote(false)).wait();
  await (await rain.connect(b3).vote(true)).wait();
  await time.increase(DAY);
  await (await rain.finalizeMilestone()).wait();

  // 3. Every milestone approved and paid -> Completed.
  const printer = await create(creator, "Makerspace 3D printer",
    "A shared resin printer for student projects. Stage one: purchase. Stage two: setup and safety training.",
    2, 7 * DAY, [["Printer purchased", 60, 3], ["Setup and safety training", 40, 10]]);
  await printer.connect(b1).contribute({ value: ETH(1.2) });
  await printer.connect(b3).contribute({ value: ETH(0.8) });
  await approveCurrent(printer, evidence("printer-m1-invoice.txt",
    "Invoice #MS-2291\nResin printer x1, wash and cure station x1\nPaid in full.\n"), "Printer purchased", [b1, b3]);
  await approveCurrent(printer, evidence("printer-m2-training.txt",
    "Safety training attendance sheet\n31 students certified\n"), "Setup done, 31 students trained", [b1]);

  // 4. Fully funded, milestone 1 paid, milestone 2 vote open right now.
  const map = await create(creator, "Open-source campus map",
    "An accessible, offline-first campus map app with wheelchair routes and live lab-room availability.",
    6, 10 * DAY, [["Design and building survey", 30, 5], ["Beta app", 30, 15], ["Public 1.0 release", 40, 30]]);
  await map.connect(b1).contribute({ value: ETH(3) });
  await map.connect(b2).contribute({ value: ETH(2) });
  await map.connect(b3).contribute({ value: ETH(1) });
  await approveCurrent(map, evidence("campus-map-m1-design.txt",
    "Campus map v0.1 design document\n- 48 buildings surveyed\n- Step-free routes mapped for blocks A-F\n"),
    "Design document and building survey", [b1, b2]);
  await post(map, creator, "Beta is out to backers. Please try the wheelchair routes around blocks A-F and report anything wrong.");
  await post(map, b2, "Tested offline on two phones. Routing works, a couple of lift entrances are missing on block D.");
  await (await map.connect(creator).submitEvidence(evidence("campus-map-m2-beta.txt",
    "Campus map beta release notes\nAndroid APK build 0.4.2\nOffline tiles: 18 MB\n"), "Beta app released")).wait();
  await (await map.connect(b3).vote(true)).wait();

  // 5. Still fundraising (created after all time travel so its clock is fresh).
  const air = await create(creator, "Air-quality sensor network",
    "Twelve low-cost PM2.5 sensors across campus, publishing open data every five minutes.",
    4, 30 * DAY, [["Sensor prototype", 25, 10], ["Twelve sensors deployed", 25, 30], ["Open data dashboard", 50, 45]]);
  await air.connect(b2).contribute({ value: ETH(0.8) });
  await air.connect(b4).contribute({ value: ETH(0.4) });
  await air.connect(b3).contribute({ value: ETH(0.3) });
  await air.connect(b3).withdrawContribution(); // changed their mind while fundraising was open

  // 6. Fresh campaign by a different creator, short voting window for a live demo.
  await create(b4, "Robotics club competition kit",
    "Motors, sensors and a spare controller so the robotics club can enter the national contest.",
    3, 14 * DAY, [["Motors and sensors bought", 30, 3], ["Robot assembled", 30, 10], ["Competition entry", 40, 20]], 10 * 60, 5000);

  // Checkpoint the seeded chain so the UI's "Reset demo" button can return here.
  deployment.seedSnapshot = await ethers.provider.send("evm_snapshot", []);
  deployment.seededAt = Date.now();
  fs.writeFileSync(path.join(__dirname, "..", "frontend", "src", "deployment.json"), JSON.stringify(deployment, null, 2));

  console.log(`Evidence files written to ${path.relative(process.cwd(), evidenceDir)}/`);
  console.log(`Saved checkpoint ${deployment.seedSnapshot} for "Reset demo".`);
  console.log("Done.");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
