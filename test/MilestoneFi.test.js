const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const ETH = (n) => ethers.parseEther(String(n));
const DAY = 24 * 60 * 60;
const HASH = ethers.sha256(ethers.toUtf8Bytes("milestone evidence v1"));

const State = { Fundraising: 0n, Active: 1n, Completed: 2n, Refundable: 3n };
const Status = { Pending: 0n, Voting: 1n, Approved: 2n, Rejected: 3n };

describe("MilestoneFi", function () {
  async function deployFactory() {
    const [creator, alice, bob, carol, outsider] = await ethers.getSigners();
    const factory = await ethers.deployContract("CampaignFactory");
    return { factory, creator, alice, bob, carol, outsider };
  }

  // Creates a campaign with sensible defaults; pass overrides to change any setting.
  async function create(factory, signer, overrides = {}) {
    const p = {
      title: "Solar kit for village school",
      description: "Three-stage build",
      goal: ETH(10),
      duration: 7 * DAY,
      percents: [30, 30, 40],
      votingPeriod: DAY,
      quorum: 50,
      ...overrides,
    };
    const titles = p.titles ?? p.percents.map((_, i) => `Milestone ${i + 1}`);
    await factory.connect(signer).createCampaign(
      p.title, p.description, p.goal, p.duration, titles, p.percents, p.votingPeriod, p.quorum
    );
    const all = await factory.getCampaigns();
    return ethers.getContractAt("MilestoneCampaign", all[all.length - 1]);
  }

  // alice 5, bob 3, carol 2 => 10 ETH goal reached
  async function fundedCampaign() {
    const ctx = await deployFactory();
    const campaign = await create(ctx.factory, ctx.creator);
    await campaign.connect(ctx.alice).contribute({ value: ETH(5) });
    await campaign.connect(ctx.bob).contribute({ value: ETH(3) });
    await campaign.connect(ctx.carol).contribute({ value: ETH(2) });
    return { ...ctx, campaign };
  }

  async function passMilestone(c, { creator, alice, bob }) {
    await c.connect(creator).submitEvidence(HASH);
    await c.connect(alice).vote(true);
    await c.connect(bob).vote(true);
    await time.increase(DAY);
    return c.finalizeMilestone();
  }

  describe("Campaign creation", function () {
    it("deploys a campaign and registers it", async function () {
      const { factory, creator } = await loadFixture(deployFactory);
      const c = await create(factory, creator);
      expect(await factory.getCampaigns()).to.deep.equal([await c.getAddress()]);
      expect(await c.creator()).to.equal(creator.address);
      expect(await c.state()).to.equal(State.Fundraising);
      expect((await c.getMilestones()).length).to.equal(3);
    });

    it("emits CampaignCreated", async function () {
      const { factory, creator } = await loadFixture(deployFactory);
      await expect(factory.createCampaign("T", "", ETH(1), DAY, ["Only"], [100], DAY, 50))
        .to.emit(factory, "CampaignCreated");
    });

    const invalid = [
      ["percents not adding up to 100", { percents: [30, 30, 30] }, "Milestone percents must add up to 100"],
      ["a zero percent", { percents: [0, 100] }, "Milestone percent must be > 0"],
      ["no milestones", { percents: [] }, "Need 1-10 milestones"],
      ["more than 10 milestones", { percents: Array(11).fill(9) }, "Need 1-10 milestones"],
      ["titles and percents of different length", { titles: ["A"], percents: [50, 50] }, "Titles and percents differ in length"],
      ["an untitled milestone", { titles: [""], percents: [100] }, "Milestone title required"],
      ["zero goal", { goal: 0 }, "Goal must be > 0"],
      ["zero duration", { duration: 0 }, "Duration must be > 0"],
      ["empty title", { title: "" }, "Title required"],
      ["zero voting period", { votingPeriod: 0 }, "Voting period must be > 0"],
      ["zero quorum", { quorum: 0 }, "Quorum must be 1-100"],
      ["quorum above 100%", { quorum: 101 }, "Quorum must be 1-100"],
    ];
    for (const [name, overrides, reason] of invalid) {
      it(`rejects ${name}`, async function () {
        const { factory, creator } = await loadFixture(deployFactory);
        await expect(create(factory, creator, overrides)).to.be.revertedWith(reason);
      });
    }
  });

  describe("Fundraising", function () {
    it("accepts contributions and becomes Active at exactly the goal", async function () {
      const { factory, creator, alice, bob } = await loadFixture(deployFactory);
      const c = await create(factory, creator);
      await expect(c.connect(alice).contribute({ value: ETH(6) }))
        .to.emit(c, "Contributed").withArgs(alice.address, ETH(6));
      expect(await c.state()).to.equal(State.Fundraising);
      await expect(c.connect(bob).contribute({ value: ETH(4) })).to.emit(c, "FundingSucceeded").withArgs(ETH(10));
      expect(await c.state()).to.equal(State.Active);
    });

    it("rejects a deposit that would push the total above the goal", async function () {
      const { factory, creator, alice } = await loadFixture(deployFactory);
      const c = await create(factory, creator);
      await c.connect(alice).contribute({ value: ETH(9) });
      await expect(c.connect(alice).contribute({ value: ETH(2) })).to.be.revertedWith("Contribution exceeds goal");
    });

    it("rejects zero contributions", async function () {
      const { factory, creator, alice } = await loadFixture(deployFactory);
      const c = await create(factory, creator);
      await expect(c.connect(alice).contribute({ value: 0 })).to.be.revertedWith("Contribution must be > 0");
    });

    it("rejects contributions once Active", async function () {
      const { campaign, alice } = await loadFixture(fundedCampaign);
      await expect(campaign.connect(alice).contribute({ value: 1 })).to.be.revertedWith("Wrong campaign state");
    });

    it("accepts a deposit one second before the deadline but not at it", async function () {
      const { factory, creator, alice, bob } = await loadFixture(deployFactory);
      const c = await create(factory, creator);
      const deadline = await c.deadline();
      await time.setNextBlockTimestamp(deadline - 1n);
      await c.connect(alice).contribute({ value: ETH(1) });
      await time.setNextBlockTimestamp(deadline);
      await expect(c.connect(bob).contribute({ value: ETH(1) })).to.be.revertedWith("Fundraising deadline passed");
    });

    it("cannot finalize funding before the deadline", async function () {
      const { factory, creator } = await loadFixture(deployFactory);
      const c = await create(factory, creator);
      await expect(c.finalizeFunding()).to.be.revertedWith("Deadline not reached");
    });

    it("becomes Refundable when the deadline is missed, and refunds in full", async function () {
      const { factory, creator, alice, bob } = await loadFixture(deployFactory);
      const c = await create(factory, creator);
      await c.connect(alice).contribute({ value: ETH(3) });
      await c.connect(bob).contribute({ value: ETH(1) });
      await time.increaseTo(await c.deadline());
      await expect(c.finalizeFunding()).to.emit(c, "RefundsEnabled").withArgs(ETH(4));
      expect(await c.state()).to.equal(State.Refundable);

      await expect(c.connect(alice).claimRefund()).to.changeEtherBalances([alice, c], [ETH(3), -ETH(3)]);
      await expect(c.connect(bob).claimRefund()).to.changeEtherBalances([bob, c], [ETH(1), -ETH(1)]);
    });
  });

  describe("Evidence and voting", function () {
    it("only the creator can submit evidence", async function () {
      const { campaign, alice } = await loadFixture(fundedCampaign);
      await expect(campaign.connect(alice).submitEvidence(HASH)).to.be.revertedWith("Only creator");
    });

    it("cannot submit evidence while still fundraising", async function () {
      const { factory, creator } = await loadFixture(deployFactory);
      const c = await create(factory, creator);
      await expect(c.submitEvidence(HASH)).to.be.revertedWith("Wrong campaign state");
    });

    it("rejects an empty hash and a second submission during a vote", async function () {
      const { campaign, creator } = await loadFixture(fundedCampaign);
      await expect(campaign.connect(creator).submitEvidence(ethers.ZeroHash)).to.be.revertedWith("Empty evidence hash");
      await campaign.connect(creator).submitEvidence(HASH);
      await expect(campaign.connect(creator).submitEvidence(HASH)).to.be.revertedWith("Milestone not pending");
    });

    it("stores the hash and opens a voting window", async function () {
      const { campaign, creator } = await loadFixture(fundedCampaign);
      await expect(campaign.connect(creator).submitEvidence(HASH)).to.emit(campaign, "EvidenceSubmitted").withArgs(0, HASH);
      const [m] = await campaign.getMilestones();
      expect(m.evidenceHash).to.equal(HASH);
      expect(m.status).to.equal(Status.Voting);
      expect(m.votingEnds).to.equal(BigInt(await time.latest()) + BigInt(DAY));
    });

    it("weights votes by contribution", async function () {
      const { campaign, creator, alice, bob } = await loadFixture(fundedCampaign);
      await campaign.connect(creator).submitEvidence(HASH);
      await expect(campaign.connect(alice).vote(true)).to.emit(campaign, "Voted").withArgs(0, alice.address, true, ETH(5));
      await campaign.connect(bob).vote(false);
      const [m] = await campaign.getMilestones();
      expect(m.yesVotes).to.equal(ETH(5));
      expect(m.noVotes).to.equal(ETH(3));
    });

    it("blocks non-contributors and duplicate votes", async function () {
      const { campaign, creator, alice, outsider } = await loadFixture(fundedCampaign);
      await campaign.connect(creator).submitEvidence(HASH);
      await expect(campaign.connect(outsider).vote(true)).to.be.revertedWith("Only contributors can vote");
      await campaign.connect(alice).vote(true);
      await expect(campaign.connect(alice).vote(false)).to.be.revertedWith("Already voted");
    });

    it("blocks voting before evidence and after the window", async function () {
      const { campaign, creator, alice } = await loadFixture(fundedCampaign);
      await expect(campaign.connect(alice).vote(true)).to.be.revertedWith("No vote open");
      await campaign.connect(creator).submitEvidence(HASH);
      const [m] = await campaign.getMilestones();
      await time.setNextBlockTimestamp(m.votingEnds);
      await expect(campaign.connect(alice).vote(true)).to.be.revertedWith("Voting window closed");
    });

    it("cannot finalize while the window is open", async function () {
      const { campaign, creator } = await loadFixture(fundedCampaign);
      await campaign.connect(creator).submitEvidence(HASH);
      await expect(campaign.finalizeMilestone()).to.be.revertedWith("Voting still open");
    });
  });

  describe("Payouts", function () {
    it("releases each tranche and completes the campaign", async function () {
      const ctx = await loadFixture(fundedCampaign);
      const { campaign: c, creator, outsider } = ctx;

      await c.connect(creator).submitEvidence(HASH);
      await c.connect(ctx.alice).vote(true);
      await time.increase(DAY);
      // anyone (even a non-contributor) can count the votes
      await expect(c.connect(outsider).finalizeMilestone()).to.changeEtherBalances([creator, c], [ETH(3), -ETH(3)]);
      expect(await c.currentMilestone()).to.equal(1n);

      await expect(passMilestone(c, ctx)).to.changeEtherBalance(creator, ETH(3));
      await expect(passMilestone(c, ctx)).to.emit(c, "MilestoneFinalized").withArgs(2, true, ETH(4));

      expect(await c.state()).to.equal(State.Completed);
      expect(await c.totalReleased()).to.equal(ETH(10));
      expect(await ethers.provider.getBalance(c)).to.equal(0n);
    });

    it("gives the last milestone the rounding remainder", async function () {
      const { factory, creator, alice } = await loadFixture(deployFactory);
      const goal = 1001n; // wei, chosen so 33% does not divide evenly
      const c = await create(factory, creator, { goal, percents: [33, 33, 34] });
      await c.connect(alice).contribute({ value: goal });
      const payouts = [];
      for (let i = 0; i < 3; i++) {
        await c.connect(creator).submitEvidence(HASH);
        await c.connect(alice).vote(true);
        await time.increase(DAY);
        const before = await ethers.provider.getBalance(c);
        await c.finalizeMilestone();
        payouts.push(before - (await ethers.provider.getBalance(c)));
      }
      expect(payouts).to.deep.equal([330n, 330n, 341n]);
      expect(await ethers.provider.getBalance(c)).to.equal(0n);
    });

    it("cannot finalize the same milestone twice", async function () {
      const ctx = await loadFixture(fundedCampaign);
      await passMilestone(ctx.campaign, ctx);
      await expect(ctx.campaign.finalizeMilestone()).to.be.revertedWith("No vote open");
    });

    it("rejects with no quorum even if every vote is yes", async function () {
      const { campaign, creator, carol } = await loadFixture(fundedCampaign);
      await campaign.connect(creator).submitEvidence(HASH);
      await campaign.connect(carol).vote(true); // 2 of 10 ETH < 50% quorum
      await time.increase(DAY);
      await expect(campaign.finalizeMilestone()).to.emit(campaign, "MilestoneFinalized").withArgs(0, false, 0);
      expect(await campaign.state()).to.equal(State.Refundable);
    });

    it("passes at exactly the quorum", async function () {
      const { campaign, creator, alice } = await loadFixture(fundedCampaign);
      await campaign.connect(creator).submitEvidence(HASH);
      await campaign.connect(alice).vote(true); // 5 of 10 ETH == 50%
      await time.increase(DAY);
      await expect(campaign.finalizeMilestone()).to.emit(campaign, "MilestoneFinalized").withArgs(0, true, ETH(3));
    });

    it("rejects on a tie", async function () {
      const { factory, creator, alice, bob } = await loadFixture(deployFactory);
      const c = await create(factory, creator, { goal: ETH(2) });
      await c.connect(alice).contribute({ value: ETH(1) });
      await c.connect(bob).contribute({ value: ETH(1) });
      await c.connect(creator).submitEvidence(HASH);
      await c.connect(alice).vote(true);
      await c.connect(bob).vote(false);
      await time.increase(DAY);
      await c.finalizeMilestone();
      expect(await c.state()).to.equal(State.Refundable);
    });
  });

  describe("Refunds after a rejected milestone", function () {
    async function rejectedAfterOnePayout() {
      const ctx = await fundedCampaign();
      await passMilestone(ctx.campaign, ctx); // 3 ETH released
      await ctx.campaign.connect(ctx.creator).submitEvidence(HASH);
      await ctx.campaign.connect(ctx.alice).vote(false);
      await ctx.campaign.connect(ctx.bob).vote(true);
      await time.increase(DAY);
      await ctx.campaign.finalizeMilestone();
      return ctx;
    }

    it("halts payouts and keeps the remaining 7 ETH for refunds", async function () {
      const { campaign, creator } = await loadFixture(rejectedAfterOnePayout);
      expect(await campaign.state()).to.equal(State.Refundable);
      expect(await campaign.refundPool()).to.equal(ETH(7));
      await expect(campaign.connect(creator).submitEvidence(HASH)).to.be.revertedWith("Wrong campaign state");
      await expect(campaign.finalizeMilestone()).to.be.revertedWith("Wrong campaign state");
    });

    it("refunds proportionally regardless of claim order", async function () {
      const { campaign, alice, bob, carol } = await loadFixture(rejectedAfterOnePayout);
      // 7 ETH pool split 50/30/20
      await expect(campaign.connect(carol).claimRefund()).to.changeEtherBalance(carol, ETH(1.4));
      await expect(campaign.connect(alice).claimRefund()).to.changeEtherBalance(alice, ETH(3.5));
      await expect(campaign.connect(bob).claimRefund()).to.changeEtherBalance(bob, ETH(2.1));
    });

    it("blocks duplicate refunds and non-contributors", async function () {
      const { campaign, alice, outsider } = await loadFixture(rejectedAfterOnePayout);
      await campaign.connect(alice).claimRefund();
      await expect(campaign.connect(alice).claimRefund()).to.be.revertedWith("Nothing to refund");
      await expect(campaign.connect(outsider).claimRefund()).to.be.revertedWith("Nothing to refund");
    });

    it("blocks a reentrant refund claim", async function () {
      const { factory, creator, alice } = await loadFixture(deployFactory);
      const c = await create(factory, creator, { duration: DAY });
      const attacker = await ethers.deployContract("ReentrantBacker", [await c.getAddress()]);
      await attacker.fund({ value: ETH(3) });
      await c.connect(alice).contribute({ value: ETH(1) });
      await time.increase(DAY);
      await c.finalizeFunding();

      await expect(attacker.attack()).to.changeEtherBalance(attacker, ETH(3));
      expect(await attacker.reentryAttempts()).to.equal(1n);
      expect(await attacker.reentrySucceeded()).to.equal(false);
      expect(await ethers.provider.getBalance(c)).to.equal(ETH(1)); // alice's refund is untouched
    });

    it("cannot claim refunds while the campaign is healthy", async function () {
      const { campaign, alice } = await loadFixture(fundedCampaign);
      await expect(campaign.connect(alice).claimRefund()).to.be.revertedWith("Wrong campaign state");
    });
  });
});
