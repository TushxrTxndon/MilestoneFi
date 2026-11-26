import { useEffect, useState } from "react";
import { useApp } from "../App.jsx";
import { loadAllCampaigns, fmtEth, errorMessage } from "../lib/chain.js";

// Lists every campaign the factory has created.
export default function Home() {
  const { version } = useApp();
  const [campaigns, setCampaigns] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadAllCampaigns().then(setCampaigns).catch((e) => setError(errorMessage(e)));
  }, [version]);

  if (error) {
    return (
      <div className="box bad">
        Can't read from the chain: {error}
        <p>Is the local node running? Start it with <code>npm run node</code>, then run <code>npm run setup</code>.</p>
      </div>
    );
  }
  if (!campaigns) return <p className="muted">Loading campaigns...</p>;

  return (
    <>
      <h1>Campaigns</h1>
      <p className="lede">
        Backers fund a campaign into a smart contract. The creator is paid one milestone at a time, only after backers
        vote that the work is done. If they vote no, the rest of the money goes back to the backers.
      </p>

      {campaigns.length === 0 && <p>No campaigns yet. <a href="#/create">Start one</a>.</p>}

      <ul className="campaign-list">
        {campaigns.map((c) => {
          const paid = c.milestones.filter((m) => m.status === "Approved").length;
          return (
            <li key={c.address}>
              <a className="card" href={`#/c/${c.address}`}>
                <h3>{c.title} <span className={`chip ${c.state}`}>{c.state}</span></h3>
                <p className="muted">{c.description}</p>
                <ProgressBar value={c.totalRaised} max={c.goal} />
                <p>
                  {fmtEth(c.totalRaised)} of {fmtEth(c.goal)} ETH raised · {paid} of {c.milestones.length} milestones paid
                </p>
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function ProgressBar({ value, max }) {
  const percent = max > 0n ? Number((value * 100n) / max) : 0;
  return (
    <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}
