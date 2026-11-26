# Test results

Run: `npx hardhat test` on 2026-11-26, Hardhat 2.29, Solidity 0.8.24, OpenZeppelin 5.

Covers invalid campaign input, exact-goal funding, a missed deadline, non-contributor and duplicate votes, quorum failure, a tie, duplicate payouts and refunds, deadline edges (one second before vs. exactly at the deadline, and at the vote close), the rounding remainder, and a reentrancy attack on refunds.

```
  MilestoneFi
    Campaign creation
      ✔ deploys a campaign and registers it
      ✔ emits CampaignCreated
      ✔ rejects percents not adding up to 100
      ✔ rejects a zero percent
      ✔ rejects no milestones
      ✔ rejects more than 10 milestones
      ✔ rejects titles and percents of different length
      ✔ rejects an untitled milestone
      ✔ rejects zero goal
      ✔ rejects zero duration
      ✔ rejects empty title
      ✔ rejects zero voting period
      ✔ rejects zero quorum
      ✔ rejects quorum above 100%
    Fundraising
      ✔ accepts contributions and becomes Active at exactly the goal
      ✔ rejects a deposit that would push the total above the goal
      ✔ rejects zero contributions
      ✔ rejects contributions once Active
      ✔ accepts a deposit one second before the deadline but not at it
      ✔ cannot finalize funding before the deadline
      ✔ becomes Refundable when the deadline is missed, and refunds in full
    Evidence and voting
      ✔ only the creator can submit evidence
      ✔ cannot submit evidence while still fundraising
      ✔ rejects an empty hash and a second submission during a vote
      ✔ stores the hash and opens a voting window
      ✔ weights votes by contribution
      ✔ blocks non-contributors and duplicate votes
      ✔ blocks voting before evidence and after the window
      ✔ cannot finalize while the window is open
    Payouts
      ✔ releases each tranche and completes the campaign
      ✔ gives the last milestone the rounding remainder
      ✔ cannot finalize the same milestone twice
      ✔ rejects with no quorum even if every vote is yes
      ✔ passes at exactly the quorum
      ✔ rejects on a tie
    Refunds after a rejected milestone
      ✔ halts payouts and keeps the remaining 7 ETH for refunds
      ✔ refunds proportionally regardless of claim order
      ✔ blocks duplicate refunds and non-contributors
      ✔ blocks a reentrant refund claim
      ✔ cannot claim refunds while the campaign is healthy


  40 passing
```
