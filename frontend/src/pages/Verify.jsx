import { useState } from "react";
import { factory, campaign, deployment, sha256File, short } from "../lib/chain.js";

// Avalanche effect: compare the two most recent fingerprints character by character and bit by bit.
function HashDiff({ a, b }) {
  const ha = a.hash.slice(2), hb = b.hash.slice(2);
  let bits = 0;
  for (let i = 0; i < 64; i++) {
    let x = parseInt(ha[i], 16) ^ parseInt(hb[i], 16);
    while (x) { bits += x & 1; x >>= 1; }
  }
  const chars = [...hb].filter((ch, i) => ch !== ha[i]).length;
  const row = (h, other) => [...h].map((ch, i) => <span key={i} className={ch !== other[i] ? "diff" : ""}>{ch}</span>);
  return (
    <section className="hashdiff" aria-label="Fingerprint comparison">
      <h2>Comparing the last two files</h2>
      {ha === hb ? (
        <p>Identical fingerprints: the two files have exactly the same bytes.</p>
      ) : (
        <p>
          <strong>{bits} of 256 bits</strong> ({Math.round((bits / 256) * 100)}%) and {chars} of 64 hex characters differ.
          A good hash changes about half its bits for any edit, however small, so the fingerprint gives away nothing about
          what changed, only that something did.
        </p>
      )}
      <div className="hd-row"><span className="hd-name">{a.name}</span><code>{row(ha, hb)}</code></div>
      <div className="hd-row"><span className="hd-name">{b.name}</span><code>{row(hb, ha)}</code></div>
    </section>
  );
}

// Hashes a file in the browser and looks for that hash among every evidence hash
// ever registered on this chain.
export default function Verify() {
  const [files, setFiles] = useState([]); // [{name, size, hash, matches}]
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);

  async function add(list) {
    if (!list?.length) return;
    setBusy(true);
    const addrs = await factory().getCampaigns();
    const registered = [];
    await Promise.all(addrs.map(async (a) => {
      const k = campaign(a);
      const [title, logs] = await Promise.all([k.title(), k.queryFilter(k.filters.EvidenceSubmitted(), deployment.deployBlock)]);
      for (const l of logs) registered.push({ address: a, title, milestone: Number(l.args.milestone) + 1, hash: l.args.evidenceHash, note: l.args.note });
    }));
    const checked = await Promise.all([...list].map(async (f) => {
      const hash = await sha256File(f);
      return { name: f.name, size: f.size, hash, matches: registered.filter((r) => r.hash === hash) };
    }));
    setFiles((prev) => [...checked, ...prev]);
    setBusy(false);
  }

  return (
    <div className="verify">
      <h1>Verify a file</h1>
      <p className="lede">
        Check whether a file is exactly the evidence a creator registered. Your browser computes its SHA-256
        fingerprint and compares it with every evidence hash stored on the chain. Change a single byte and the
        fingerprint, and the result, change completely.
      </p>

      <label
        className={`drop big-drop ${drag ? "drag" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); add([...e.dataTransfer.files]); }}
      >
        <input type="file" multiple className="sr-only" onChange={(e) => { add([...e.target.files]); e.target.value = ""; /* copy first: clearing value empties the live FileList */ }} />
        {busy ? "Checking…" : <>Drop files here or <u>choose files</u></>}
      </label>
      <p className="hint">The seed script writes sample evidence files to <code>demo-evidence/</code>. Try one, then edit a character and try again.</p>

      {files.length >= 2 && <HashDiff a={files[1]} b={files[0]} />}

      <ul className="verify-list">
        {files.map((f, i) => (
          <li key={i} className={f.matches.length ? "match" : "nomatch"}>
            <div className="v-head">
              <strong>{f.name}</strong>
              <span className="muted">{(f.size / 1024).toFixed(1)} KB</span>
              <span className={`v-result ${f.matches.length ? "ok" : "bad"}`}>
                {f.matches.length ? "Matches registered evidence" : "No matching evidence on chain"}
              </span>
            </div>
            <p className="ms-hash">SHA-256 <code>{f.hash}</code></p>
            {f.matches.map((m, j) => (
              <p key={j} className="v-match">
                Milestone {m.milestone} of <a href={`#/c/${m.address}`}>{m.title}</a>
                {m.note && <> (“{m.note}”)</>} <code className="muted">{short(m.address)}</code>
              </p>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
