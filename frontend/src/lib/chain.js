import { BrowserProvider, Contract, JsonRpcProvider, ZeroAddress, formatEther } from "ethers";
import deployment from "../deployment.json";

export const RPC_URL = "http://127.0.0.1:8545";
export const CHAIN_ID = 31337;
export { deployment };

// All reads and event queries go straight to the local node, so the dashboard works
// (and is rebuilt from chain data) even before a wallet is connected.
export const rpc = new JsonRpcProvider(RPC_URL, CHAIN_ID, { staticNetwork: true, pollingInterval: 1500 });

export const STATES = ["Fundraising", "Active", "Completed", "Refundable"];
export const MS_STATUS = ["Pending", "Voting", "Approved", "Rejected"];

export const factory = (runner = rpc) => new Contract(deployment.factory, deployment.abi.CampaignFactory, runner);
export const campaign = (address, runner = rpc) => new Contract(address, deployment.abi.MilestoneCampaign, runner);

export async function isDeployed() {
  if (!deployment.factory) return false;
  try {
    return (await rpc.getCode(deployment.factory)) !== "0x";
  } catch {
    return null; // node unreachable
  }
}

export async function loadCampaign(address) {
  const c = campaign(address);
  const [s, milestones] = await Promise.all([c.getSummary(), c.getMilestones()]);
  return {
    address,
    creator: s.creator_,
    title: s.title_,
    description: s.description_,
    target: s.target_,
    deadline: Number(s.deadline_),
    votingPeriod: Number(s.votingPeriod_),
    quorumBps: Number(s.quorumBps_),
    state: STATES[Number(s.state_)],
    totalRaised: s.totalRaised_,
    totalReleased: s.totalReleased_,
    currentMilestone: Number(s.currentMilestone_),
    refundPool: s.refundPool_,
    totalRefunded: s.totalRefunded_,
    balance: s.balance_,
    contributorCount: Number(s.contributorCount_),
    milestones: milestones.map((m) => ({
      bps: Number(m.bps),
      status: MS_STATUS[Number(m.status)],
      evidenceHash: m.evidenceHash,
      votingEnds: Number(m.votingEnds),
      yesWeight: m.yesWeight,
      noWeight: m.noWeight,
      payout: m.payout,
      title: m.title,
      dueDate: Number(m.dueDate),
    })),
  };
}

export async function loadAllCampaigns() {
  const addrs = await factory().getCampaigns();
  return Promise.all([...addrs].reverse().map(loadCampaign));
}

// Every campaign plus what `account` has at stake in each: powers the dashboard and its badge.
export async function loadPortfolio(account) {
  const all = await loadAllCampaigns();
  if (!account) return all.map((c) => ({ ...c, mine: null }));
  return Promise.all(all.map(async (c) => {
    const k = campaign(c.address);
    const [contribution, refund, voted] = await Promise.all([
      k.contributions(account), k.refundOf(account), k.hasVoted(c.currentMilestone, account),
    ]);
    return { ...c, mine: { contribution, refund, voted } };
  }));
}

// What each user needs to do next, derived from chain state only.
export function actionItems(list, account, now) {
  if (!account) return [];
  const me = account.toLowerCase();
  const items = [];
  for (const c of list) {
    const isCreator = c.creator.toLowerCase() === me;
    const backed = c.mine?.contribution > 0n;
    const m = c.milestones[c.currentMilestone];
    const n = c.currentMilestone + 1;
    const add = (kind, text, urgent = false) => items.push({ kind, text, urgent, c });
    if (c.state === "Fundraising" && now >= c.deadline && (isCreator || backed)) add("close", "Fundraising ended short of the target. Close it so refunds open.");
    if (c.state === "Active" && m.status === "Voting") {
      if (now < m.votingEnds && backed && !c.mine.voted) add("vote", `Vote on milestone ${n}: ${m.title}`, true);
      if (now >= m.votingEnds && (isCreator || backed)) add("settle", `Voting on milestone ${n} has closed. Settle it.`);
    }
    if (c.state === "Active" && m.status === "Pending" && isCreator) {
      add("evidence", `Submit evidence for milestone ${n}: ${m.title}`, now > m.dueDate);
    }
    if (c.state === "Refundable" && c.mine?.refund > 0n) add("refund", `Claim your ${fmtEth(c.mine.refund)} ETH refund`, true);
  }
  return items;
}

// A creator's history across every campaign on this chain.
export function trackRecord(list, creator) {
  const mine = list.filter((c) => c.creator.toLowerCase() === creator.toLowerCase());
  const decided = mine.flatMap((c) => c.milestones).filter((m) => m.status === "Approved" || m.status === "Rejected");
  return {
    campaigns: mine.length,
    completed: mine.filter((c) => c.state === "Completed").length,
    refunded: mine.filter((c) => c.state === "Refundable").length,
    approved: decided.filter((m) => m.status === "Approved").length,
    decided: decided.length,
    released: mine.reduce((a, c) => a + c.totalReleased, 0n),
  };
}

// Full history rebuilt from the contract's event log, with block timestamps.
export async function loadHistory(address) {
  const logs = await campaign(address).queryFilter("*", deployment.deployBlock);
  const blocks = {};
  await Promise.all(
    [...new Set(logs.map((l) => l.blockNumber))].map(async (n) => (blocks[n] = (await rpc.getBlock(n)).timestamp))
  );
  return logs
    .filter((l) => l.fragment)
    .map((l) => ({
      name: l.fragment.name,
      args: l.args,
      block: l.blockNumber,
      tx: l.transactionHash,
      time: blocks[l.blockNumber],
      key: `${l.transactionHash}-${l.index}`,
    }))
    .reverse();
}

// ---------------------------------------------------------------- wallets

export async function connectMetaMask() {
  if (!window.ethereum) throw new Error("MetaMask is not installed. Use a demo account instead.");
  const provider = new BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  const hexId = "0x" + CHAIN_ID.toString(16);
  try {
    await provider.send("wallet_switchEthereumChain", [{ chainId: hexId }]);
  } catch (e) {
    // 4902 = chain not added yet
    if (e?.error?.code === 4902 || e?.code === 4902 || /Unrecognized chain/i.test(e?.message)) {
      await provider.send("wallet_addEthereumChain", [
        { chainId: hexId, chainName: "Hardhat Local", rpcUrls: [RPC_URL], nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 } },
      ]);
    } else throw e;
  }
  const fresh = new BrowserProvider(window.ethereum);
  return fresh.getSigner();
}

// Hardhat node accounts are unlocked, so the node signs for them. Handy for switching
// between creator and backers quickly during a demo.
export const demoSigner = (address) => rpc.getSigner(address);

// ------------------------------------------------------------- local dev time

export async function warp(seconds) {
  await rpc.send("evm_increaseTime", [seconds]);
  await rpc.send("evm_mine", []);
}

// Seeded-state checkpoint. evm_revert consumes a snapshot, so after each reset we take a
// fresh one and remember it, keyed by seed run so a re-seeded chain starts clean.
const snapKey = () => `mf-snap:${deployment.seededAt}`;
export const canReset = () => deployment.seedSnapshot != null;
export async function resetDemo() {
  let id = null;
  try { id = localStorage.getItem(snapKey()); } catch { /* storage blocked */ }
  const ok = await rpc.send("evm_revert", [id ?? deployment.seedSnapshot]);
  if (!ok) throw new Error("The seeded checkpoint is gone (was the node restarted?). Run `npm run setup` again.");
  const fresh = await rpc.send("evm_snapshot", []);
  try { localStorage.setItem(snapKey(), fresh); } catch { /* storage blocked */ }
}

// Dry-run a call as `from` with eth_call: the contract runs for real, nothing is mined.
export async function simulate(address, method, args, from, value) {
  try {
    await campaign(address)[method].staticCall(...args, { from, ...(value != null ? { value } : {}) });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: errorMessage(e) };
  }
}

// Everything the transaction inspector shows, decoded against our ABIs.
export async function inspectTx(hash) {
  const [tx, rc] = await Promise.all([rpc.getTransaction(hash), rpc.getTransactionReceipt(hash)]);
  const block = await rpc.getBlock(rc.blockNumber);
  const ifaces = [factory().interface, campaign(ZeroAddress).interface];
  const call = ifaces.map((i) => { try { return i.parseTransaction({ data: tx.data, value: tx.value }); } catch { return null; } }).find(Boolean);
  const events = rc.logs.map((l) => {
    for (const i of ifaces) { try { const p = i.parseLog(l); if (p) return { name: p.name, args: p.fragment.inputs.map((inp, k) => [inp.name, p.args[k]]), address: l.address }; } catch { /* other ABI */ } }
    return { name: "Unknown log", args: [], address: l.address };
  });
  return { tx, rc, block, call, events };
}

// ---------------------------------------------------------------- formatting

export function fmtEth(wei, digits = 4) {
  const n = Number(formatEther(wei ?? 0n));
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}

export const short = (a, n = 4) => (a ? `${a.slice(0, 2 + n)}…${a.slice(-n)}` : "");

export function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

export const fmtDate = (ts) =>
  new Date(ts * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function errorMessage(e) {
  if (e?.code === "ACTION_REJECTED") return "You rejected the transaction in your wallet.";
  const raw = [e?.reason, e?.revert?.args?.[0], e?.info?.error?.data?.message, e?.info?.error?.message, e?.shortMessage, e?.message]
    .filter(Boolean)
    .join(" ");
  const m = raw.match(/reverted with reason string '([^']+)'/) || raw.match(/execution reverted: "?([^"\n]+)"?/);
  if (m) return m[1];
  if (e?.reason) return e.reason;
  if (/nonce/i.test(raw)) return "Nonce mismatch. In MetaMask: Settings, Advanced, Clear activity tab data, then retry.";
  if (/ECONNREFUSED|failed to fetch|network/i.test(raw)) return "Can't reach the local chain at " + RPC_URL + ". Is `npm run node` running?";
  return e?.shortMessage || e?.message || "Transaction failed";
}

export async function sha256File(file) {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return "0x" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
