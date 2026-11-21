import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getAddress } from "ethers";
import {
  rpc, deployment, isDeployed, connectMetaMask, demoSigner, warp, errorMessage, short, fmtEth, fmtDate, CHAIN_ID,
  canReset, resetDemo, loadPortfolio, actionItems,
} from "./lib/chain.js";
import Dashboard from "./pages/Dashboard.jsx";
import TxInspector, { TxLink } from "./components/TxInspector.jsx";
import Home from "./pages/Home.jsx";
import Create from "./pages/Create.jsx";
import Campaign from "./pages/Campaign.jsx";
import Verify from "./pages/Verify.jsx";

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const DEMO_LABELS = ["Deployer", "Creator", "Backer A", "Backer B", "Backer C", "Backer D"];
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => { setHash(location.hash); window.scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash.replace(/^#/, "") || "/";
}

export default function App() {
  const route = useRoute();
  const [deployed, setDeployed] = useState(undefined);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // ---- chain clock: estimate of the timestamp the next block will get
  const offset = useRef(0);
  const [now, setNow] = useState(Date.now() / 1000);
  const [block, setBlock] = useState(null);
  useEffect(() => {
    let alive = true;
    rpc.getBlock("latest").then((b) => {
      if (!alive || !b) return;
      offset.current = Math.max(offset.current, b.timestamp - Date.now() / 1000);
      setBlock(b.number);
    }).catch(() => {});
    return () => { alive = false; };
  }, [version]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000 + offset.current), 1000);
    const onBlock = () => refresh();
    rpc.on("block", onBlock);
    return () => { clearInterval(t); rpc.off("block", onBlock); };
  }, [refresh]);

  useEffect(() => { isDeployed().then(setDeployed); }, []);

  // ---- wallet
  const [signer, setSigner] = useState(null);
  const [account, setAccount] = useState(null);
  const [walletKind, setWalletKind] = useState(null);
  const [demoAccounts, setDemoAccounts] = useState([]);
  const [balance, setBalance] = useState(null);

  useEffect(() => {
    rpc.send("eth_accounts", []).then((a) => setDemoAccounts(a.slice(0, 6).map((x) => getAddress(x)))).catch(() => {});
  }, [deployed]);

  const pickDemo = useCallback(async (address) => {
    setSigner(await demoSigner(address));
    setAccount(address);
    setWalletKind("demo");
    store.set("mf-wallet", "demo:" + address);
  }, []);

  const pickMetaMask = useCallback(async () => {
    try {
      const s = await connectMetaMask();
      setSigner(s);
      setAccount(await s.getAddress());
      setWalletKind("metamask");
      store.set("mf-wallet", "metamask");
    } catch (e) {
      toast({ status: "err", label: "MetaMask", text: errorMessage(e) });
    }
  }, []);

  const disconnect = () => { setSigner(null); setAccount(null); setWalletKind(null); store.set("mf-wallet", null); };

  // restore the previous session's wallet choice
  useEffect(() => {
    const saved = store.get("mf-wallet");
    if (saved?.startsWith("demo:") && demoAccounts.includes(saved.slice(5))) pickDemo(saved.slice(5));
    if (saved === "metamask" && window.ethereum) {
      window.ethereum.request({ method: "eth_accounts" }).then((a) => a.length && pickMetaMask()).catch(() => {});
    }
  }, [demoAccounts, pickDemo, pickMetaMask]);

  useEffect(() => {
    if (!window.ethereum?.on) return;
    const onAcc = (a) => { if (walletKind === "metamask") a.length ? pickMetaMask() : disconnect(); };
    const onChain = () => walletKind === "metamask" && pickMetaMask();
    window.ethereum.on("accountsChanged", onAcc);
    window.ethereum.on("chainChanged", onChain);
    return () => { window.ethereum.removeListener?.("accountsChanged", onAcc); window.ethereum.removeListener?.("chainChanged", onChain); };
  }, [walletKind, pickMetaMask]);

  useEffect(() => {
    if (account) rpc.getBalance(account).then(setBalance).catch(() => {});
  }, [account, version]);

  // ---- toasts + transaction runner
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);
  const toast = useCallback((t) => {
    const id = ++seq.current;
    setToasts((all) => [...all, { id, ...t }]);
    return id;
  }, []);
  const updateToast = useCallback((id, patch) => {
    setToasts((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    if (patch.status === "ok" || patch.status === "err") {
      setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), patch.status === "err" ? 9000 : 6000);
    }
  }, []);

  const runTx = useCallback(async (label, send) => {
    if (!signer) {
      toast({ status: "err", label, text: "Choose an account in the top right first." });
      return null;
    }
    const id = toast({ status: "sign", label, text: walletKind === "metamask" ? "Confirm in MetaMask" : "Sending to the local node" });
    try {
      const tx = await send(signer);
      updateToast(id, { status: "pending", text: "Waiting to be mined", hash: tx.hash });
      const rc = await tx.wait();
      updateToast(id, { status: "ok", text: `Confirmed in block ${rc.blockNumber}, ${rc.gasUsed.toLocaleString()} gas`, hash: tx.hash });
      refresh();
      return rc;
    } catch (e) {
      console.error(e);
      updateToast(id, { status: "err", text: errorMessage(e) });
      return null;
    }
  }, [signer, walletKind, toast, updateToast, refresh]);

  const doWarp = async (sec, label) => {
    try {
      await warp(sec);
      refresh();
      updateToast(toast({ label: "Chain time" }), { status: "ok", text: `Skipped ahead ${label}` });
    } catch (e) {
      toast({ status: "err", label: "Chain time", text: errorMessage(e) });
    }
  };

  const doReset = async () => {
    if (!confirm("Reset the chain to the freshly seeded demo? Everything done since seeding is undone.")) return;
    try {
      await resetDemo();
      offset.current = 0; // chain time went back too
      refresh();
      updateToast(toast({ label: "Reset demo" }), { status: "ok", text: "Chain is back to the seeded state" });
    } catch (e) {
      toast({ status: "err", label: "Reset demo", text: errorMessage(e) });
    }
  };

  // every campaign + this account's stake, shared by the dashboard, its badge and track records
  const [portfolio, setPortfolio] = useState(null);
  useEffect(() => {
    if (!deployed) return;
    let alive = true;
    loadPortfolio(account).then((p) => alive && setPortfolio(p)).catch(() => {});
    return () => { alive = false; };
  }, [deployed, account, version]);
  const actions = portfolio ? actionItems(portfolio, account, now) : [];

  const [inspecting, setInspecting] = useState(null);
  const [roles, setRoles] = useState(null); // {creator, backers} of the campaign on screen

  const ctx = {
    account, signer, walletKind, now, version, refresh, runTx, toast, demoAccounts,
    labelFor: (a) => labelFor(a, demoAccounts), inspect: setInspecting, setRoles, portfolio, actions,
  };

  let page;
  if (deployed === false || deployed === null) page = <Setup unreachable={deployed === null} />;
  else if (deployed === undefined) page = <p className="muted pad">Connecting to the local chain…</p>;
  else if (route.startsWith("/c/")) page = <Campaign address={route.slice(3)} key={route} />;
  else if (route === "/create") page = <Create />;
  else if (route === "/verify") page = <Verify />;
  else if (route === "/me") page = <Dashboard />;
  else page = <Home />;

  return (
    <AppCtx.Provider value={ctx}>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="wordmark" href="#/" aria-label="MilestoneFi home">
            <Mark /> MilestoneFi
          </a>
          <nav className="nav" aria-label="Main">
            <a href="#/" aria-current={route === "/" ? "page" : undefined}>Campaigns</a>
            <a href="#/create" aria-current={route === "/create" ? "page" : undefined}>Start a campaign</a>
            <a href="#/verify" aria-current={route === "/verify" ? "page" : undefined}>Verify a file</a>
            <a href="#/me" aria-current={route === "/me" ? "page" : undefined}>
              My dashboard
              {actions.length > 0 && <span className="badge" aria-label={`${actions.length} things need your attention`}>{actions.length}</span>}
            </a>
          </nav>
          <AccountMenu
            account={account} walletKind={walletKind} balance={balance} demoAccounts={demoAccounts}
            onDemo={pickDemo} onMetaMask={pickMetaMask} onDisconnect={disconnect}
          />
        </div>
      </header>

      <div className="chainbar">
        <div className="chainbar-inner">
          <span>
            Local Hardhat chain {CHAIN_ID}
            {block != null && <> <span className="sep" />block {block}</>}
            <span className="sep" />chain time <strong>{fmtDate(now)}</strong>
          </span>
          <span className="warp">
            Skip ahead
            <button onClick={() => doWarp(600, "10 minutes")}>10 min</button>
            <button onClick={() => doWarp(3600, "1 hour")}>1 hour</button>
            <button onClick={() => doWarp(86400, "1 day")}>1 day</button>
            {canReset() && <button className="reset" onClick={doReset} title="Undo everything since npm run setup">Reset demo</button>}
          </span>
        </div>
      </div>

      <main className="page">{page}</main>

      <footer className="footer">
        Prototype on a local test chain with test ETH. Not audited.{" "}
        {deployment.factory && <>Factory <code>{short(deployment.factory)}</code></>}
      </footer>

      {walletKind !== "metamask" && demoAccounts.length > 0 && deployed && (
        <ActAsDock demoAccounts={demoAccounts} account={account} onPick={pickDemo} roles={route.startsWith("/c/") ? roles : null} />
      )}
      {inspecting && <TxInspector hash={inspecting} onClose={() => setInspecting(null)} />}

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.status}`}>
            <span className="toast-dot" aria-hidden="true" />
            <div>
              <strong>{t.label}</strong>
              <div>{t.text}</div>
              {t.hash && <span className="toast-hash"><TxLink hash={t.hash} n={6} /></span>}
            </div>
            <button className="toast-x" aria-label="Dismiss" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>×</button>
          </div>
        ))}
      </div>
    </AppCtx.Provider>
  );
}

function labelFor(address, demoAccounts) {
  const i = demoAccounts.findIndex((a) => a.toLowerCase() === address?.toLowerCase());
  return i >= 0 ? DEMO_LABELS[i] : null;
}

// One-click role switching for live demos. On a campaign page it tags who created and who backed it.
function ActAsDock({ demoAccounts, account, onPick, roles }) {
  const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
  return (
    <nav className="dock" aria-label="Act as a test account">
      <span className="dock-label">Act as</span>
      {demoAccounts.slice(1).map((a, i) => {
        const tag = roles && (same(a, roles.creator) ? "creator" : roles.backers.some((b) => same(a, b)) ? "backer" : null);
        return (
          <button key={a} className={same(a, account) ? "current" : ""} aria-pressed={same(a, account)} onClick={() => onPick(a)} title={a}>
            {DEMO_LABELS[i + 1]}
            {tag && <span className={`dock-tag ${tag}`}>{tag}</span>}
          </button>
        );
      })}
    </nav>
  );
}

function AccountMenu({ account, walletKind, balance, demoAccounts, onDemo, onMetaMask, onDisconnect }) {
  const ref = useRef(null);
  const close = () => ref.current?.removeAttribute("open");
  return (
    <details className="account" ref={ref}>
      <summary>
        {account ? (
          <>
            <span className={`dot ${walletKind}`} aria-hidden="true" />
            <span>
              <span className="acct-name">{labelFor(account, demoAccounts) ?? short(account)}</span>
              {balance != null && <span className="acct-bal">{fmtEth(balance, 2)} ETH</span>}
            </span>
          </>
        ) : (
          "Choose account"
        )}
      </summary>
      <div className="account-panel">
        <button className="btn btn-primary wide" onClick={() => { onMetaMask(); close(); }}>
          {walletKind === "metamask" ? "Reconnect MetaMask" : "Connect MetaMask"}
        </button>
        <p className="panel-note">Or act as one of the local node's test accounts, signed by the node:</p>
        <ul className="demo-list">
          {demoAccounts.map((a, i) => (
            <li key={a}>
              <button className={a === account ? "current" : ""} onClick={() => { onDemo(a); close(); }}>
                <span>{DEMO_LABELS[i]}</span>
                <code>{short(a)}</code>
              </button>
            </li>
          ))}
        </ul>
        {account && <button className="btn btn-quiet wide" onClick={() => { onDisconnect(); close(); }}>Disconnect</button>}
      </div>
    </details>
  );
}

function Setup({ unreachable }) {
  return (
    <section className="setup">
      <h1>{unreachable ? "The local chain isn't running" : "Contracts aren't deployed yet"}</h1>
      <p>Run these from the project folder, then reload this page.</p>
      <pre>{`npm run node      # terminal 1: local Hardhat chain
npm run setup     # terminal 2: deploy CampaignFactory + seed demo campaigns`}</pre>
      <p className="muted">Restarting the node wipes the chain, so deploy again after every restart.</p>
    </section>
  );
}

function Mark() {
  // three tranches, the first released
  return (
    <svg width="26" height="18" viewBox="0 0 26 18" aria-hidden="true">
      <rect x="0" y="3" width="7" height="12" rx="1.5" fill="var(--released)" />
      <rect x="9" y="3" width="7" height="12" rx="1.5" fill="var(--locked)" />
      <rect x="18" y="3" width="8" height="12" rx="1.5" fill="none" stroke="var(--locked)" strokeWidth="2" />
    </svg>
  );
}
