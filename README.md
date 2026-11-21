# MilestoneFi

Decentralized crowdfunding with milestone-based escrow. Backers fund a campaign into a smart contract; the creator is paid one milestone at a time, only after a contribution-weighted vote approves the evidence. If a vote fails, payouts stop and backers can claim back what's left in escrow.

Blockchain PBL project, JIIT Noida. Team: Abhishek Tyagi, Tushar Tandon, Mithil Gupta.

## Stack

| Part | Tech |
|---|---|
| Contracts | Solidity 0.8.24, OpenZeppelin 5 `ReentrancyGuard` |
| Chain, tests, scripts | Hardhat 2 (local EVM, chain id 31337), Mocha/Chai |
| Frontend | React 19 + Vite, ethers.js v6, MetaMask |

## Run the demo

You need Node 18 or newer. Use three terminals, all started from this folder.

```bash
npm install                 # first time only
npm --prefix frontend install

npm run node                # terminal 1: local chain (leave it running)
npm run setup               # terminal 2: deploy the factory and seed demo campaigns
npm run frontend            # terminal 3: open http://localhost:5173
```

Restarting `npm run node` wipes the chain, so run `npm run setup` again after every restart and reload the page.

### Accounts

Use the account button in the top right:

- **Demo accounts** (quickest): act as one of the node's unlocked test accounts. The seed uses *Creator* (account 1) for most campaigns, *Backer A–D* (accounts 2–5) as backers, and *Backer D* also created the Robotics campaign.
- **MetaMask**: *Connect MetaMask* adds or switches to the `Hardhat Local` network (`http://127.0.0.1:8545`, chain 31337). To get test ETH, import one of the private keys printed by `npm run node`. After restarting the node, clear MetaMask's nonce cache (Settings, Advanced, *Clear activity tab data*) or transactions fail with a nonce error.

### Features for backers and creators

These are based on what backers say breaks their trust in crowdfunding: creators going silent, unclear delays, and refunds they can't get.

- **Named milestones with due dates**: each milestone states what will be delivered and when (stored on-chain). Past its due date without evidence, it's flagged **Overdue**.
- **Updates and discussion**: the creator posts updates and backers comment. Only the creator and current backers can post (`post()`), and posts live in the event log, so nobody can edit or delete them. The campaign header shows the last word from the creator and warns when they've gone quiet for more than 3 days.
- **Withdraw your pledge** while fundraising is open (`withdrawContribution()`), like cancelling a pledge.
- **My dashboard**: everything that needs your action (votes to cast, refunds to claim, overdue evidence, votes to settle), with a count badge in the header. It also lists what you've backed, your voting weight, and what you've created.
- **Creator track record**: every campaign page shows the creator's history across the chain (campaigns, milestones approved, refunds).
- **Backers list**, **search and sort** on the home page, and a clear **no platform fee, gas only** note where you contribute.

### Demo tools

- **Skip ahead** (bar under the header): deadlines and voting windows use chain time. The buttons call `evm_increaseTime`, so you never wait for a vote to close.
- **Reset demo** (same bar): returns the chain to the state right after `npm run setup`, using an `evm_snapshot` the seed script saves. You can rehearse as many times as you like. If you use MetaMask, clear its activity data after a reset (nonces go back too).
- **Act as** dock (bottom left): one click switches between the test accounts. On a campaign page each account is tagged *creator* or *backer* for that campaign.
- **Try to break the rules** (campaign page): actions the rules forbid, such as an outsider voting, a double vote, overfunding or settling early. Each is sent to the real contract as a simulated `eth_call` from the right account, and the contract's own revert reason is shown. Nothing is mined. This shows the rules live on-chain, not in the UI.
- **Transaction inspector**: click any transaction hash (Activity log or a toast) to see its block, sender, nonce, gas and fee, the decoded function call, the events it emitted, and the ECDSA signature (r, s, v).
- **Lifecycle diagram** (campaign page): Fundraising, Active and Completed, plus the Refundable branch, with the current state highlighted.
- **Fingerprint comparison** (Verify page): drop two files and the differing hex characters are highlighted, with a count of how many of the 256 bits changed (about half, for any edit).

### Seeded campaigns

| Campaign | State | Shows |
|---|---|---|
| Robotics club competition kit | Fundraising, 0 of 3 ETH | Full live flow. Votes last 10 minutes. Creator is **Backer D** |
| Air-quality sensor network | Fundraising, 1.2 of 4 ETH | Contributing, overfunding guard, a withdrawn pledge |
| Open-source campus map | Active, milestone 2 vote open | Voting, quorum marker, settling, discussion |
| Solar charging benches | Active, milestone 1 **overdue**, creator quiet | Overdue flag, "gone quiet" warning |
| Makerspace 3D printer | Completed | Every tranche paid |
| Hostel rainwater harvesting | Refundable after milestone 2 was rejected | Partial release, then proportional refunds |
| Library e-reader pilot | Refundable after the deadline was missed | Full refunds |

The seed also writes the evidence files it registered to `demo-evidence/`.

### Suggested demo script (about 5 minutes)

1. **Home**: the escrow bar on each row shows where each campaign's money is (held, up for a vote, paid, refundable).
2. **Fund**: as *Backer A*, open *Robotics club competition kit* and contribute 1.5 ETH. Switch to *Backer B*, click *Fill to target*, and contribute. The campaign becomes **Active**. Trying to send more than the target is blocked.
3. **Evidence**: switch to *Backer D* (the creator). On milestone 1, drop any file. Its SHA-256 is computed in the browser and only the hash goes on-chain. Submit it to open the vote.
4. **Vote**: as *Backer A* and *Backer B*, click *Approve*. As *Backer C* (not a backer), the vote buttons don't appear.
5. **Settle**: click *Skip ahead 10 min*, then *Settle milestone 1*. 0.9 ETH goes to the creator. The Activity log shows every step, rebuilt from contract events, and it's the same after a page reload.
6. **Reject and refund**: submit evidence for milestone 2 and have *Backer A* reject it. Skip ahead and settle. The campaign becomes **Refundable** and each backer can claim their share of the 2.1 ETH still in escrow.
7. **Verify**: on *Verify a file*, drop `demo-evidence/campus-map-m2-beta.txt`. It matches milestone 2 of the campus map. Change one character in a copy of the file and drop the copy: no match, and the comparison shows roughly half the bits flipped.
8. **Under the hood**: on *Open-source campus map*, click *Try all* under *Try to break the rules*. Every attempt is refused by the contract itself. Then click a transaction hash in the Activity log to show the decoded call, the events and the signature.
9. **Trust signals**: open *Solar charging benches*. Milestone 1 is overdue and the creator has gone quiet. Switch to *Backer A* and open **My dashboard**: one vote to cast and two refunds to claim, all in one place.
10. **Reset demo** to start over.

## How it works

```
Creator / Backer ──> React + Vite UI ──> MetaMask / ethers.js ──> Local EVM (Hardhat)
                         ▲                                            │
                         └──────────── contract reads + events ───────┘
                                       CampaignFactory ──deploys──> MilestoneCampaign (one per campaign)
Evidence file ──SHA-256 in browser──> hash only ──> MilestoneCampaign.submitEvidence
```

The UI never keeps its own copy of campaign data. Every screen is rebuilt from contract reads (`getSummary`, `getMilestones`) and the event log, so a reload or a different browser shows the same thing.

**On-chain:** campaign parameters, contributions, state, votes, payout and refund accounting, evidence hashes, events.
**Off-chain:** the UI and the evidence files themselves. Only their hashes are published.

### Contracts

- [`CampaignFactory.sol`](contracts/CampaignFactory.sol) deploys one `MilestoneCampaign` per request, keeps a registry (`getCampaigns`, `getCampaignsByCreator`) and emits `CampaignCreated`. One contract per campaign keeps each escrow's accounting isolated.
- [`MilestoneCampaign.sol`](contracts/MilestoneCampaign.sol) holds the escrow and enforces the lifecycle.

### State machine

```
                 target reached exactly
 Fundraising ───────────────────────────> Active ──last milestone approved──> Completed
      │                                     │
      │ deadline passed short of target     │ milestone rejected (no quorum, or reject ≥ approve)
      │ (finalizeFunding, anyone)           │ (finalizeMilestone, anyone)
      └──────────────> Refundable <─────────┘
```

Each milestone: `Pending ──submitEvidence (creator)──> Voting ──finalizeMilestone──> Approved | Rejected`.

### Rules

| Rule | Where |
|---|---|
| Deposits only before the deadline and never above the target. Reaching the target exactly activates the campaign | `contribute` |
| Milestone shares are basis points, each above 0, summing to exactly 10,000 (1 to 10 milestones) | constructor |
| Only the creator submits evidence, only for the current milestone, and only while it's pending | `submitEvidence` |
| Only addresses that contributed can vote, once per milestone, weighted by contribution, before the window closes | `vote` |
| Approved only if `(approve + reject) / raised ≥ quorum` **and** `approve > reject`. A tie is a rejection | `finalizeMilestone` |
| Tranche = `raised × bps / 10000`. The last milestone gets `raised − released`, so rounding never strands or overpays funds | `finalizeMilestone` |
| Refund pool is snapshotted once (`raised − released`). Each refund is `pool × contribution / raised`, so claim order can't change amounts. Rounding dust stays in the contract and is reported by `refundDust()` | `_enableRefunds`, `claimRefund` |
| Each milestone has a title and a due date (`deadline + dueAfter`), and due dates must strictly increase | constructor |
| A backer can withdraw their whole pledge only while fundraising is open and before the deadline | `withdrawContribution` |
| Only the creator or a current backer can post, with 1 to 500 bytes per post | `post` |
| Payouts and refunds follow checks-effects-interactions and are `nonReentrant` | `finalizeMilestone`, `claimRefund` |

Errors are plain `require` strings, so the UI shows the contract's own reason (for example *"Contribution exceeds target"*).

## Tests

```bash
npm test
```

48 tests cover the happy paths, every failure case listed in the synopsis, and a reentrancy attack ([`contracts/test/ReentrantBacker.sol`](contracts/test/ReentrantBacker.sol) tries to claim its refund twice from inside the ETH transfer and is blocked). See [TEST_RESULTS.md](TEST_RESULTS.md) for the recorded run.

## Project layout

```
contracts/            CampaignFactory.sol, MilestoneCampaign.sol
scripts/deploy.js     deploys the factory, writes frontend/src/deployment.json (address + ABIs)
scripts/seed.js       creates demo campaigns in every state, writes demo-evidence/
test/                 Hardhat test suite
frontend/src/
  lib/chain.js        provider, contract helpers, wallet, hashing, formatting
  App.jsx             layout, routing, account picker, chain clock, transaction toasts
  pages/              Home, Create, Campaign, Verify
  components/         EscrowBar
```

## Limitations

- A hash proves a file is unchanged. It doesn't prove the work was done well.
- Backer voting is a governance choice, not an objective oracle. Contribution-weighted voting favours larger backers, and one person can control several addresses.
- Money already released to the creator can't be recovered after a later milestone is rejected.
- A rejected milestone ends the campaign. There's no resubmission.
- This runs on a local chain with test ETH only. It is not audited and not production-ready.
