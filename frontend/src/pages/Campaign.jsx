import { useEffect, useState } from "react";
import { parseEther } from "ethers";
import { useApp } from "../App.jsx";
import { campaign, loadCampaign, loadHistory, fmtEth, fmtDate, timeLeft, short, same, sha256File, errorMessage } from "../lib/chain.js";
import { ProgressBar } from "./Home.jsx";

// One campaign: its money, its milestones, and the buttons for whatever the current account can do.
export default function Campaign({ address }) {
  const { version, account } = useApp();
  const [c, setC] = useState(null);
  const [history, setHistory] = useState([]);
  const [myContribution, setMyContribution] = useState(0n);
  const [iVoted, setIVoted] = useState(false);
  const [error, setError] = useState(null);

  // Reload from the chain whenever a block is mined or the account changes.
  useEffect(() => {
    async function load() {
      try {
        const data = await loadCampaign(address);
        setC(data);
        setHistory(await loadHistory(address));
        if (account) {
          const contract = campaign(address);
          setMyContribution(await contract.contributions(account));
          setIVoted(await contract.hasVoted(data.currentMilestone, account));
        }
      } catch (e) {
        setError(errorMessage(e));
      }
    }
    load();
  }, [address, account, version]);

  if (error && !c) return <div className="box bad">Couldn't load this campaign: {error}</div>;
  if (!c) return <p className="muted">Loading campaign...</p>;

  const me = { isCreator: same(account, c.creator), contribution: myContribution, voted: iVoted };

  return (
    <>
      <a href="#/">← All campaigns</a>
      <h1>{c.title} <span className={`chip ${c.state}`}>{c.state}</span></h1>
      <p className="lede">{c.description}</p>

      <dl className="facts">
        <div><dt>Creator</dt><dd><Who address={c.creator} /></dd></div>
        <div><dt>Contract</dt><dd><code>{short(c.address)}</code></dd></div>
        <div><dt>Raised</dt><dd>{fmtEth(c.totalRaised)} of {fmtEth(c.goal)} ETH</dd></div>
        <div><dt>Held in escrow</dt><dd>{fmtEth(c.balance)} ETH</dd></div>
        <div><dt>Paid to creator</dt><dd>{fmtEth(c.totalReleased)} ETH</dd></div>
        <div><dt>Quorum</dt><dd>{c.quorumPercent}% of funds</dd></div>
      </dl>

      <div className="columns">
        <div>
          <h2>Milestones</h2>
          <ol className="milestones">
            {c.milestones.map((m, i) => <Milestone key={i} c={c} m={m} i={i} me={me} />)}
          </ol>

          <h2>Activity</h2>
          <p className="muted">Read from the contract's events, so everyone sees the same history.</p>
          <Activity history={history} />
        </div>

        <aside>
          <FundPanel c={c} />
          <RefundPanel c={c} me={me} />
          {account && (
            <div className="panel">
              <h3>You</h3>
              {me.isCreator && <p>You created this campaign.</p>}
              <p>You contributed {fmtEth(me.contribution)} ETH.</p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

function Who({ address }) {
  const { nameOf, account } = useApp();
  return <span>{nameOf(address)}{same(address, account) && " (you)"}</span>;
}

// ------------------------------------------------------------------ funding

function FundPanel({ c }) {
  const { now, sendTx } = useApp();
  const [amount, setAmount] = useState("");
  if (c.state !== "Fundraising") return null;
  const contract = (signer) => campaign(c.address, signer);

  // Deadline passed without reaching the target: anyone can close fundraising, which opens refunds.
  if (now >= c.deadline) {
    return (
      <div className="panel">
        <h3>Fundraising ended</h3>
        <p>The deadline passed before the goal was reached.</p>
        <button className="primary" onClick={() => sendTx("Close fundraising", (s) => contract(s).finalizeFunding())}>
          Close fundraising and open refunds
        </button>
      </div>
    );
  }

  async function contribute(e) {
    e.preventDefault();
    const receipt = await sendTx(`Contribute ${amount} ETH`, (s) => contract(s).contribute({ value: parseEther(amount) }));
    if (receipt) setAmount("");
  }

  return (
    <form className="panel" onSubmit={contribute}>
      <h3>Back this campaign</h3>
      <ProgressBar value={c.totalRaised} max={c.goal} />
      <p>{fmtEth(c.goal - c.totalRaised)} ETH still needed. Closes in {timeLeft(c.deadline - now)}.</p>
      <input type="number" min="0" step="any" placeholder="Amount in ETH" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <button className="primary" disabled={!(Number(amount) > 0)}>Contribute</button>
      <p className="muted">Your ETH goes into this campaign's contract, not to the creator.</p>
    </form>
  );
}

function RefundPanel({ c, me }) {
  const { sendTx } = useApp();
  if (c.state !== "Refundable") return null;
  // Same formula as claimRefund() in the contract.
  const refund = c.totalRaised > 0n ? (c.refundPool * me.contribution) / c.totalRaised : 0n;
  return (
    <div className="panel">
      <h3>Refunds are open</h3>
      <p>{fmtEth(c.refundPool)} ETH was never paid out. Each backer gets back the same share they put in.</p>
      {refund > 0n ? (
        <button className="primary" onClick={() => sendTx("Claim refund", (s) => campaign(c.address, s).claimRefund())}>
          Claim {fmtEth(refund)} ETH
        </button>
      ) : (
        <p className="muted">You have no refund to claim.</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- milestones

function Milestone({ c, m, i, me }) {
  const { now, sendTx } = useApp();
  const isCurrent = c.state === "Active" && i === c.currentMilestone;
  const amount = ((c.state === "Fundraising" ? c.goal : c.totalRaised) * BigInt(m.percent)) / 100n;
  const contract = (signer) => campaign(c.address, signer);
  const voteOpen = now < m.votingEnds;

  return (
    <li className={`milestone ${m.status} ${isCurrent ? "current" : ""}`}>
      <h3>{i + 1}. {m.title} <span className={`chip ${m.status}`}>{m.status}</span></h3>
      <p className="muted">{m.percent}% of the funds ({fmtEth(amount)} ETH)</p>

      {m.status !== "Pending" && (
        <>
          <p>Evidence SHA-256: <code className="hash">{m.evidenceHash}</code></p>
          <p>
            Approve: {fmtEth(m.yesVotes)} ETH · Reject: {fmtEth(m.noVotes)} ETH · Needed to vote:{" "}
            {fmtEth((c.totalRaised * BigInt(c.quorumPercent)) / 100n)} ETH
          </p>
        </>
      )}

      {/* Step 1: the creator uploads proof */}
      {isCurrent && m.status === "Pending" && (
        me.isCreator ? <EvidenceForm c={c} /> : <p className="muted">Waiting for the creator to submit evidence.</p>
      )}

      {/* Step 2: backers vote */}
      {isCurrent && m.status === "Voting" && voteOpen && (
        <div>
          <p>Voting closes in <strong>{timeLeft(m.votingEnds - now)}</strong> ({fmtDate(m.votingEnds)}).</p>
          {me.voted ? (
            <p className="ok">You have voted on this milestone.</p>
          ) : me.contribution > 0n ? (
            <>
              <button className="approve" onClick={() => sendTx("Approve", (s) => contract(s).vote(true))}>Approve</button>
              <button className="reject" onClick={() => sendTx("Reject", (s) => contract(s).vote(false))}>Reject</button>
              <span className="muted"> Your vote counts as {fmtEth(me.contribution)} ETH.</span>
            </>
          ) : (
            <p className="muted">Only backers can vote.</p>
          )}
        </div>
      )}

      {/* Step 3: anyone counts the votes after voting closes */}
      {isCurrent && m.status === "Voting" && !voteOpen && (
        <button className="primary" onClick={() => sendTx(`Settle milestone ${i + 1}`, (s) => contract(s).finalizeMilestone())}>
          Voting closed. Count votes for milestone {i + 1}
        </button>
      )}
    </li>
  );
}

// The file never leaves the browser; only its SHA-256 hash is sent to the contract.
function EvidenceForm({ c }) {
  const { sendTx } = useApp();
  const [hash, setHash] = useState(null);
  return (
    <div className="evidence">
      <p>Upload the file that proves this milestone is done. Only its SHA-256 hash goes on-chain.</p>
      <input type="file" onChange={async (e) => e.target.files[0] && setHash(await sha256File(e.target.files[0]))} />
      {hash && <p>SHA-256: <code className="hash">{hash}</code></p>}
      <button className="primary" disabled={!hash} onClick={() => sendTx("Submit evidence", (s) => campaign(c.address, s).submitEvidence(hash))}>
        Submit evidence and open the vote
      </button>
    </div>
  );
}

// ------------------------------------------------------------------- history

function Activity({ history }) {
  const { nameOf } = useApp();
  if (history.length === 0) return <p className="muted">No activity yet.</p>;

  function describe({ name, args }) {
    switch (name) {
      case "Contributed": return `${nameOf(args.backer)} contributed ${fmtEth(args.amount)} ETH`;
      case "FundingSucceeded": return `Goal reached (${fmtEth(args.totalRaised)} ETH). Campaign is now active.`;
      case "EvidenceSubmitted": return `Creator submitted evidence for milestone ${Number(args.milestone) + 1}. Voting opened.`;
      case "Voted": return `${nameOf(args.backer)} voted to ${args.approve ? "approve" : "reject"} milestone ${Number(args.milestone) + 1} (${fmtEth(args.weight)} ETH)`;
      case "MilestoneFinalized": return args.approved
        ? `Milestone ${Number(args.milestone) + 1} approved. ${fmtEth(args.payout)} ETH paid to the creator.`
        : `Milestone ${Number(args.milestone) + 1} rejected.`;
      case "RefundsEnabled": return `Refunds opened for ${fmtEth(args.refundPool)} ETH.`;
      case "RefundClaimed": return `${nameOf(args.backer)} claimed a ${fmtEth(args.amount)} ETH refund`;
      default: return name;
    }
  }

  return (
    <ol className="activity">
      {history.map((h) => (
        <li key={h.key}><span className="muted">Block {h.block}</span> {describe(h)}</li>
      ))}
    </ol>
  );
}
