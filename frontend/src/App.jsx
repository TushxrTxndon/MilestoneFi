import { createContext, useContext, useEffect, useRef, useState } from "react";
import { rpc, connectMetaMask, skipTime, errorMessage, short, fmtDate, same } from "./lib/chain.js";
import Home from "./pages/Home.jsx";
import Create from "./pages/Create.jsx";
import Campaign from "./pages/Campaign.jsx";
import Verify from "./pages/Verify.jsx";

// Shared app state (account, chain time, sendTx...) that any page can read with useApp().
const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

// Names for the Hardhat node's test accounts, in order. Account 0 deploys the factory.
const NAMES = ["Deployer", "Creator", "Backer A", "Backer B", "Backer C"];

// Pages are picked from the part of the URL after #, e.g. #/c/0x123... opens a campaign.
function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);
  return hash.slice(1) || "/";
}

export default function App() {
  const route = useRoute();

  // Bumping `version` makes every page reload its data from the chain.
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);

  // Reload whenever a new block is mined.
  useEffect(() => {
    rpc.on("block", refresh);
    return () => rpc.off("block", refresh);
  }, []);

  // Chain time. "Skip ahead" moves the chain's clock, so we add the chain's offset to the computer's clock.
  const offset = useRef(0);
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => {
    rpc.getBlock("latest").then((b) => {
      offset.current = Math.max(offset.current, b.timestamp - Date.now() / 1000);
    }).catch(() => {});
  }, [version]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000 + offset.current), 1000);
    return () => clearInterval(timer);
  }, []);

  // Wallet: either a test account signed by the local node, or MetaMask.
  const [accounts, setAccounts] = useState([]);
  const [signer, setSigner] = useState(null);
  const [account, setAccount] = useState(null);
  useEffect(() => {
    rpc.listAccounts().then((list) => setAccounts(list.slice(0, NAMES.length).map((s) => s.address))).catch(() => {});
  }, []);

  async function chooseSigner(s) {
    setSigner(s);
    setAccount(await s.getAddress());
  }
  async function pickAccount(e) {
    const value = e.target.value;
    try {
      if (value === "metamask") await chooseSigner(await connectMetaMask());
      else if (value) await chooseSigner(await rpc.getSigner(value));
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  }

  // Status line for the latest transaction.
  const [message, setMessage] = useState(null);

  // Sends a transaction and shows its progress. `send` receives the signer and returns the transaction.
  async function sendTx(label, send) {
    if (!signer) {
      setMessage({ ok: false, text: "Choose an account in the top right first." });
      return null;
    }
    try {
      setMessage({ text: `${label}: sending...` });
      const tx = await send(signer);
      const receipt = await tx.wait();
      setMessage({ ok: true, text: `${label}: confirmed in block ${receipt.blockNumber}` });
      refresh();
      return receipt;
    } catch (err) {
      setMessage({ ok: false, text: `${label} failed: ${errorMessage(err)}` });
      return null;
    }
  }

  async function skip(seconds) {
    await skipTime(seconds);
    refresh();
  }

  const nameOf = (address) => {
    const i = accounts.findIndex((a) => same(a, address));
    return i >= 0 ? NAMES[i] : short(address);
  };

  let page;
  if (route.startsWith("/c/")) page = <Campaign address={route.slice(3)} key={route} />;
  else if (route === "/create") page = <Create />;
  else if (route === "/verify") page = <Verify />;
  else page = <Home />;

  return (
    <AppContext.Provider value={{ account, now, version, sendTx, nameOf }}>
      <header className="topbar">
        <a className="logo" href="#/">MilestoneFi</a>
        <nav>
          <a href="#/">Campaigns</a>
          <a href="#/create">Start a campaign</a>
          <a href="#/verify">Verify a file</a>
        </nav>
        <select value={accounts.find((a) => same(a, account)) ?? (account ? "metamask" : "")} onChange={pickAccount} aria-label="Account">
          <option value="">Choose account</option>
          {accounts.slice(1).map((a, i) => (
            <option key={a} value={a}>{NAMES[i + 1]} ({short(a)})</option>
          ))}
          <option value="metamask">MetaMask{account && !accounts.some((a) => same(a, account)) ? ` (${short(account)})` : ""}</option>
        </select>
      </header>

      <div className="chainbar">
        <span>Chain time: <strong>{fmtDate(now)}</strong></span>
        <span>
          Skip ahead (demo):
          <button onClick={() => skip(600)}>10 min</button>
          <button onClick={() => skip(3600)}>1 hour</button>
          <button onClick={() => skip(86400)}>1 day</button>
        </span>
      </div>

      {message && <p className={`message ${message.ok === false ? "bad" : message.ok ? "ok" : ""}`}>{message.text}</p>}

      <main className="page">{page}</main>

      <footer className="footer">Prototype on a local test chain with test ETH. Not audited.</footer>
    </AppContext.Provider>
  );
}
