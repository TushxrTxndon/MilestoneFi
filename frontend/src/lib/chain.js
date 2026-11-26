// Everything the UI needs to talk to the blockchain lives in this file.
import { BrowserProvider, Contract, JsonRpcProvider, formatEther } from "ethers";
import deployment from "../deployment.json"; // written by scripts/deploy.js

// The local Hardhat node. Used for all reads, so pages work even before a wallet is connected.
export const rpc = new JsonRpcProvider("http://127.0.0.1:8545");

// Same order as the enums in MilestoneCampaign.sol
export const STATES = ["Fundraising", "Active", "Completed", "Refundable"];
export const STATUSES = ["Pending", "Voting", "Approved", "Rejected"];

// Contract objects. Pass a signer to send transactions; without one they can only read.
export const factory = (runner = rpc) => new Contract(deployment.factory, deployment.abi.CampaignFactory, runner);
export const campaign = (address, runner = rpc) => new Contract(address, deployment.abi.MilestoneCampaign, runner);

// Reads every public variable of one campaign contract.
export async function loadCampaign(address) {
  const c = campaign(address);
  const [
    creator, title, description, goal, deadline, votingPeriod, quorumPercent,
    state, totalRaised, totalReleased, currentMilestone, refundPool, balance, milestones,
  ] = await Promise.all([
    c.creator(), c.title(), c.description(), c.goal(), c.deadline(), c.votingPeriod(), c.quorumPercent(),
    c.state(), c.totalRaised(), c.totalReleased(), c.currentMilestone(), c.refundPool(),
    rpc.getBalance(address), c.getMilestones(),
  ]);
  return {
    address, creator, title, description, goal, totalRaised, totalReleased, refundPool, balance,
    deadline: Number(deadline),
    votingPeriod: Number(votingPeriod),
    quorumPercent: Number(quorumPercent),
    state: STATES[Number(state)],
    currentMilestone: Number(currentMilestone),
    milestones: milestones.map((m) => ({
      title: m.title,
      percent: Number(m.percent),
      status: STATUSES[Number(m.status)],
      evidenceHash: m.evidenceHash,
      votingEnds: Number(m.votingEnds),
      yesVotes: m.yesVotes,
      noVotes: m.noVotes,
    })),
  };
}

export async function loadAllCampaigns() {
  const addresses = await factory().getCampaigns();
  return Promise.all([...addresses].reverse().map(loadCampaign)); // newest first
}

// A campaign's full history, read from the events it emitted. Newest first.
export async function loadHistory(address) {
  const events = await campaign(address).queryFilter("*");
  return events.reverse().map((e) => ({ name: e.fragment.name, args: e.args, block: e.blockNumber, key: e.transactionHash + e.index }));
}

// MetaMask must be on the "Hardhat Local" network (RPC http://127.0.0.1:8545, chain id 31337).
export async function connectMetaMask() {
  if (!window.ethereum) throw new Error("MetaMask is not installed. Use a demo account instead.");
  return new BrowserProvider(window.ethereum).getSigner();
}

// Demo only: moves the local chain's clock forward so we don't have to wait for deadlines.
export async function skipTime(seconds) {
  await rpc.send("evm_increaseTime", [seconds]);
  await rpc.send("evm_mine", []);
}

// Turns a SHA-256 of the file's bytes into the bytes32 hex string the contract stores.
export async function sha256File(file) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return "0x" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------- formatting

export const fmtEth = (wei) => Number(formatEther(wei)).toLocaleString(undefined, { maximumFractionDigits: 4 });
export const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
export const fmtDate = (timestamp) => new Date(timestamp * 1000).toLocaleString();
export const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function timeLeft(seconds) {
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(seconds % 60)}s`;
}

// Pulls the contract's require() message out of an error, e.g. "Contribution exceeds goal".
export function errorMessage(e) {
  if (e?.code === "ACTION_REJECTED") return "You rejected the transaction in your wallet.";
  return e?.reason || e?.shortMessage || e?.message || "Transaction failed";
}
