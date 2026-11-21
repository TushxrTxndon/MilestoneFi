import { useApp } from "../App.jsx";
import { fmtEth, trackRecord } from "../lib/chain.js";
import EscrowBar, { StateChip } from "../components/EscrowBar.jsx";
import { progressLine } from "./Home.jsx";

const ACTION_VERB = { vote: "Vote", refund: "Claim refund", evidence: "Submit evidence", settle: "Settle", close: "Close fundraising" };

// Everything the current account is involved in, with what needs doing first.
export default function Dashboard() {
  const { account, portfolio, actions, now, labelFor } = useApp();

  if (!account) {
    return (
      <div className="dash">
        <h1>My dashboard</h1>
        <p className="lede">Choose an account in the top right, or in the Act as bar, to see the campaigns you've backed or created.</p>
      </div>
    );
  }
  if (!portfolio) return <p className="muted pad">Reading your campaigns from the chain…</p>;

  const backed = portfolio.filter((c) => c.mine?.contribution > 0n);
  const created = portfolio.filter((c) => c.creator.toLowerCase() === account.toLowerCase());
  const atStake = backed.reduce((a, c) => a + (c.state === "Refundable" ? 0n : (c.mine.contribution * (c.totalRaised - c.totalReleased)) / (c.totalRaised || 1n)), 0n);
  const refundable = backed.reduce((a, c) => a + c.mine.refund, 0n);
  const record = trackRecord(portfolio, account);

  return (
    <div className="dash">
      <h1>My dashboard</h1>
      <p className="ledger-line">
        <span>Acting as <strong>{labelFor(account) ?? "you"}</strong></span>
        <span><strong>{backed.length}</strong> campaigns backed</span>
        <span><strong>{fmtEth(atStake, 3)} ETH</strong> of yours still in escrow</span>
        {refundable > 0n && <span><strong>{fmtEth(refundable, 3)} ETH</strong> ready to refund</span>}
        {created.length > 0 && <span><strong>{created.length}</strong> created</span>}
      </p>

      <section aria-labelledby="todo-h" className="dash-section">
        <h2 id="todo-h">Needs your attention</h2>
        {actions.length === 0 ? (
          <p className="muted">Nothing to do right now. Votes, refunds and evidence deadlines will show up here.</p>
        ) : (
          <ul className="todo">
            {actions.map((a, i) => (
              <li key={i} className={a.urgent ? "urgent" : ""}>
                <a href={`#/c/${a.c.address}`}>
                  <span className={`todo-kind ${a.kind}`}>{ACTION_VERB[a.kind]}</span>
                  <span className="todo-text">
                    <strong>{a.c.title}</strong>
                    <span>{a.text}{a.kind === "evidence" && a.urgent ? " (overdue)" : ""}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="backed-h" className="dash-section">
        <h2 id="backed-h">Backed by you</h2>
        {backed.length === 0 ? (
          <p className="muted">You haven't backed a campaign yet. <a href="#/">Browse campaigns</a></p>
        ) : (
          <div className="table-wrap">
            <table className="dash-table">
              <thead>
                <tr><th>Campaign</th><th>Your pledge</th><th>Voting weight</th><th>Status</th><th className="bar-col">Escrow</th></tr>
              </thead>
              <tbody>
                {backed.map((c) => (
                  <tr key={c.address}>
                    <td><a href={`#/c/${c.address}`}>{c.title}</a></td>
                    <td>{fmtEth(c.mine.contribution)} ETH</td>
                    <td>{c.totalRaised > 0n ? Number((c.mine.contribution * 10000n) / c.totalRaised) / 100 : 0}%</td>
                    <td><StateChip state={c.state} /></td>
                    <td className="bar-col"><EscrowBar c={c} /><span className="hint">{progressLine(c, now)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {created.length > 0 && (
        <section aria-labelledby="created-h" className="dash-section">
          <h2 id="created-h">Created by you</h2>
          <p className="hint">
            Your track record: {record.approved} of {record.decided} milestones approved, {record.completed} completed,
            {" "}{record.refunded} refunded, {fmtEth(record.released, 3)} ETH released to you.
          </p>
          <div className="table-wrap">
            <table className="dash-table">
              <thead><tr><th>Campaign</th><th>Raised</th><th>Backers</th><th>Status</th><th className="bar-col">Escrow</th></tr></thead>
              <tbody>
                {created.map((c) => (
                  <tr key={c.address}>
                    <td><a href={`#/c/${c.address}`}>{c.title}</a></td>
                    <td>{fmtEth(c.totalRaised)} of {fmtEth(c.target)} ETH</td>
                    <td>{c.contributorCount}</td>
                    <td><StateChip state={c.state} /></td>
                    <td className="bar-col"><EscrowBar c={c} /><span className="hint">{progressLine(c, now)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
