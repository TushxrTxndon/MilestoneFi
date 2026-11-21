# Test results

Run: `npx hardhat test` on 2026-11-21, Hardhat 2.29, Solidity 0.8.24, OpenZeppelin 5.

Covers every failure case listed in the synopsis: invalid campaign input, exact-target funding, missed deadline, non-contributor and duplicate votes, quorum failure, duplicate payouts and refunds, and deadline edges (one second before vs. exactly at the deadline, and at the vote close), plus a reentrancy attack on refunds, milestone titles and due dates, pledge withdrawal, and the backer-only discussion feed.

```
  MilestoneFi
    Campaign creation
      ✔ deploys a campaign and registers it (426ms)
      ✔ emits CampaignCreated
      ✔ rejects shares not summing to 10000
      ✔ rejects a zero share
      ✔ rejects no milestones
      ✔ rejects more than 10 milestones
      ✔ rejects zero target
      ✔ rejects zero duration
      ✔ rejects empty title
      ✔ rejects zero voting period
      ✔ rejects zero quorum
      ✔ rejects quorum above 100%
      ✔ rejects an untitled milestone
      ✔ rejects due dates out of order
      ✔ rejects a zero due offset
    Fundraising
      ✔ accepts contributions and becomes Active at exactly the target
      ✔ rejects a deposit that would push the total above the target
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
      ✔ halts payouts and snapshots the remaining escrow
      ✔ refunds proportionally regardless of claim order
      ✔ blocks duplicate refunds and non-contributors
      ✔ keeps rounding dust in the contract and reports it
      ✔ blocks a reentrant refund claim
      ✔ cannot claim refunds while the campaign is healthy
    Milestone details
      ✔ stores titles and due dates relative to the deadline
    Withdrawing a pledge
      ✔ returns the whole pledge while fundraising is open
      ✔ lists a returning backer only once
      ✔ is blocked once the campaign is funded or the deadline passes
    Updates and discussion
      ✔ lets the creator and backers post, tagged by role and milestone
      ✔ rejects outsiders, empty posts and posts over 500 bytes
  48 passing (985ms)
```
