import { useEffect, useRef, useState } from "react";
import { formatUnits } from "ethers";
import { useApp } from "../App.jsx";
import { inspectTx, fmtEth, fmtDate, short, errorMessage } from "../lib/chain.js";

// Modal that opens a transaction the way a block explorer would, decoded with our ABIs.
export default function TxInspector({ hash, onClose }) {
  const { labelFor } = useApp();
  const ref = useRef(null);
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    ref.current?.showModal();
    inspectTx(hash).then(setD).catch((e) => setError(errorMessage(e)));
  }, [hash]);

  const who = (a) => (
    <span className="who">{labelFor(a) && <span>{labelFor(a)}</span>}<code title={a}>{short(a, 6)}</code></span>
  );
  const fmtArg = (v) => {
    if (typeof v === "bigint") return v > 10n ** 12n ? `${fmtEth(v, 6)} ETH (${v} wei)` : v.toString();
    if (Array.isArray(v)) return `[${v.map(fmtArg).join(", ")}]`;
    if (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)) return labelFor(v) ? `${labelFor(v)} ${short(v)}` : v;
    return String(v);
  };

  return (
    <dialog ref={ref} className="inspector" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="insp-inner">
        <div className="insp-head">
          <h2>Transaction</h2>
          <button className="toast-x" aria-label="Close" onClick={() => ref.current.close()}>×</button>
        </div>
        <code className="insp-hash">{hash}</code>
        {error && <p className="error-box">{error}</p>}
        {!d && !error && <p className="muted">Reading from the chain…</p>}
        {d && (
          <>
            <dl className="insp-grid">
              <dt>Status</dt><dd className={d.rc.status ? "ok" : "bad"}>{d.rc.status ? "Success" : "Reverted"}</dd>
              <dt>Block</dt><dd>{d.rc.blockNumber} <span className="muted">mined {fmtDate(d.block.timestamp)}</span></dd>
              <dt>From</dt><dd>{who(d.tx.from)}</dd>
              <dt>To</dt><dd>{d.tx.to ? who(d.tx.to) : "Contract creation"}</dd>
              <dt>Value</dt><dd>{fmtEth(d.tx.value, 6)} ETH</dd>
              <dt>Nonce</dt><dd>{d.tx.nonce} <span className="muted">(transactions sent by this account before)</span></dd>
              <dt>Gas used</dt><dd>{d.rc.gasUsed.toLocaleString()} <span className="muted">at {formatUnits(d.rc.gasPrice ?? d.tx.gasPrice ?? 0n, "gwei").slice(0, 8)} gwei, fee {fmtEth(d.rc.fee, 8)} ETH</span></dd>
            </dl>

            <h3>Function called</h3>
            {d.call ? (
              <div className="insp-box">
                <code className="insp-fn">{d.call.name}({d.call.fragment.inputs.map((i) => i.name).join(", ")})</code>
                {d.call.fragment.inputs.map((inp, k) => (
                  <div key={k} className="insp-arg"><span>{inp.name}</span><code>{fmtArg(d.call.args[k])}</code></div>
                ))}
              </div>
            ) : <p className="muted">Not a MilestoneFi call.</p>}

            <h3>Events emitted ({d.events.length})</h3>
            {d.events.map((ev, k) => (
              <div key={k} className="insp-box">
                <code className="insp-fn">{ev.name}</code> <span className="muted">from {short(ev.address)}</span>
                {ev.args.map(([n, v]) => (
                  <div key={n} className="insp-arg"><span>{n}</span><code>{fmtArg(v)}</code></div>
                ))}
              </div>
            ))}

            {d.tx.signature && (
              <>
                <h3>Signature</h3>
                <p className="hint">
                  The sender's private key signed this transaction (ECDSA on secp256k1). Anyone can recover the
                  sender's address from these three numbers, so the transaction can't be forged.
                </p>
                <div className="insp-box">
                  <div className="insp-arg"><span>r</span><code>{d.tx.signature.r}</code></div>
                  <div className="insp-arg"><span>s</span><code>{d.tx.signature.s}</code></div>
                  <div className="insp-arg"><span>v</span><code>{d.tx.signature.v}</code></div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}

// A tx hash that opens the inspector.
export function TxLink({ hash, n = 4 }) {
  const { inspect } = useApp();
  return (
    <button type="button" className="tx-link" onClick={() => inspect(hash)} title="Inspect this transaction">
      {short(hash, n)}
    </button>
  );
}
