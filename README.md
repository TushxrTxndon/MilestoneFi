# MilestoneFi

Decentralized crowdfunding with milestone-based escrow. Backers fund a campaign into a smart contract. The creator is paid one milestone at a time, only after a vote of backers (weighted by how much each one gave) approves the evidence. If a vote fails, payouts stop and backers can claim back what's left.

Blockchain PBL project, JIIT Noida. Team: Abhishek Tyagi, Tushar Tandon, Mithil Gupta.

## Stack

| Part | Tech |
|---|---|
| Contracts | Solidity 0.8.24, OpenZeppelin `ReentrancyGuard` |
| Local chain, tests, scripts | Hardhat (local blockchain, chain id 31337), Mocha/Chai |
| Frontend | React + Vite, ethers.js v6, MetaMask (optional) |

## Run the demo

You need Node 18 or newer. Use three terminals, all started from this folder.

```bash
npm install                   # first time only
npm --prefix frontend install # first time only

npm run node       # terminal 1: local blockchain (leave it running)
npm run setup      # terminal 2: deploy the factory and create demo campaigns
npm run frontend   # terminal 3: open http://localhost:5173
```

Restarting `npm run node` wipes the chain, so run `npm run setup` again after every restart.

**Accounts:** pick one from the dropdown in the top right. *Creator*, *Backer A*, *Backer B* and *Backer C* are the local node's test accounts, and the node signs for them. To use MetaMask instead, add a network called `Hardhat Local` (RPC `http://127.0.0.1:8545`, chain id 31337), import a private key printed by `npm run node`, and pick *MetaMask* in the dropdown.

**Skip ahead:** deadlines and votes use the chain's clock. The *Skip ahead* buttons move that clock forward, so you don't have to wait.

### Demo campaigns

| Campaign | State | Shows |
|---|---|---|
| Robotics club competition kit | Fundraising, 0 of 3 ETH | The full live flow. Votes last 10 minutes |
| Open-source campus map | Active, milestone 2 vote open | Voting and counting votes |
| Makerspace 3D printer | Completed | Every milestone paid |
| Hostel rainwater harvesting | Refundable after milestone 2 was rejected | Partial payout, then refunds |
| Library e-reader pilot | Refundable after the deadline was missed | Full refunds |

### Demo script (about 5 minutes)

1. **Fund:** as *Backer A*, open *Robotics club competition kit* and contribute 1.5 ETH. As *Backer B*, contribute 1.5 ETH. The goal is reached and the campaign becomes **Active**. Try sending more than the goal: the contract refuses.
2. **Evidence:** as *Creator*, choose any file on milestone 1. Its SHA-256 hash is computed in the browser and only the hash goes on-chain. Submit it to open the vote.
3. **Vote:** as *Backer A* and *Backer B*, click *Approve*. *Backer C* gave nothing, so they can't vote.
4. **Count:** click *Skip ahead 10 min*, then *Count votes*. 0.9 ETH (30% of 3 ETH) goes to the creator.
5. **Reject and refund:** submit evidence for milestone 2 and have *Backer A* reject it. Skip ahead and count. The campaign becomes **Refundable**, and each backer can claim their share of the 2.1 ETH left.
6. **Verify:** on *Verify a file*, choose `demo-evidence/campus-map-m2-beta.txt`. It matches milestone 2 of the campus map. Change one character in a copy and try again: no match.

## How it works

```
Creator / Backer ──> React UI ──> ethers.js (+ MetaMask) ──> Local blockchain (Hardhat)
                         ▲                                         │
                         └──────── reads contract variables + events ┘

CampaignFactory ──deploys──> MilestoneCampaign (one contract per campaign)
Evidence file ──SHA-256 in browser──> only the hash ──> submitEvidence()
```

The UI stores nothing itself. Every page reads the contracts' public variables and events again whenever a new block is mined.

- **On-chain:** campaign settings, contributions, state, votes, payouts, refunds, evidence hashes, events.
- **Off-chain:** the UI and the evidence files themselves. Only their hashes are published.

### Contracts

- [CampaignFactory.sol](contracts/CampaignFactory.sol): `createCampaign()` deploys a new `MilestoneCampaign` and adds it to a list (`getCampaigns()`). Each campaign has its own contract, so each campaign's money is kept apart.
- [MilestoneCampaign.sol](contracts/MilestoneCampaign.sol): holds the ETH and enforces the rules below.

### State machine

```
              goal reached exactly
 Fundraising ─────────────────────> Active ──last milestone approved──> Completed
      │                               │
      │ deadline passed, goal missed   │ a milestone is rejected
      │ finalizeFunding()              │ finalizeMilestone()
      └──────────> Refundable <───────┘
```

Each milestone goes `Pending ──submitEvidence()──> Voting ──finalizeMilestone()──> Approved or Rejected`.

### Rules

| Rule | Function |
|---|---|
| You can contribute only before the deadline, and never above the goal. Reaching the goal exactly makes the campaign Active | `contribute` |
| Milestone percentages are each above 0 and add up to exactly 100 (1 to 10 milestones) | constructor |
| Only the creator submits evidence, only for the current milestone | `submitEvidence` |
| Only backers vote, once per milestone, weighted by their contribution, before voting closes | `vote` |
| A milestone is approved only if enough funds voted (quorum) **and** yes > no. A tie is a rejection | `finalizeMilestone` |
| Payout = `raised × percent / 100`. The last milestone gets whatever is left, so no ETH gets stuck from rounding | `finalizeMilestone` |
| Refund = `refundPool × yourContribution / raised`, where `refundPool = raised − paid out`. Claim order doesn't change amounts | `claimRefund` |
| ETH is sent only after the state is updated (checks-effects-interactions), and `nonReentrant` blocks re-entry | `finalizeMilestone`, `claimRefund` |

Errors are plain `require` messages, so the UI shows the contract's own reason (for example *"Contribution exceeds goal"*).

## Tests

```bash
npm test
```

40 tests cover the normal flow, every failure case, and a reentrancy attack: [ReentrantBacker.sol](contracts/test/ReentrantBacker.sol) tries to claim its refund twice from inside the ETH transfer and is blocked. See [TEST_RESULTS.md](TEST_RESULTS.md).

## Project layout

```
contracts/
  CampaignFactory.sol     creates campaigns, keeps the list
  MilestoneCampaign.sol   escrow, voting, payouts, refunds
  test/ReentrantBacker.sol  attacker contract used by the tests
scripts/deploy.js         deploys the factory, saves address + ABIs to frontend/src/deployment.json
scripts/seed.js           creates the demo campaigns, writes demo-evidence/
test/MilestoneFi.test.js  contract tests
frontend/src/
  lib/chain.js            all blockchain code: provider, contracts, reading campaigns, hashing
  App.jsx                 header, account picker, chain clock, sendTx()
  pages/Home.jsx          list of campaigns
  pages/Create.jsx        new-campaign form
  pages/Campaign.jsx      one campaign: fund, evidence, vote, count, refund, activity
  pages/Verify.jsx        check a file's hash against all evidence on-chain
```

## Limitations

- A hash proves a file hasn't changed. It doesn't prove the work was done well.
- Votes are weighted by money, so bigger backers have more say, and one person can use several addresses.
- Money already paid to the creator can't be taken back if a later milestone is rejected.
- A rejected milestone ends the campaign. The creator can't resubmit.
- Runs on a local test chain only. Not audited.
