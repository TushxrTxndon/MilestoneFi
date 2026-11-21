import { fmtEth } from "../lib/chain.js";

// The campaign's money as one bar, split into milestone tranches by their share.
export function segmentKind(c, m) {
  if (m.status === "Approved") return "released";
  if (m.status === "Voting") return "voting";
  if (m.status === "Rejected") return "rejected";
  return c.state === "Refundable" ? "refund" : "locked";
}

export default function EscrowBar({ c, large = false, labels = false }) {
  // Before any tranche is decided, the bar shows how far funding got instead.
  const funding = c.state === "Fundraising" || (c.state === "Refundable" && c.milestones.every((m) => m.status === "Pending"));
  const pct = c.target > 0n ? Number((c.totalRaised * 10000n) / c.target) / 100 : 0;
  const describe = funding
    ? `${pct}% funded`
    : c.milestones.map((m, i) => `milestone ${i + 1}: ${segmentKind(c, m)}`).join(", ");

  return (
    <div className={`escrow-wrap ${large ? "large" : ""}`}>
      <div className="escrow" role="img" aria-label={describe}>
        {funding && <div className={`escrow-fill ${c.state === "Refundable" ? "refund" : "locked"}`} style={{ width: `${pct}%` }} />}
        {c.milestones.map((m, i) => (
          <div
            key={i}
            className={`seg ${funding ? "empty" : segmentKind(c, m)} ${!funding && i === c.currentMilestone && c.state === "Active" ? "current" : ""}`}
            style={{ flexGrow: m.bps }}
          />
        ))}
      </div>
      {labels && (
        <div className="escrow-labels">
          {c.milestones.map((m, i) => (
            <div key={i} style={{ flexGrow: m.bps }} title={m.title}>
              <span>M{i + 1}</span> {m.bps / 100}%
              <span className="muted"> {fmtEth(m.payout || (c.target * BigInt(m.bps)) / 10000n, 3)} ETH</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Legend() {
  const items = [
    ["locked", "Held in escrow"],
    ["voting", "Up for a vote"],
    ["released", "Paid to creator"],
    ["refund", "Refundable to backers"],
  ];
  return (
    <ul className="legend">
      {items.map(([k, t]) => (
        <li key={k}><span className={`swatch ${k}`} aria-hidden="true" />{t}</li>
      ))}
    </ul>
  );
}

export function StateChip({ state }) {
  return <span className={`chip chip-${state.toLowerCase()}`}>{state}</span>;
}
