import { useState } from "react";
import { parseEther } from "ethers";
import { useApp } from "../App.jsx";
import { factory } from "../lib/chain.js";
import EscrowBar from "../components/EscrowBar.jsx";

const UNITS = { minutes: 60, hours: 3600, days: 86400 };

export default function Create() {
  const { runTx, account } = useApp();
  const [f, setF] = useState({
    title: "",
    description: "",
    target: "3",
    duration: "7",
    durationUnit: "days",
    voting: "10",
    votingUnit: "minutes",
    quorum: "50",
  });
  // due = days after fundraising closes
  const [ms, setMs] = useState([
    { title: "", pct: "30", due: "7" },
    { title: "", pct: "30", due: "21" },
    { title: "", pct: "40", due: "45" },
  ]);
  const setM = (i, k) => (e) => setMs(ms.map((m, j) => (j === i ? { ...m, [k]: e.target.value } : m)));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const bps = ms.map((m) => Math.round(Number(m.pct) * 100));
  const dues = ms.map((m) => Math.round(Number(m.due) * 86400));
  const total = bps.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  let targetWei = 0n;
  try { targetWei = parseEther(f.target || "0"); } catch { /* shown as error below */ }

  const problems = [];
  if (!f.title.trim()) problems.push("Give the campaign a title.");
  if (targetWei <= 0n) problems.push("Set a funding target above 0 ETH.");
  if (!(Number(f.duration) > 0)) problems.push("Fundraising must last longer than 0.");
  if (!(Number(f.voting) > 0)) problems.push("Each vote must last longer than 0.");
  if (!(Number(f.quorum) > 0 && Number(f.quorum) <= 100)) problems.push("Quorum must be between 1% and 100%.");
  if (bps.some((b) => !(b > 0))) problems.push("Every milestone needs a share above 0%.");
  if (total !== 10000) problems.push(`Milestone shares add up to ${total / 100}%, they must add up to exactly 100%.`);
  if (ms.some((m) => !m.title.trim())) problems.push("Name every milestone so backers know what they're voting on.");
  if (dues.some((d, i) => !(d > (i ? dues[i - 1] : 0)))) problems.push("Each milestone must be due later than the one before it, and after fundraising closes.");

  const preview = {
    state: "Active",
    target: targetWei || 1n,
    totalRaised: 0n,
    currentMilestone: -1,
    milestones: bps.map((b, i) => ({ bps: Math.max(b || 0, 0), status: "Pending", payout: 0n, title: ms[i].title })),
  };

  async function submit(e) {
    e.preventDefault();
    if (problems.length) return;
    setBusy(true);
    const rc = await runTx("Create campaign", (signer) =>
      factory(signer).createCampaign(
        f.title.trim(),
        f.description.trim(),
        targetWei,
        Math.round(Number(f.duration) * UNITS[f.durationUnit]),
        ms.map((m, i) => ({ title: m.title.trim(), bps: bps[i], dueAfter: dues[i] })),
        Math.round(Number(f.voting) * UNITS[f.votingUnit]),
        Math.round(Number(f.quorum) * 100)
      )
    );
    setBusy(false);
    const ev = rc?.logs.map((l) => { try { return factory().interface.parseLog(l); } catch { return null; } }).find((x) => x?.name === "CampaignCreated");
    if (ev) location.hash = `#/c/${ev.args.campaign}`;
  }

  return (
    <form className="create" onSubmit={submit} noValidate>
      <div className="create-head">
        <h1>Start a campaign</h1>
        <p className="lede">
          Your campaign gets its own escrow contract. You'll be paid in the tranches you set here, each one after
          backers approve the evidence you submit.
        </p>
      </div>

      <fieldset>
        <legend>About the project</legend>
        <label>Title<input value={f.title} onChange={set("title")} maxLength={80} placeholder="Solar panels for the robotics lab" required /></label>
        <label>Description<textarea value={f.description} onChange={set("description")} rows={3} maxLength={400} placeholder="What you'll build and how backers will know it's done." /></label>
      </fieldset>

      <fieldset className="grid-2">
        <legend>Funding</legend>
        <label>Target (ETH)<input type="number" min="0" step="any" value={f.target} onChange={set("target")} /></label>
        <label>
          Fundraising lasts
          <span className="combo">
            <input type="number" min="0" step="any" value={f.duration} onChange={set("duration")} />
            <select value={f.durationUnit} onChange={set("durationUnit")} aria-label="Fundraising unit">
              {Object.keys(UNITS).map((u) => <option key={u}>{u}</option>)}
            </select>
          </span>
        </label>
        <p className="hint span-2">Deposits stop at the target. If the deadline passes short of it, every backer can take their money back.</p>
      </fieldset>

      <fieldset>
        <legend>Milestones</legend>
        <p className="hint">
          Each milestone releases a share of the money raised once backers approve it. Backers see the due dates, and a
          milestone without evidence past its date is flagged as overdue. The last milestone receives any rounding remainder.
        </p>
        <ol className="milestone-inputs">
          {ms.map((m, i) => (
            <li key={i}>
              <span className="ms-num">{i + 1}</span>
              <label className="ms-field grow">
                <span>What you'll deliver</span>
                <input value={m.title} onChange={setM(i, "title")} maxLength={60} placeholder={["Parts bought", "Prototype working", "Final release"][i] ?? "Deliverable"} />
              </label>
              <label className="ms-field">
                <span>Share</span>
                <span className="combo">
                  <input type="number" min="0" max="100" step="0.01" value={m.pct} onChange={setM(i, "pct")} />
                  <span className="unit">%</span>
                </span>
              </label>
              <label className="ms-field">
                <span>Due after funding closes</span>
                <span className="combo">
                  <input type="number" min="0" step="any" value={m.due} onChange={setM(i, "due")} />
                  <span className="unit">days</span>
                </span>
              </label>
              <span className="ms-eth muted">
                {targetWei > 0n && bps[i] > 0 ? `${(Number(f.target) * bps[i] / 10000).toLocaleString(undefined, { maximumFractionDigits: 4 })} ETH` : ""}
              </span>
              {ms.length > 1 && (
                <button type="button" className="btn btn-quiet sm" aria-label={`Remove milestone ${i + 1}`} onClick={() => setMs(ms.filter((_, j) => j !== i))}>Remove</button>
              )}
            </li>
          ))}
        </ol>
        <div className="ms-tools">
          {ms.length < 10 && (
            <button type="button" className="btn btn-quiet" onClick={() => setMs([...ms, { title: "", pct: "0", due: String(Number(ms.at(-1)?.due || 0) + 14) }])}>Add milestone</button>
          )}
          <span className={total === 10000 ? "sum ok" : "sum bad"}>Total {total / 100}%</span>
        </div>
        <EscrowBar c={preview} large labels />
      </fieldset>

      <fieldset className="grid-2">
        <legend>Approval rules</legend>
        <label>
          Each vote lasts
          <span className="combo">
            <input type="number" min="0" step="any" value={f.voting} onChange={set("voting")} />
            <select value={f.votingUnit} onChange={set("votingUnit")} aria-label="Voting unit">
              {Object.keys(UNITS).map((u) => <option key={u}>{u}</option>)}
            </select>
          </span>
        </label>
        <label>
          Quorum
          <span className="combo">
            <input type="number" min="1" max="100" step="1" value={f.quorum} onChange={set("quorum")} />
            <span className="unit">% of funds</span>
          </span>
        </label>
        <p className="hint span-2">
          Votes are weighted by contribution. A milestone passes only if backers holding at least {f.quorum || "?"}% of
          the funds vote, and more weight approves than rejects. A failed vote stops payouts and opens refunds.
        </p>
      </fieldset>

      {problems.length > 0 && (
        <ul className="problems" aria-live="polite">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      )}
      <div className="form-actions">
        <button className="btn btn-primary lg" disabled={busy || problems.length > 0 || !account}>
          {busy ? "Creating…" : "Create campaign"}
        </button>
        {!account && <span className="muted">Choose an account in the top right to create a campaign.</span>}
      </div>
    </form>
  );
}
