import { useEffect, useState } from "react";
import { formatEther, parseEther } from "ethers";
import { useApp } from "../App.jsx";
import {
  campaign, loadCampaign, loadHistory, fmtEth, fmtDuration, fmtDate, short, errorMessage, sha256File, simulate, trackRecord,
} from "../lib/chain.js";
import EscrowBar, { Legend, StateChip, segmentKind } from "../components/EscrowBar.jsx";
import { TxLink } from "../components/TxInspector.jsx";

const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();

export default function Campaign({ address }) {
  const { version, account, setRoles } = useApp();
  const [c, setC] = useState(null);
  const [history, setHistory] = useState([]);
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await loadCampaign(address);
        const hist = await loadHistory(address);
        let mine = null;
        if (account) {
          const k = campaign(address);
          const [contribution, refund, claimed] = await Promise.all([
            k.contributions(account), k.refundOf(account), k.refundClaimed(account),
          ]);
          mine = { contribution, refund, claimed };
        }
        if (alive) {
          setC(data); setHistory(hist); setMe(mine); setError(null);
          setRoles({ creator: data.creator, backers: backersOf(hist) });
        }
      } catch (e) {
        if (alive) setError(errorMessage(e));
      }
    })();
    return () => { alive = false; };
  }, [address, account, version, setRoles]);
  useEffect(() => () => setRoles(null), [setRoles]);

  if (error && !c) return <div className="error-box">Couldn't load this campaign: {error}. <a href="#/">Back to campaigns</a></div>;
  if (!c) return <p className="muted pad">Reading campaign from the chain…</p>;

  const isCreator = same(account, c.creator);
  const notes = {};
  const myVotes = {};
  for (const h of history) {
    if (h.name === "EvidenceSubmitted") notes[Number(h.args.milestone)] ??= h.args.note;
    if (h.name === "Voted" && same(h.args.voter, account)) myVotes[Number(h.args.milestone)] = h.args.approve;
  }

  return (
    <div className="campaign">
      <a className="back" href="#/">All campaigns</a>

      <header className="c-head">
        <div className="c-title">
          <h1>{c.title}</h1>
          <StateChip state={c.state} />
        </div>
        {c.description && <p className="lede">{c.description}</p>}
        <dl className="facts">
          <div><dt>Creator</dt><dd><Who a={c.creator} /> <TrackRecord creator={c.creator} /></dd></div>
          <CreatorPulse c={c} history={history} />
          <div><dt>Escrow contract</dt><dd><code title={c.address}>{short(c.address, 6)}</code></dd></div>
          <div><dt>Quorum</dt><dd>{c.quorumBps / 100}% of funds</dd></div>
          <div><dt>Each vote lasts</dt><dd>{fmtDuration(c.votingPeriod)}</dd></div>
        </dl>
        <Lifecycle c={c} />
      </header>

      <section className="c-escrow" aria-label="Where the money is">
        <EscrowBar c={c} large labels />
        <Legend />
        <dl className="figures">
          <div><dt>Raised</dt><dd>{fmtEth(c.totalRaised)} <small>of {fmtEth(c.target)} ETH</small></dd></div>
          <div><dt>Held in escrow now</dt><dd>{fmtEth(c.balance)} <small>ETH</small></dd></div>
          <div><dt>Released to creator</dt><dd>{fmtEth(c.totalReleased)} <small>ETH</small></dd></div>
          <div><dt>Refunded</dt><dd>{fmtEth(c.totalRefunded)} <small>ETH</small></dd></div>
        </dl>
      </section>

      <div className="c-grid">
        <div className="c-main">
          <section aria-labelledby="ms-h">
            <h2 id="ms-h">Milestones</h2>
            <ol className="timeline">
              {c.milestones.map((m, i) => (
                <Milestone key={i} c={c} m={m} i={i} note={notes[i]} isCreator={isCreator} me={me} myVote={myVotes[i]} />
              ))}
            </ol>
          </section>

          <Discussion c={c} history={history} me={me} isCreator={isCreator} />

          <BreakIt c={c} history={history} />

          <section aria-labelledby="act-h">
            <h2 id="act-h">Activity</h2>
            <p className="hint">Rebuilt from the contract's event log on every load, so it's the same for everyone.</p>
            <History items={history} />
          </section>
        </div>

        <aside className="c-side">
          <FundPanel c={c} myPledge={me?.contribution ?? 0n} />
          <PositionPanel c={c} me={me} isCreator={isCreator} allClaimed={history.filter((h) => h.name === "RefundClaimed").length === c.contributorCount} />
          <BackersPanel c={c} history={history} />
        </aside>
      </div>
    </div>
  );
}

const backersOf = (hist) => [...new Set(hist.filter((h) => h.name === "Contributed").map((h) => h.args.contributor))];

// Where this campaign is in its lifecycle: Fundraising -> Active -> Completed, or off to Refundable.
function Lifecycle({ c }) {
  const steps = ["Fundraising", "Active", "Completed"];
  const refundable = c.state === "Refundable";
  // for a refundable campaign: the step it left from
  const at = refundable ? (c.totalRaised === c.target ? 1 : 0) : steps.indexOf(c.state);
  return (
    <div className="lifecycle" role="img" aria-label={`Lifecycle: Fundraising, Active, Completed, or Refundable. Currently ${c.state}.`}>
      <ol className="lc-main">
        {steps.map((s, i) => (
          <li key={s} className={i < at || (refundable && i === at) ? "done" : i === at ? "now" : ""}>{s}</li>
        ))}
      </ol>
      <div className={`lc-branch ${refundable ? "now" : ""}`}>
        Refundable <span>if the target is missed or a milestone is rejected</span>
      </div>
    </div>
  );
}

// Fires actions the rules forbid at the real contract via eth_call, and shows the contract's own refusal.
const FAKE_HASH = "0x" + "ab".repeat(32);
function BreakIt({ c, history }) {
  const { demoAccounts, labelFor, now, version } = useApp();
  const [results, setResults] = useState({});
  useEffect(() => setResults({}), [version, c.address]);

  const backers = backersOf(history);
  const outsider = demoAccounts.find((a) => !same(a, c.creator) && !backers.some((b) => same(a, b)));
  const backer = backers[0];
  const cur = c.milestones[c.currentMilestone];
  const voters = history.filter((h) => h.name === "Voted" && Number(h.args.milestone) === c.currentMilestone).map((h) => h.args.voter);
  const claimers = history.filter((h) => h.name === "RefundClaimed").map((h) => h.args.contributor);
  const name = (a) => labelFor(a) ?? short(a);

  const tries = [];
  const add = (title, from, method, args = [], value) => from && tries.push({ title, from, method, args, value });
  if (c.state === "Fundraising") {
    add(`Contribute more than the ${fmtEth(c.target - c.totalRaised)} ETH still needed`, outsider, "contribute", [], c.target - c.totalRaised + 1n);
    add("Creator submits evidence before the target is reached", c.creator, "submitEvidence", [FAKE_HASH, ""]);
    if (now < c.deadline) add("Close fundraising early to trigger refunds", outsider, "finalizeFunding");
    add("Backer pulls their money out while fundraising is open", backer, "claimRefund");
  } else if (c.state === "Active") {
    if (cur.status === "Pending") {
      add("A backer submits evidence pretending to be the creator", backer, "submitEvidence", [FAKE_HASH, ""]);
      add("Creator releases the next tranche without a vote", c.creator, "finalizeMilestone");
      add("Vote before any evidence has been submitted", backer, "vote", [true]);
    } else {
      add("Someone who never contributed votes", outsider, "vote", [true]);
      if (voters[0]) add("A backer votes a second time", voters[0], "vote", [false]);
      if (now < cur.votingEnds) add("Settle the vote before the window closes", c.creator, "finalizeMilestone");
      add("Creator swaps in different evidence mid-vote", c.creator, "submitEvidence", [FAKE_HASH, ""]);
    }
    add("Backer grabs a refund while the campaign is on track", backer, "claimRefund");
    add("Contribute after the target was reached", outsider, "contribute", [], 1n);
    add("Backer withdraws their pledge after the campaign was funded", backer, "withdrawContribution");
    add("Someone who never contributed posts in the discussion", outsider, "post", ["Buy my token!"]);
  } else if (c.state === "Completed") {
    add("Creator asks for one more payout", c.creator, "finalizeMilestone");
    add("Backer claims a refund after every milestone was approved", backer, "claimRefund");
    add("Contribute to a finished campaign", outsider, "contribute", [], 1n);
  } else {
    if (claimers[0]) add("A backer claims their refund a second time", claimers[0], "claimRefund");
    add("Someone who never contributed claims a refund", outsider, "claimRefund");
    add("Creator submits new evidence to restart payouts", c.creator, "submitEvidence", [FAKE_HASH, ""]);
    add("Creator tries to settle another milestone", c.creator, "finalizeMilestone");
  }

  const run = async (i) => {
    const t = tries[i];
    setResults((r) => ({ ...r, [i]: { busy: true } }));
    const res = await simulate(c.address, t.method, t.args, t.from, t.value);
    setResults((r) => ({ ...r, [i]: res }));
  };

  return (
    <section aria-labelledby="break-h" className="break">
      <h2 id="break-h">Try to break the rules</h2>
      <p className="hint">
        The interface hides these actions, but the contract refuses them anyway. Each try runs a simulated call
        (eth_call) against the deployed contract as that account. Nothing is mined and no ETH moves.
      </p>
      <ul className="break-list">
        {tries.map((t, i) => {
          const r = results[i];
          return (
            <li key={t.title}>
              <div className="break-what">
                <span>{t.title}</span>
                <span className="muted">as {name(t.from)}, calls <code>{t.method}()</code></span>
              </div>
              <div className="break-result" aria-live="polite">
                {!r && <button className="btn btn-quiet sm" onClick={() => run(i)}>Try it</button>}
                {r?.busy && <span className="muted">Simulating…</span>}
                {r && !r.busy && (r.ok
                  ? <span className="would">Would succeed</span>
                  : <span className="refused">Refused: {r.reason}</span>)}
              </div>
            </li>
          );
        })}
      </ul>
      {tries.length > 1 && <button className="btn btn-quiet" onClick={() => tries.forEach((_, i) => run(i))}>Try all</button>}
    </section>
  );
}

function Who({ a }) {
  const { account, labelFor } = useApp();
  const label = labelFor(a);
  return (
    <span className="who">
      {label && <span>{label}</span>}
      <code title={a}>{short(a)}</code>
      {same(a, account) && <span className="you">you</span>}
    </span>
  );
}

// ----------------------------------------------------------------- milestone

function Milestone({ c, m, i, note, isCreator, me, myVote }) {
  const { now, runTx } = useApp();
  const current = c.state === "Active" && i === c.currentMilestone;
  const amount = m.payout || ((c.state === "Fundraising" ? c.target : c.totalRaised) * BigInt(m.bps)) / 10000n;
  const kind = c.state === "Fundraising" ? "upcoming" : segmentKind(c, m);
  const statusText = { released: "Paid", voting: "Voting", rejected: "Rejected", refund: "Refunded to backers", locked: current ? "Next up" : "Locked", upcoming: "Not funded yet" }[kind];
  const k = (s) => campaign(c.address, s);
  const overdue = m.status === "Pending" && (c.state === "Active" || c.state === "Fundraising") && now > m.dueDate;

  return (
    <li className={`ms ${kind} ${current ? "current" : ""}`}>
      <span className="ms-marker" aria-hidden="true">{i + 1}</span>
      <div className="ms-body">
        <div className="ms-top">
          <h3>{m.title || `Milestone ${i + 1}`}</h3>
          <span className="ms-amount">{m.bps / 100}% <span className="muted">({fmtEth(amount)} ETH{m.payout ? " paid" : ""})</span></span>
          <span className={`ms-status ${kind}`}>{statusText}</span>
        </div>

        <p className="ms-due">
          Milestone {i + 1}, due {fmtDate(m.dueDate)}
          {overdue && <span className="overdue">Overdue by {fmtDuration(now - m.dueDate)}</span>}
        </p>
        {note && <p className="ms-note">{note}</p>}
        {m.evidenceHash !== "0x" + "0".repeat(64) && (
          <p className="ms-hash">
            Evidence SHA-256 <code>{m.evidenceHash}</code>
          </p>
        )}
        {m.status !== "Pending" && <Tally c={c} m={m} />}

        {current && m.status === "Pending" && (
          isCreator ? <EvidenceForm c={c} /> : <p className="ms-wait">Waiting for the creator to submit evidence for this milestone.</p>
        )}

        {current && m.status === "Voting" && (
          now < m.votingEnds ? (
            <div className="ms-actions">
              <p>Vote closes in <strong>{fmtDuration(m.votingEnds - now)}</strong> ({fmtDate(m.votingEnds)}).</p>
              {myVote !== undefined ? (
                <p className="voted">You voted to {myVote ? "approve" : "reject"} this milestone.</p>
              ) : me?.contribution > 0n ? (
                <div className="btn-row">
                  <button className="btn btn-approve" onClick={() => runTx(`Approve milestone ${i + 1}`, (s) => k(s).vote(true))}>Approve</button>
                  <button className="btn btn-reject" onClick={() => runTx(`Reject milestone ${i + 1}`, (s) => k(s).vote(false))}>Reject</button>
                  <span className="muted">Your vote counts {fmtEth(me.contribution)} ETH</span>
                </div>
              ) : (
                <p className="muted">Only backers of this campaign can vote.</p>
              )}
            </div>
          ) : (
            <div className="ms-actions">
              <p>Voting closed {fmtDate(m.votingEnds)}. Anyone can settle the result.</p>
              <button className="btn btn-primary" onClick={() => runTx(`Settle milestone ${i + 1}`, (s) => k(s).finalizeMilestone())}>
                Settle milestone {i + 1}
              </button>
            </div>
          )
        )}
      </div>
    </li>
  );
}

function Tally({ c, m }) {
  const total = c.totalRaised || 1n;
  const pct = (w) => Number((w * 10000n) / total) / 100;
  const yes = pct(m.yesWeight), no = pct(m.noWeight), q = c.quorumBps / 100;
  const quorumMet = yes + no >= q;
  return (
    <div className="tally">
      <div className="tally-bar" role="img" aria-label={`Approve ${yes}%, reject ${no}%, quorum ${q}%`}>
        <span className="t-yes" style={{ width: `${yes}%` }} />
        <span className="t-no" style={{ width: `${no}%` }} />
        <span className="t-quorum" style={{ left: `${q}%` }} title={`Quorum ${q}%`} />
      </div>
      <p className="tally-text">
        <span><span className="swatch yes" aria-hidden="true" />Approve {fmtEth(m.yesWeight)} ETH ({yes}%)</span>
        <span><span className="swatch no" aria-hidden="true" />Reject {fmtEth(m.noWeight)} ETH ({no}%)</span>
        <span className={quorumMet ? "ok" : "bad"}>Quorum {q}% {quorumMet ? "reached" : "not reached"}</span>
      </p>
    </div>
  );
}

function EvidenceForm({ c }) {
  const { runTx } = useApp();
  const [file, setFile] = useState(null);
  const [hash, setHash] = useState(null);
  const [note, setNote] = useState("");
  const [drag, setDrag] = useState(false);

  const pick = async (f) => {
    if (!f) return;
    setFile(f);
    setHash(await sha256File(f));
  };

  return (
    <div className="evidence">
      <p>
        Upload the file that proves this milestone is done. It's fingerprinted in your browser and only the SHA-256
        hash goes on-chain; the file itself never leaves your computer.
      </p>
      <label
        className={`drop ${drag ? "drag" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
      >
        <input type="file" className="sr-only" onChange={(e) => pick(e.target.files[0])} />
        {file ? <><strong>{file.name}</strong> <span className="muted">{(file.size / 1024).toFixed(1)} KB</span></> : <>Drop a file here or <u>choose one</u></>}
      </label>
      {hash && <p className="ms-hash">SHA-256 <code>{hash}</code></p>}
      <label className="note-label">
        Short note for backers
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Prototype assembled and tested" />
      </label>
      <button
        className="btn btn-primary"
        disabled={!hash}
        onClick={() => runTx("Submit evidence", (s) => campaign(c.address, s).submitEvidence(hash, note.trim()))}
      >
        Submit evidence and open the vote
      </button>
    </div>
  );
}

// -------------------------------------------------------------- side panels

function FundPanel({ c, myPledge = 0n }) {
  const { now, runTx, account } = useApp();
  const remaining = c.target - c.totalRaised;
  const [amount, setAmount] = useState("");
  const open = c.state === "Fundraising" && now < c.deadline;

  if (c.state !== "Fundraising") {
    return (
      <section className="panel">
        <h2>Funding</h2>
        <p>
          {c.totalRaised === c.target
            ? `Fully funded with ${fmtEth(c.totalRaised)} ETH from ${c.contributorCount} backers.`
            : `Closed at ${fmtEth(c.totalRaised)} of ${fmtEth(c.target)} ETH. The target was missed, so every backer can take their money back.`}
        </p>
      </section>
    );
  }

  let wei = 0n;
  try { wei = parseEther(amount || "0"); } catch { /* invalid input disables the button */ }
  const tooMuch = wei > remaining;

  return (
    <section className="panel panel-fund">
      <h2>Back this campaign</h2>
      <div className="progress" role="progressbar" aria-valuenow={Number((c.totalRaised * 100n) / c.target)} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${Number((c.totalRaised * 10000n) / c.target) / 100}%` }} />
      </div>
      <p className="big">{fmtEth(c.totalRaised)} <small>of {fmtEth(c.target)} ETH</small></p>
      {open ? (
        <>
          <p className="muted">Closes in {fmtDuration(c.deadline - now)}. {fmtEth(remaining)} ETH to go.</p>
          <form onSubmit={(e) => {
            e.preventDefault();
            runTx(`Contribute ${amount} ETH`, (s) => campaign(c.address, s).contribute({ value: wei })).then((rc) => rc && setAmount(""));
          }}>
            <label className="combo">
              <input type="number" min="0" step="any" placeholder="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in ETH" />
              <span className="unit">ETH</span>
            </label>
            <button type="button" className="link-btn" onClick={() => setAmount(formatEther(remaining))}>
              Fill to target
            </button>
            {tooMuch && <p className="field-error">That's more than the {fmtEth(remaining)} ETH left to reach the target.</p>}
            <button className="btn btn-primary wide" disabled={!account || wei <= 0n || tooMuch}>Contribute</button>
            {!account && <p className="muted">Choose an account in the top right to contribute.</p>}
          </form>
          <p className="hint">
            Your ETH goes into this campaign's escrow contract, not to the creator. There's no platform fee; you only pay
            network gas. You can take your pledge back any time before fundraising closes.
          </p>
          {myPledge > 0n && (
            <button className="btn btn-quiet wide" onClick={() => runTx("Withdraw pledge", (s) => campaign(c.address, s).withdrawContribution())}>
              Withdraw my {fmtEth(myPledge)} ETH pledge
            </button>
          )}
        </>
      ) : (
        <>
          <p>The deadline passed before the target was reached. Anyone can close fundraising, which opens refunds.</p>
          <button className="btn btn-primary wide" onClick={() => runTx("Close fundraising", (s) => campaign(c.address, s).finalizeFunding())}>
            Close fundraising
          </button>
        </>
      )}
    </section>
  );
}

function PositionPanel({ c, me, isCreator, allClaimed }) {
  const { runTx, account } = useApp();
  if (!account) return null;

  const share = c.totalRaised > 0n && me ? Number((me.contribution * 10000n) / c.totalRaised) / 100 : 0;
  return (
    <section className="panel">
      <h2>Your position</h2>
      {isCreator && <p>You created this campaign. <strong>{fmtEth(c.totalReleased)} ETH</strong> has been released to you so far.</p>}
      {me?.contribution > 0n ? (
        <p>You contributed <strong>{fmtEth(me.contribution)} ETH</strong>, which is {share}% of the voting weight.</p>
      ) : (
        !isCreator && <p className="muted">You haven't contributed to this campaign.</p>
      )}

      {c.state === "Refundable" && (
        <div className="refund-box">
          <p>
            Refunds are open over the {fmtEth(c.refundPool)} ETH that was never released. Each backer gets the same share
            of it as their share of the funding, whatever order they claim in.
          </p>
          {me?.contribution > 0n && (me.claimed ? (
            <p className="voted">You've claimed your refund.</p>
          ) : (
            <button className="btn btn-primary wide" onClick={() => runTx("Claim refund", (s) => campaign(c.address, s).claimRefund())}>
              Claim {fmtEth(me.refund)} ETH refund
            </button>
          ))}
          <p className="hint">
            {allClaimed
              ? `Every backer has claimed. Integer rounding left ${(c.refundPool - c.totalRefunded).toString()} wei of dust in the contract.`
              : `Claimed so far ${fmtEth(c.totalRefunded)} ETH, ${fmtEth(c.refundPool - c.totalRefunded)} ETH still unclaimed.`}
          </p>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ history

function History({ items }) {
  const { labelFor, account } = useApp();
  if (!items.length) return <p className="muted">No activity yet.</p>;
  const who = (a) => (same(a, account) ? "You" : labelFor(a) ?? short(a));
  const n = (x) => Number(x) + 1;

  const describe = ({ name, args: a }) => {
    switch (name) {
      case "Contributed": return [`${who(a.contributor)} contributed ${fmtEth(a.amount)} ETH`, "fund"];
      case "FundingSucceeded": return [`Target reached at ${fmtEth(a.totalRaised)} ETH. The campaign is active.`, "ok"];
      case "FundingFailed": return [`Deadline passed at ${fmtEth(a.totalRaised)} ETH, short of the target`, "bad"];
      case "EvidenceSubmitted": return [`Evidence submitted for milestone ${n(a.milestone)}${a.note ? `: “${a.note}”` : ""}. Vote opened.`, "vote"];
      case "Voted": return [`${who(a.voter)} voted to ${a.approve ? "approve" : "reject"} milestone ${n(a.milestone)} with ${fmtEth(a.weight)} ETH of weight`, a.approve ? "ok" : "bad"];
      case "MilestoneFinalized":
        return a.approved
          ? [`Milestone ${n(a.milestone)} approved`, "ok"]
          : [`Milestone ${n(a.milestone)} rejected${a.quorumMet ? "" : " because quorum wasn't reached"}`, "bad"];
      case "PayoutReleased": return [`${fmtEth(a.amount)} ETH released to the creator for milestone ${n(a.milestone)}`, "ok"];
      case "RefundsEnabled": return [`Refunds opened over ${fmtEth(a.refundPool)} ETH`, "bad"];
      case "RefundClaimed": return [`${who(a.contributor)} claimed a ${fmtEth(a.amount)} ETH refund`, "fund"];
      case "ContributionWithdrawn": return [`${who(a.contributor)} withdrew their ${fmtEth(a.amount)} ETH pledge`, "fund"];
      case "Posted": return [`${who(a.author)} ${a.fromCreator ? "posted an update" : "commented"}: “${a.text.length > 90 ? a.text.slice(0, 90) + "…" : a.text}”`, a.fromCreator ? "vote" : ""];
      default: return [name, ""];
    }
  };

  return (
    <ol className="history">
      {items.map((h) => {
        const [text, tone] = describe(h);
        return (
          <li key={h.key} className={tone}>
            <time>{fmtDate(h.time)}</time>
            <span className="h-text">{text}</span>
            <span className="h-tx" title={`Block ${h.block}`}><TxLink hash={h.tx} /></span>
          </li>
        );
      })}
    </ol>
  );
}

// ------------------------------------------------------- trust and community

function TrackRecord({ creator }) {
  const { portfolio } = useApp();
  if (!portfolio) return null;
  const r = trackRecord(portfolio, creator);
  const text = r.campaigns <= 1 && r.decided === 0
    ? "First campaign"
    : `${r.campaigns} campaigns, ${r.approved} of ${r.decided} milestones approved${r.refunded ? `, ${r.refunded} refunded` : ""}`;
  return <span className={`record ${r.refunded > 0 ? "mixed" : r.decided > 0 ? "good" : ""}`} title="Across every campaign on this chain">{text}</span>;
}

// How recently the creator said or did something, from the event log.
function CreatorPulse({ c, history }) {
  const { now } = useApp();
  if (c.state !== "Active") return null;
  const last = history.find((h) => (h.name === "Posted" && h.args.fromCreator) || h.name === "EvidenceSubmitted");
  const since = now - (last?.time ?? history.at(-1)?.time ?? now);
  const quiet = since > 3 * 86400;
  return (
    <div>
      <dt>Last word from creator</dt>
      <dd className={quiet ? "quiet" : ""}>{last ? `${fmtDuration(since)} ago` : "Nothing yet"}{quiet ? ", gone quiet" : ""}</dd>
    </div>
  );
}

function Discussion({ c, history, me, isCreator }) {
  const { runTx, labelFor, account } = useApp();
  const [text, setText] = useState("");
  const posts = history.filter((h) => h.name === "Posted");
  const canPost = isCreator || me?.contribution > 0n;
  const bytes = new TextEncoder().encode(text).length;

  const submit = async (e) => {
    e.preventDefault();
    const rc = await runTx(isCreator ? "Post update" : "Post comment", (s) => campaign(c.address, s).post(text.trim()));
    if (rc) setText("");
  };

  return (
    <section aria-labelledby="disc-h" className="discussion">
      <h2 id="disc-h">Updates and discussion</h2>
      <p className="hint">Only the creator and current backers can post. Posts live in the contract's event log, so nobody can edit or delete them.</p>
      {canPost ? (
        <form onSubmit={submit} className="composer">
          <textarea
            rows={2} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={isCreator ? "Tell backers how it's going, especially if something is late" : "Ask the creator a question or share feedback"}
            aria-label={isCreator ? "Write an update" : "Write a comment"}
          />
          <div className="composer-row">
            <span className={bytes > 500 ? "bad" : "muted"}>{bytes}/500</span>
            <button className="btn btn-primary" disabled={!text.trim() || bytes > 500}>{isCreator ? "Post update" : "Post comment"}</button>
          </div>
        </form>
      ) : (
        <p className="muted">{account ? "Back this campaign to join the discussion." : "Choose an account to join the discussion."}</p>
      )}
      {posts.length === 0 ? (
        <p className="muted">No posts yet.</p>
      ) : (
        <ol className="posts">
          {posts.map((p) => (
            <li key={p.key} className={p.args.fromCreator ? "from-creator" : ""}>
              <div className="post-meta">
                <strong>{same(p.args.author, account) ? "You" : labelFor(p.args.author) ?? short(p.args.author)}</strong>
                <span className={`post-role ${p.args.fromCreator ? "creator" : ""}`}>{p.args.fromCreator ? "Creator update" : "Backer"}</span>
                <span className="muted">during milestone {Number(p.args.milestone) + 1}, {fmtDate(p.time)}</span>
              </div>
              <p>{p.args.text}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function BackersPanel({ c, history }) {
  const { labelFor, account } = useApp();
  const totals = new Map();
  for (const h of [...history].reverse()) {
    if (h.name === "Contributed") totals.set(h.args.contributor, (totals.get(h.args.contributor) ?? 0n) + h.args.amount);
    if (h.name === "ContributionWithdrawn") totals.delete(h.args.contributor);
  }
  const rows = [...totals].sort((a, b) => (b[1] > a[1] ? 1 : -1));
  if (!rows.length) return null;
  return (
    <section className="panel">
      <h2>Backers ({rows.length})</h2>
      <ul className="backers">
        {rows.map(([a, amt]) => (
          <li key={a}>
            <span>{same(a, account) ? "You" : labelFor(a) ?? short(a)}</span>
            <span className="backer-bar" aria-hidden="true"><span style={{ width: `${Number((amt * 100n) / (c.totalRaised || 1n))}%` }} /></span>
            <span className="muted">{fmtEth(amt)} ETH</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
