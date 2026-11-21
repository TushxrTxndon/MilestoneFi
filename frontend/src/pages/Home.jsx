import { useState } from "react";
import { useApp } from "../App.jsx";
import { fmtEth, fmtDuration, short } from "../lib/chain.js";
import EscrowBar, { Legend, StateChip } from "../components/EscrowBar.jsx";

const FILTERS = ["All", "Fundraising", "Active", "Completed", "Refundable"];
const pct = (c) => Number((c.totalRaised * 10000n) / c.target);
const SORTS = {
  newest: ["Newest", () => 0], // list already arrives newest first
  ending: ["Closing soonest", (a, b) => (a.state === "Fundraising" ? a.deadline : Infinity) - (b.state === "Fundraising" ? b.deadline : Infinity)],
  funded: ["Most funded", (a, b) => pct(b) - pct(a)],
  backers: ["Most backers", (a, b) => b.contributorCount - a.contributorCount],
};

export function progressLine(c, now) {
  const n = c.milestones.length;
  if (c.state === "Fundraising") {
    const left = c.deadline - now;
    return left > 0
      ? `${fmtEth(c.totalRaised)} of ${fmtEth(c.target)} ETH raised, closes in ${fmtDuration(left)}`
      : `Deadline passed at ${fmtEth(c.totalRaised)} of ${fmtEth(c.target)} ETH. Anyone can close it to open refunds.`;
  }
  if (c.state === "Active") {
    const m = c.milestones[c.currentMilestone];
    if (m.status === "Voting") return `Milestone ${c.currentMilestone + 1} of ${n} is up for a vote`;
    return now > m.dueDate
      ? `Milestone ${c.currentMilestone + 1} of ${n} is overdue by ${fmtDuration(now - m.dueDate)}`
      : `Milestone ${c.currentMilestone + 1} of ${n} due in ${fmtDuration(m.dueDate - now)}`;
  }
  if (c.state === "Completed") return `All ${n} milestones approved and paid out`;
  return `Refunds open, ${fmtEth(c.refundPool - c.totalRefunded)} ETH still to be claimed`;
}

export default function Home() {
  const { portfolio: list, now, account } = useApp();
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");

  const all = list ?? [];
  const sum = (f) => all.reduce((a, c) => a + f(c), 0n);
  const escrow = sum((c) => c.balance);
  const released = sum((c) => c.totalReleased);
  const refunded = sum((c) => c.totalRefunded);
  const q = query.trim().toLowerCase();
  const shown = all
    .filter((c) => filter === "All" || c.state === filter)
    .filter((c) => !q || `${c.title} ${c.description} ${c.milestones.map((m) => m.title).join(" ")}`.toLowerCase().includes(q))
    .sort(SORTS[sort][1]);

  return (
    <>
      <section className="hero">
        <h1>Money moves when the work does.</h1>
        <p className="lede">
          Backers fund a campaign into an on-chain escrow. The creator is paid one milestone at a time, and only after
          backers vote that the work is done. If they vote no, what's left goes back to them.
        </p>
        {list && (
          <p className="ledger-line">
            <span><strong>{fmtEth(escrow, 2)} ETH</strong> held in escrow</span>
            <span><strong>{fmtEth(released, 2)} ETH</strong> released to creators</span>
            <span><strong>{fmtEth(refunded, 2)} ETH</strong> refunded to backers</span>
            <span>across <strong>{all.length}</strong> campaigns</span>
          </p>
        )}
      </section>

      <section aria-labelledby="campaigns-h">
        <div className="list-head">
          <h2 id="campaigns-h">Campaigns</h2>
          <div className="tabs" role="tablist" aria-label="Filter campaigns">
            {FILTERS.map((f) => {
              const count = f === "All" ? all.length : all.filter((c) => c.state === f).length;
              return (
                <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
                  {f} <span className="count">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="list-tools">
          <input type="search" placeholder="Search campaigns and milestones" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search campaigns" />
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort campaigns">
            {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </div>
        <Legend />

        {!list && <p className="muted">Reading campaigns from the chain…</p>}
        {list && shown.length === 0 && (
          <div className="empty">
            <p>{all.length === 0 ? "No campaigns on this chain yet." : q ? `Nothing matches “${query.trim()}”.` : `No ${filter.toLowerCase()} campaigns.`}</p>
            <a className="btn btn-primary" href="#/create">Start a campaign</a>
          </div>
        )}

        <ul className="campaign-list">
          {shown.map((c) => (
            <li key={c.address}>
              <a className="campaign-row" href={`#/c/${c.address}`}>
                <div className="row-main">
                  <div className="row-title">
                    <h3>{c.title}</h3>
                    <StateChip state={c.state} />
                  </div>
                  <p className="row-desc">{c.description}</p>
                  <p className="row-meta">
                    by <code>{short(c.creator)}</code>
                    {account && c.creator.toLowerCase() === account.toLowerCase() && <span className="you">you</span>}
                    <span className="sep" />{c.contributorCount} backers
                    <span className="sep" />{c.milestones.length} milestones
                  </p>
                </div>
                <div className="row-bar">
                  <EscrowBar c={c} />
                  <p className={`row-progress ${progressLine(c, now).includes("overdue") ? "late" : ""}`}>{progressLine(c, now)}</p>
                </div>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
