import { useState } from "react";
import { loadAllCampaigns, sha256File } from "../lib/chain.js";

// Hashes a file in the browser and checks whether that hash was submitted as evidence for any milestone.
export default function Verify() {
  const [result, setResult] = useState(null);

  async function check(file) {
    if (!file) return;
    const hash = await sha256File(file);
    const matches = [];
    for (const c of await loadAllCampaigns()) {
      c.milestones.forEach((m, i) => {
        if (m.evidenceHash === hash) matches.push({ campaign: c, milestone: i + 1 });
      });
    }
    setResult({ name: file.name, hash, matches });
  }

  return (
    <>
      <h1>Verify a file</h1>
      <p className="lede">
        Check whether a file is exactly the evidence a creator submitted. Your browser computes the file's SHA-256 hash
        and compares it with every evidence hash stored on the chain. Changing even one character gives a completely
        different hash.
      </p>
      <input type="file" onChange={(e) => check(e.target.files[0])} />
      <p className="muted">Try a file from the <code>demo-evidence/</code> folder, then edit one character and try again.</p>

      {result && (
        <div className={`box ${result.matches.length ? "ok" : "bad"}`}>
          <strong>{result.name}</strong>
          <p>SHA-256: <code>{result.hash}</code></p>
          {result.matches.length === 0 && <p>No match: this file was never submitted as evidence.</p>}
          {result.matches.map((m) => (
            <p key={m.campaign.address + m.milestone}>
              Match: evidence for milestone {m.milestone} of <a href={`#/c/${m.campaign.address}`}>{m.campaign.title}</a>
            </p>
          ))}
        </div>
      )}
    </>
  );
}
