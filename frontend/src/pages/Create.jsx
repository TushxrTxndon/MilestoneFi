import { useState } from "react";
import { parseEther } from "ethers";
import { useApp } from "../App.jsx";
import { factory } from "../lib/chain.js";

// Form to create a new campaign through the factory contract.
export default function Create() {
  const { sendTx, account } = useApp();
  const [form, setForm] = useState({ title: "", description: "", goal: "3", days: "7", votingMinutes: "10", quorum: "50" });
  const [milestones, setMilestones] = useState([
    { title: "", percent: "30" },
    { title: "", percent: "30" },
    { title: "", percent: "40" },
  ]);

  const setField = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const setMilestone = (i, key) => (e) => setMilestones(milestones.map((m, j) => (j === i ? { ...m, [key]: e.target.value } : m)));
  const total = milestones.reduce((sum, m) => sum + Number(m.percent || 0), 0);

  // The contract checks every rule too; if one fails, its error message is shown at the top.
  async function submit(e) {
    e.preventDefault();
    const receipt = await sendTx("Create campaign", (signer) =>
      factory(signer).createCampaign(
        form.title.trim(),
        form.description.trim(),
        parseEther(form.goal || "0"),
        Math.round(Number(form.days) * 86400),         // fundraising duration in seconds
        milestones.map((m) => m.title.trim()),
        milestones.map((m) => Number(m.percent)),
        Math.round(Number(form.votingMinutes) * 60),   // voting period in seconds
        Number(form.quorum)
      )
    );
    if (receipt) location.hash = "#/";
  }

  return (
    <form className="create" onSubmit={submit}>
      <h1>Start a campaign</h1>
      <p className="lede">Your campaign gets its own escrow contract. You are paid one milestone at a time, after backers approve it.</p>

      <label>Title <input value={form.title} onChange={setField("title")} required /></label>
      <label>Description <textarea value={form.description} onChange={setField("description")} rows={3} /></label>
      <div className="row">
        <label>Goal (ETH) <input type="number" min="0" step="any" value={form.goal} onChange={setField("goal")} /></label>
        <label>Fundraising lasts (days) <input type="number" min="0" step="any" value={form.days} onChange={setField("days")} /></label>
        <label>Each vote lasts (minutes) <input type="number" min="1" value={form.votingMinutes} onChange={setField("votingMinutes")} /></label>
        <label>Quorum (% of funds that must vote) <input type="number" min="1" max="100" value={form.quorum} onChange={setField("quorum")} /></label>
      </div>

      <h2>Milestones</h2>
      <p className="muted">Each milestone pays out a percentage of the money raised. The percentages must add up to 100.</p>
      {milestones.map((m, i) => (
        <div className="row" key={i}>
          <label className="grow">Milestone {i + 1} <input value={m.title} onChange={setMilestone(i, "title")} placeholder="What you'll deliver" /></label>
          <label>Percent <input type="number" min="1" max="100" value={m.percent} onChange={setMilestone(i, "percent")} /></label>
          {milestones.length > 1 && (
            <button type="button" onClick={() => setMilestones(milestones.filter((_, j) => j !== i))}>Remove</button>
          )}
        </div>
      ))}
      {milestones.length < 10 && (
        <button type="button" onClick={() => setMilestones([...milestones, { title: "", percent: "0" }])}>Add milestone</button>
      )}
      <p className={total === 100 ? "ok" : "bad"}>Total: {total}%</p>

      <button className="primary" disabled={!account || total !== 100}>Create campaign</button>
      {!account && <p className="muted">Choose an account in the top right first.</p>}
    </form>
  );
}
