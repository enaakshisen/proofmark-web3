import { useCallback, useEffect, useRef, useState } from "react";
import { BrowserProvider, Contract, JsonRpcProvider, isAddress } from "ethers";
import { ABI } from "./abi.js";

// ====================================================================
// Config
// ====================================================================
const CONTRACT_ADDRESS = "0x2C0EE4a1187419e3Aef9D825d8F75275309b700e";
const TARGET_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 11155111);
const DEPLOY_BLOCK = Number(import.meta.env.VITE_DEPLOY_BLOCK || 0); // optional: speeds up the live feed
const RPC_URL =
  import.meta.env.VITE_RPC_URL ||
  (TARGET_CHAIN_ID === 11155111 ? "https://ethereum-sepolia-rpc.publicnode.com" : "");

const NETWORKS = {
  1: { name: "Ethereum", explorer: "https://etherscan.io" },
  11155111: { name: "Sepolia", explorer: "https://sepolia.etherscan.io" },
  31337: { name: "Hardhat Local", explorer: "" },
};
const TARGET = NETWORKS[TARGET_CHAIN_ID] || { name: `Chain ${TARGET_CHAIN_ID}`, explorer: "" };

const SAMPLE_TEXT =
  "ProofMark sample certificate\nHolder: Demo Student\nIssued by: ACM Web3 Team\nThis exact file is used to demo hashing and on-chain verification.\n";

const SAMPLE_FEED = [
  { sample: true, kind: "registered", label: "B.Tech Degree - Asha Roy, 2026", hash: "0x9f2c41d8a7b3e650c1d2f4a9b8e7c6d5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9", actor: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F", time: "Sample" },
  { sample: true, kind: "registered", label: "Employment Contract #4471", hash: "0x3b8e07c9d1a2f4e6b5c8d7a9e0f1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d", actor: "0xAb8483F64d9C6d1EcF9b849Ae677dD3315835cb2", time: "Sample" },
  { sample: true, kind: "revoked", label: "Lab Report - Batch 12", hash: "0xc4d1e8f0a2b3c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e", actor: "0x4B20993Bc481177ec7E8f571ceCaE8A9e22C02db", time: "Sample" },
];

const short = (a) => (a ? `${a.slice(0, 4)}...${a.slice(-4)}` : "");
const shortHash = (h) => (h ? `${h.slice(0, 10)}...${h.slice(-6)}` : "");
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);

const ERROR_TEXT = {
  NotIssuer: "This wallet is not an authorized issuer.",
  NotOwner: "Only the contract owner can do that.",
  AlreadyRegistered: "This document is already registered.",
  NotRegistered: "This document is not registered.",
  AlreadyRevoked: "This document is already revoked.",
  NotAuthorizedToRevoke: "Only the issuer who registered it, or the owner, can revoke it.",
  EmptyHash: "The document hash is empty.",
  LabelTooLong: "The label is too long (max 128 bytes).",
  ZeroAddress: "The zero address is not allowed.",
};

function explain(err) {
  if (err?.code === "ACTION_REJECTED" || err?.info?.error?.code === 4001)
    return "You rejected the request in MetaMask.";
  const name = err?.revert?.name;
  if (name && ERROR_TEXT[name]) return ERROR_TEXT[name];
  return err?.shortMessage || err?.message || "Something went wrong.";
}

// SHA-256 of the file, computed locally. The file never leaves this browser tab.
async function sha256File(file) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return "0x" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const hexToBytes = (hex) => hex.slice(2).match(/.{2}/g).map((h) => parseInt(h, 16));

let toastSeq = 0;

// ====================================================================
// Small UI pieces
// ====================================================================
function Spinner({ className = "h-4 w-4" }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function Badge({ tone = "mute", children, className = "" }) {
  const tones = {
    good: "bg-emerald-50 text-emerald-700 ring-emerald-500/25",
    bad: "bg-red-50 text-red-700 ring-red-500/25",
    warn: "bg-amber-50 text-amber-700 ring-amber-500/30",
    info: "bg-indigo-50 text-indigo-700 ring-indigo-600/25",
    mute: "bg-gray-100 text-gray-600 ring-gray-900/10",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

function Icon({ children, className = "h-6 w-6" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function Logo({ className = "h-9 w-9" }) {
  return (
    <svg className={className} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4F46E5" />
          <stop offset="1" stopColor="#10B981" />
        </linearGradient>
      </defs>
      <path d="M20 2 6 7v11c0 9 6 16.5 14 20 8-3.5 14-11 14-20V7L20 2Z" fill="url(#logo-g)" />
      <path d="m13 20.5 5 5 9-10.5" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// The hash rendered as a holographic bar-code: every byte of the SHA-256 sets one bar's colour and height.
function Fingerprint({ hash, busy, className = "h-16" }) {
  const bytes = hash ? hexToBytes(hash) : Array.from({ length: 32 }, () => 40);
  return (
    <div className={`relative overflow-hidden rounded-xl bg-gray-50 p-3 ring-1 ring-gray-900/5 ${busy ? "opacity-50" : ""}`}>
      <div className={`flex items-end gap-[3px] ${className}`} aria-hidden="true">
        {bytes.map((b, i) => (
          <div
            key={i}
            className="flex-1 rounded-sm transition-all duration-500"
            style={{
              height: `${24 + (b % 32) * 2.4}%`,
              background: hash ? `hsl(${150 + (b / 255) * 125} 68% 48%)` : "#e5e7eb",
            }}
          />
        ))}
      </div>
      {hash && <div className="holo-sheen pointer-events-none absolute inset-0" />}
    </div>
  );
}

// Official-looking notary seal. state: idle | loading | verified | revoked | unregistered
function Seal({ state }) {
  const cfg = {
    idle: { color: "#9CA3AF", word: "AWAITING" },
    loading: { color: "#4F46E5", word: "CHECKING" },
    verified: { color: "#10B981", word: "VERIFIED" },
    revoked: { color: "#DC2626", word: "REVOKED" },
    unregistered: { color: "#F59E0B", word: "UNREGISTERED" },
  }[state];
  const c = cfg.color;
  return (
    <svg key={state} viewBox="0 0 200 200" className={`h-44 w-44 shrink-0 ${state === "idle" || state === "loading" ? "" : "stamp-in"}`} role="img" aria-label={`Document status: ${cfg.word}`}>
      <defs>
        <path id="seal-ring" d="M100,100 m-74,0 a74,74 0 1,1 148,0 a74,74 0 1,1 -148,0" />
      </defs>
      <circle cx="100" cy="100" r="94" fill="#fff" stroke={c} strokeWidth="4" />
      <circle cx="100" cy="100" r="86" fill="none" stroke={c} strokeWidth="1.2" strokeDasharray="2 5" strokeLinecap="round" />
      <circle cx="100" cy="100" r="58" fill={c} fillOpacity="0.08" stroke={c} strokeWidth="1.5" />
      <text fontSize="10.5" fontWeight="700" letterSpacing="2.6" fill={c} fontFamily="Figtree, sans-serif">
        <textPath href="#seal-ring" startOffset="0">PROOFMARK * ON-CHAIN NOTARY * PROOFMARK * ON-CHAIN NOTARY *</textPath>
      </text>
      {state === "verified" && <path d="m76 98 17 17 32-36" fill="none" stroke={c} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />}
      {state === "revoked" && <path d="m78 78 44 44M122 78l-44 44" fill="none" stroke={c} strokeWidth="9" strokeLinecap="round" />}
      {state === "unregistered" && (
        <g fill="none" stroke={c} strokeWidth="9" strokeLinecap="round">
          <path d="M100 72v30" />
          <path d="M100 124v.5" />
        </g>
      )}
      {state === "idle" && <path d="M84 112h32M84 100h32M84 88h20" fill="none" stroke={c} strokeWidth="6" strokeLinecap="round" />}
      {state === "loading" && (
        <g transform="translate(100 100)">
          <circle r="20" fill="none" stroke={c} strokeOpacity="0.25" strokeWidth="6" />
          <path d="M20 0a20 20 0 0 0-20-20" fill="none" stroke={c} strokeWidth="6" strokeLinecap="round">
            <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="0.9s" repeatCount="indefinite" />
          </path>
        </g>
      )}
      <text x="100" y="148" textAnchor="middle" fontSize="11.5" fontWeight="800" letterSpacing="1.6" fill={c} fontFamily="Figtree, sans-serif">{cfg.word}</text>
    </svg>
  );
}

function Toasts({ toasts, close, explorer }) {
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-3" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="card toast-in flex gap-3 p-4">
          <div className="mt-0.5 w-5 text-center text-lg leading-none">
            {t.kind === "pending" && <Spinner className="h-5 w-5 text-indigo-600" />}
            {t.kind === "success" && <span className="text-emerald-500">&#10003;</span>}
            {t.kind === "error" && <span className="text-red-600">&#10007;</span>}
          </div>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold text-gray-900">{t.title}</p>
            {t.text && <p className="mt-0.5 text-gray-600">{t.text}</p>}
            {t.txHash && explorer && (
              <a className="mt-1.5 inline-block font-medium text-indigo-600 underline underline-offset-2" href={`${explorer}/tx/${t.txHash}`} target="_blank" rel="noreferrer">
                View on Etherscan: {short(t.txHash)}
              </a>
            )}
          </div>
          <button className="self-start text-gray-400 hover:text-gray-900" onClick={() => close(t.id)} aria-label="Dismiss">&times;</button>
        </div>
      ))}
    </div>
  );
}

function SectionHead({ title, children }) {
  return (
    <div className="mb-8 max-w-2xl">
      <h2 className="font-display text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl">{title}</h2>
      <p className="mt-3 text-base leading-relaxed text-gray-600">{children}</p>
    </div>
  );
}

// ====================================================================
// App
// ====================================================================
export default function App() {
  const eth = typeof window !== "undefined" ? window.ethereum : undefined;

  const [account, setAccount] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [file, setFile] = useState(null);
  const [hash, setHash] = useState("");
  const [hashing, setHashing] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(null); // "verify" | "register" | "revoke" | "issuer"
  const [result, setResult] = useState(null);
  const [role, setRole] = useState({ owner: false, issuer: false });
  const [toasts, setToasts] = useState([]);
  const [drag, setDrag] = useState(false);
  const [newIssuer, setNewIssuer] = useState("");
  const [feed, setFeed] = useState([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [total, setTotal] = useState(null);
  const inputRef = useRef(null);

  const explorer = TARGET.explorer;
  const wrongNet = !!account && chainId !== TARGET_CHAIN_ID;
  const configured = !!CONTRACT_ADDRESS;

  // ----- toasts -----
  const closeToast = useCallback((id) => setToasts((x) => x.filter((t) => t.id !== id)), []);
  const pushToast = useCallback((t) => {
    const id = ++toastSeq;
    setToasts((x) => [...x, { id, ...t }]);
    if (t.kind !== "pending") setTimeout(() => closeToast(id), 9000);
    return id;
  }, [closeToast]);
  const patchToast = useCallback((id, patch) => {
    setToasts((x) => x.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    if (patch.kind && patch.kind !== "pending") setTimeout(() => closeToast(id), 9000);
  }, [closeToast]);

  // ----- wallet -----
  useEffect(() => {
    if (!eth) return;
    eth.request({ method: "eth_accounts" }).then((a) => setAccount(a[0] || null)).catch(() => {});
    eth.request({ method: "eth_chainId" }).then((c) => setChainId(parseInt(c, 16))).catch(() => {});
    const onAcc = (a) => setAccount(a[0] || null);
    const onChain = (c) => setChainId(parseInt(c, 16));
    eth.on("accountsChanged", onAcc);
    eth.on("chainChanged", onChain);
    return () => {
      eth.removeListener("accountsChanged", onAcc);
      eth.removeListener("chainChanged", onChain);
    };
  }, [eth]);

  async function connect() {
    if (!eth) return pushToast({ kind: "error", title: "MetaMask not found", text: "Install the MetaMask extension and refresh." });
    try {
      const accts = await eth.request({ method: "eth_requestAccounts" });
      setAccount(accts[0] || null);
      setChainId(parseInt(await eth.request({ method: "eth_chainId" }), 16));
    } catch (e) {
      pushToast({ kind: "error", title: "Connection failed", text: explain(e) });
    }
  }

  async function switchNetwork() {
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x" + TARGET_CHAIN_ID.toString(16) }] });
    } catch (e) {
      pushToast({ kind: "error", title: "Could not switch network", text: explain(e) });
    }
  }

  // ----- contract helpers -----
  // Reads use a public RPC when available, so anyone can verify without a wallet.
  const readContract = useCallback((viaWallet = false) => {
    const provider = RPC_URL && !viaWallet ? new JsonRpcProvider(RPC_URL) : new BrowserProvider(eth);
    return new Contract(CONTRACT_ADDRESS, ABI, provider);
  }, [eth]);

  async function writeContract() {
    const signer = await new BrowserProvider(eth).getSigner();
    return new Contract(CONTRACT_ADDRESS, ABI, signer);
  }

  // role of the connected wallet
  useEffect(() => {
    let off = false;
    setRole({ owner: false, issuer: false });
    if (!account || !configured || wrongNet || (!eth && !RPC_URL)) return;
    (async () => {
      try {
        const c = readContract();
        const [o, i] = await Promise.all([c.owner(), c.isIssuer(account)]);
        if (!off) setRole({ owner: same(o, account), issuer: i });
      } catch { /* contract not reachable yet */ }
    })();
    return () => { off = true; };
  }, [account, chainId, configured, wrongNet, eth, readContract]);

  // ----- live activity feed (DocumentRegistered + DocumentRevoked events) -----
  const loadFeed = useCallback(async (viaWallet = false) => {
    if (!configured || (!eth && !RPC_URL)) return;
    setFeedLoading(true);
    try {
      const c = readContract(viaWallet);
      const latest = await c.runner.provider.getBlockNumber();
      const floor = Math.max(DEPLOY_BLOCK, latest - 45000, 0);
      const labels = new Map();
      const rows = [];
      let end = latest;
      // Public RPCs cap log ranges, so walk backwards in ~9k-block windows until we have enough rows.
      while (end >= floor && rows.length < 8) {
        const start = Math.max(floor, end - 8999);
        const [reg, rev] = await Promise.all([
          c.queryFilter(c.filters.DocumentRegistered(), start, end),
          c.queryFilter(c.filters.DocumentRevoked(), start, end),
        ]);
        reg.forEach((l) => {
          labels.set(l.args.docHash, l.args.label);
          rows.push({ kind: "registered", label: l.args.label, hash: l.args.docHash, actor: l.args.issuer, time: new Date(Number(l.args.timestamp) * 1000).toLocaleString(), tx: l.transactionHash, bn: l.blockNumber, li: l.index });
        });
        rev.forEach((l) => rows.push({ kind: "revoked", hash: l.args.docHash, actor: l.args.revokedBy, time: `Block ${l.blockNumber}`, tx: l.transactionHash, bn: l.blockNumber, li: l.index }));
        end = start - 1;
      }
      rows.sort((a, b) => b.bn - a.bn || b.li - a.li);
      const top = rows.slice(0, 8);
      // Revocation events carry no label, so resolve it from the registry.
      await Promise.all(top.filter((r) => r.kind === "revoked").map(async (r) => {
        r.label = labels.get(r.hash);
        if (!r.label) { try { r.label = (await c.verifyDocument(r.hash))[4]; } catch { /* ignore */ } }
      }));
      setFeed(top);
      setTotal(Number(await c.totalRegistered()));
    } catch {
      /* keep whatever we had; the UI falls back to sample rows */
    } finally {
      setFeedLoading(false);
    }
  }, [configured, eth, readContract]);

  useEffect(() => { loadFeed(); }, [loadFeed]);

  // ----- core actions -----
  async function verify(h = hash, viaWallet = false) {
    if (!configured) return pushToast({ kind: "error", title: "Contract not configured", text: "Set VITE_CONTRACT_ADDRESS in frontend/.env." });
    if (!RPC_URL && !eth) return pushToast({ kind: "error", title: "No provider", text: "Install MetaMask or set VITE_RPC_URL." });
    setBusy("verify");
    try {
      const [exists, revoked, issuer, timestamp, lbl] = await readContract(viaWallet).verifyDocument(h);
      setResult({ exists, revoked, issuer, timestamp: Number(timestamp), label: lbl });
    } catch (e) {
      setResult(null);
      pushToast({ kind: "error", title: "Verification failed", text: explain(e) });
    } finally {
      setBusy(null);
    }
  }

  async function handleFile(f) {
    if (!f) return;
    setFile(f);
    setResult(null);
    setHash("");
    setHashing(true);
    try {
      const h = await sha256File(f);
      setHash(h);
      setHashing(false);
      if (configured) await verify(h);
    } catch (e) {
      setHashing(false);
      pushToast({ kind: "error", title: "Could not hash file", text: explain(e) });
    }
  }

  function useSample() {
    setLabel("ProofMark sample certificate");
    handleFile(new File([SAMPLE_TEXT], "sample-certificate.txt", { type: "text/plain" }));
  }

  async function sendTx(kind, title, fn) {
    if (!account) { pushToast({ kind: "error", title: "Connect your wallet first" }); return false; }
    if (wrongNet) { pushToast({ kind: "error", title: "Wrong network", text: `Switch MetaMask to ${TARGET.name}.` }); return false; }
    setBusy(kind);
    const id = pushToast({ kind: "pending", title: `${title}...`, text: "Confirm the transaction in MetaMask." });
    try {
      const tx = await fn(await writeContract());
      patchToast(id, { text: "Waiting for block confirmation.", txHash: tx.hash });
      await tx.wait();
      patchToast(id, { kind: "success", title: `${title} confirmed`, text: "Recorded on-chain." });
      return true;
    } catch (e) {
      patchToast(id, { kind: "error", title: `${title} failed`, text: explain(e), txHash: undefined });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function register() {
    if (await sendTx("register", "Registration", (c) => c.registerDocument(hash, label.trim()))) {
      await verify(hash, true);
      loadFeed(true);
    }
  }
  async function revoke() {
    if (await sendTx("revoke", "Revocation", (c) => c.revokeDocument(hash))) {
      await verify(hash, true);
      loadFeed(true);
    }
  }
  async function addIssuer() {
    if (!isAddress(newIssuer)) return pushToast({ kind: "error", title: "Invalid address" });
    if (await sendTx("issuer", "Add issuer", (c) => c.addIssuer(newIssuer))) setNewIssuer("");
  }

  function copy(text, msg) {
    navigator.clipboard.writeText(text).then(() => pushToast({ kind: "success", title: msg }));
  }

  // ----- derived UI state -----
  const canRevoke = result?.exists && !result.revoked && (role.owner || same(result.issuer, account));
  const canRegister = !!hash && result && !result.exists && role.issuer && !wrongNet;
  const sealState = hashing || busy === "verify" ? "loading"
    : !result ? "idle"
    : !result.exists ? "unregistered"
    : result.revoked ? "revoked"
    : "verified";
  const sealCopy = {
    idle: { title: "No document scanned yet", tone: "mute", text: "Scan a file, or try the sample, to receive an official verdict from the blockchain." },
    loading: { title: "Consulting the registry", tone: "info", text: "Hashing locally and reading the contract on " + TARGET.name + "." },
    verified: { title: "Authentic and unaltered", tone: "good", text: "This exact file was sealed on-chain by an authorized issuer and has not been revoked." },
    revoked: { title: "Issuer revoked this record", tone: "bad", text: "The file matches a registered record, but the issuer has withdrawn it. Do not rely on it." },
    unregistered: { title: "No on-chain record found", tone: "warn", text: "Either this file was never registered, or it has been altered since it was." },
  }[sealState];

  const feedRows = feed.length ? feed : SAMPLE_FEED;
  const showingSamples = !feed.length;

  const onDrop = (e) => {
    e.preventDefault();
    setDrag(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  const navLinks = [
    ["Scanner", "#scanner"],
    ["Live Feed", "#feed"],
    ["Use Cases", "#use-cases"],
    ["Architecture", "#architecture"],
  ];

  // pill colours for network status
  const netPill = !account
    ? { tone: "good", text: `${TARGET.name}`, sub: "read-only" }
    : wrongNet
    ? { tone: "bad", text: NETWORKS[chainId]?.name || `Chain ${chainId}`, sub: "wrong network" }
    : { tone: "good", text: TARGET.name, sub: "connected" };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-gray-900">
      {/* ===================== 1. NAVBAR ===================== */}
      <nav className="sticky top-0 z-50 border-b border-gray-900/5 bg-[#FAF9F6]/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="#top" className="flex items-center gap-2.5">
            <Logo />
            <span className="font-display text-xl font-bold tracking-tight">ProofMark</span>
          </a>

          <div className="hidden items-center gap-1 md:flex">
            {navLinks.map(([name, href]) => (
              <a key={href} href={href} className="rounded-full px-3.5 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-indigo-50 hover:text-indigo-700">
                {name}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className={`hidden items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-semibold ring-1 ring-gray-900/10 sm:inline-flex ${netPill.tone === "bad" ? "text-red-700" : "text-gray-800"}`}>
              <span className="relative flex h-2 w-2">
                {netPill.tone === "good" && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
                <span className={`relative inline-flex h-2 w-2 rounded-full ${netPill.tone === "bad" ? "bg-red-500" : "bg-emerald-500"}`} />
              </span>
              {netPill.text}
              <span className="font-normal text-gray-500">{netPill.sub}</span>
            </span>
            {wrongNet && (
              <button onClick={switchNetwork} className="btn-outline rounded-full px-3 py-1.5 text-xs">Switch to {TARGET.name}</button>
            )}
            {account ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 font-mono text-sm font-medium ring-1 ring-gray-900/10" title={account}>
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {short(account)}
              </span>
            ) : (
              <button onClick={connect} className="btn-glow rounded-full px-5 py-2 text-sm">Connect MetaMask</button>
            )}
          </div>
        </div>
      </nav>

      <div id="top" />

      {/* ===================== 2. HERO ===================== */}
      <header className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-32 -top-24 h-96 w-96 rounded-full bg-indigo-200/50 blur-3xl" />
        <div className="pointer-events-none absolute -left-24 top-48 h-72 w-72 rounded-full bg-emerald-200/50 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[1.25fr_1fr] lg:pt-20">
          <div>
            <Badge tone="info" className="mb-6">Digital Security Passport for documents</Badge>
            <h1 className="font-display text-5xl font-bold leading-[1.02] tracking-tight text-gray-900 sm:text-6xl lg:text-7xl">
              Cryptographic Proof for Any Document,{" "}
              <span className="bg-gradient-to-r from-indigo-600 to-emerald-500 bg-clip-text text-transparent">Zero Uploads</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-gray-600">
              Drop a file and its SHA-256 fingerprint is computed inside your browser, then checked against a public
              Ethereum registry. Change one byte and verification fails.
            </p>

            <ol className="mt-8 flex flex-wrap items-center gap-2 text-sm font-semibold">
              {["Local SHA-256", "On-Chain Seal", "Public Verification"].map((s, i) => (
                <li key={s} className="flex items-center gap-2">
                  <span className="rounded-full bg-white px-4 py-2 text-gray-900 shadow-sm ring-1 ring-gray-900/10">
                    <span className="mr-2 inline-grid h-5 w-5 place-items-center rounded-full bg-indigo-600 text-[11px] text-white">{i + 1}</span>
                    {s}
                  </span>
                  {i < 2 && <span className="text-gray-400" aria-hidden="true">&rarr;</span>}
                </li>
              ))}
            </ol>

            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#scanner" className="btn-glow inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm">
                Scan a Document
                <Icon className="h-4 w-4"><path d="M5 12h14M13 6l6 6-6 6" /></Icon>
              </a>
              {configured && explorer ? (
                <a href={`${explorer}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer" className="btn-outline inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm">
                  View Contract on Etherscan
                  <Icon className="h-4 w-4"><path d="M7 17 17 7M8 7h9v9" /></Icon>
                </a>
              ) : (
                <span className="btn-outline inline-flex cursor-not-allowed items-center gap-2 rounded-full px-6 py-3 text-sm opacity-60" title="Set VITE_CONTRACT_ADDRESS to enable">
                  View Contract on Etherscan
                </span>
              )}
            </div>

            <div className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-sm text-gray-700">
              {[
                ["Files never leave your device", <path key="a" d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4" />],
                ["Open, auditable smart contract", <path key="b" d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />],
                [total !== null ? `${total} document${total === 1 ? "" : "s"} sealed on-chain` : "Public, tamper-evident registry", <path key="c" d="M4 7h16M4 12h16M4 17h10" />],
              ].map(([text, icon]) => (
                <span key={text} className="inline-flex items-center gap-2">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-50 text-emerald-600"><Icon className="h-4 w-4">{icon}</Icon></span>
                  {text}
                </span>
              ))}
            </div>
          </div>

          {/* decorative passport preview */}
          <div className="relative hidden lg:block" aria-hidden="true">
            <div className="card rotate-[2.5deg] p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2"><Logo className="h-7 w-7" /><span className="font-display font-bold">Security Passport</span></div>
                <Badge tone="good">Verified</Badge>
              </div>
              <p className="mt-5 text-xs text-gray-500">Document fingerprint</p>
              <div className="mt-2"><Fingerprint hash={"0x" + "9f2c41d8a7b3e650c1d2f4a9b8e7c6d5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9"} /></div>
              <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
                <div><dt className="text-xs text-gray-500">Issuer</dt><dd className="font-mono font-medium">0x71C7...976F</dd></div>
                <div><dt className="text-xs text-gray-500">Network</dt><dd className="font-medium">{TARGET.name}</dd></div>
              </dl>
              <div className="absolute -bottom-8 -left-8"><div className="scale-[0.62]"><Seal state="verified" /></div></div>
            </div>
          </div>
        </div>
      </header>

      {/* ===================== 3. PASSPORT (SCANNER + NOTARY) ===================== */}
      <section id="scanner" className="scroll-mt-24 mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <SectionHead title="Verification passport">
          Scan a document to check it against the registry. Issuers can seal new documents with one transaction.
        </SectionHead>

        {!configured && (
          <div className="mb-6 rounded-2xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-500/30">
            No contract configured. Deploy it, then add <code className="font-mono">VITE_CONTRACT_ADDRESS</code> to <code className="font-mono">frontend/.env</code> and restart the dev server.
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          {/* ---------- Left: Document Scanner ---------- */}
          <div className="card p-6 sm:p-7">
            <div className="mb-5 flex items-center justify-between">
              <h3 className="font-display text-xl font-bold">Document scanner</h3>
              <Badge tone="mute">Runs in your browser</Badge>
            </div>

            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={onDrop}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
              role="button"
              tabIndex={0}
              aria-label="Choose or drop a document to scan"
              className={`group relative grid min-h-48 cursor-pointer place-items-center overflow-hidden rounded-2xl px-6 py-10 text-center transition-colors ${drag ? "bg-indigo-50" : "bg-gray-50 hover:bg-indigo-50/60"}`}
            >
              {/* animated corner brackets */}
              {[
                "left-3 top-3 border-l-[3px] border-t-[3px] rounded-tl-xl",
                "right-3 top-3 border-r-[3px] border-t-[3px] rounded-tr-xl",
                "bottom-3 left-3 border-b-[3px] border-l-[3px] rounded-bl-xl",
                "bottom-3 right-3 border-b-[3px] border-r-[3px] rounded-br-xl",
              ].map((c) => (
                <span key={c} className={`absolute border-indigo-600 transition-all duration-300 ${c} ${drag ? "h-10 w-10 border-emerald-500" : "h-6 w-6 group-hover:h-9 group-hover:w-9"}`} />
              ))}
              {hashing && <span className="scan-line pointer-events-none absolute inset-x-6 h-0.5 rounded-full bg-gradient-to-r from-transparent via-emerald-500 to-transparent" />}

              <input ref={inputRef} type="file" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
              {hashing ? (
                <div className="flex items-center gap-2 font-medium text-indigo-600"><Spinner className="h-5 w-5" /> Hashing in your browser...</div>
              ) : file ? (
                <div className="max-w-full">
                  <p className="font-semibold text-gray-900">Document loaded</p>
                  <p className="mt-1 text-sm text-gray-500">Click or drop to scan a different file.</p>
                </div>
              ) : (
                <div>
                  <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-white text-indigo-600 shadow-sm ring-1 ring-gray-900/5">
                    <Icon><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></Icon>
                  </div>
                  <p className="font-semibold text-gray-900">Drop a certificate or document here</p>
                  <p className="mt-1 text-sm text-gray-500">or click to browse. The file stays on your device.</p>
                </div>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button onClick={useSample} className="btn-outline inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs">
                <Icon className="h-4 w-4"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></Icon>
                Try the sample test file
              </button>
              {file && (
                <>
                  <Badge tone="info" className="max-w-[14rem] truncate">{file.name}</Badge>
                  <Badge tone="mute">{fmtSize(file.size)}</Badge>
                  <Badge tone="mute">{file.type || "unknown type"}</Badge>
                </>
              )}
            </div>

            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-medium text-gray-700">SHA-256 fingerprint</span>
                <button
                  disabled={!hash}
                  onClick={() => copy(hash, "Hash copied")}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:text-gray-400 disabled:hover:bg-transparent"
                >
                  <Icon className="h-3.5 w-3.5"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></Icon>
                  Copy hash
                </button>
              </div>
              <Fingerprint hash={hash} busy={hashing} />
              <p className="mt-3 break-all rounded-xl bg-gray-50 p-3 font-mono text-xs leading-relaxed text-gray-600 ring-1 ring-gray-900/5">
                {hash || "Waiting for a file..."}
              </p>
            </div>

            <div className="mt-6">
              <label htmlFor="label" className="mb-1.5 block text-sm font-medium text-gray-700">Label <span className="font-normal text-gray-500">(stored on-chain when registering)</span></label>
              <input
                id="label"
                value={label}
                maxLength={128}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. B.Tech Degree - Asha Roy, 2026"
                className="w-full rounded-xl border-0 bg-white px-4 py-2.5 text-sm ring-1 ring-gray-900/15 placeholder:text-gray-400 focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <button className="btn-outline inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm" disabled={!hash || busy === "verify"} onClick={() => verify()}>
                {busy === "verify" && <Spinner />} Verify
              </button>
              <button className="btn-mint inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm" disabled={!canRegister || !!busy} onClick={register}>
                {busy === "register" && <Spinner />} Register On-Chain
              </button>
            </div>
            {hash && result && !result.exists && account && !role.issuer && !wrongNet && (
              <p className="mt-3 text-xs text-amber-700">Your wallet is not an authorized issuer, so it can verify but not register. Ask the contract owner to add you.</p>
            )}
            {hash && result && !result.exists && !account && (
              <p className="mt-3 text-xs text-gray-500">Connect an issuer wallet to register this document.</p>
            )}
          </div>

          {/* ---------- Right: Digital Notary Stamp ---------- */}
          <div className="flex flex-col gap-6">
            <div className="card p-6 sm:p-7">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-display text-xl font-bold">Digital notary stamp</h3>
                <Badge tone={sealCopy.tone}>{sealState === "idle" ? "Idle" : sealState === "loading" ? "Working" : sealState === "verified" ? "Verified" : sealState === "revoked" ? "Revoked" : "Unregistered"}</Badge>
              </div>

              <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
                <Seal state={sealState} />
                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <p className="font-display text-xl font-bold leading-snug">{sealCopy.title}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{sealCopy.text}</p>
                </div>
              </div>

              {result?.exists && (
                <dl className="mt-6 grid gap-4 rounded-2xl bg-gray-50 p-4 text-sm ring-1 ring-gray-900/5 sm:grid-cols-2">
                  <div className="sm:col-span-2"><dt className="text-xs text-gray-500">Label</dt><dd className="mt-0.5 font-medium">{result.label || "(none)"}</dd></div>
                  <div>
                    <dt className="text-xs text-gray-500">Issued by</dt>
                    <dd className="mt-0.5 font-mono font-medium">
                      {explorer ? <a className="text-indigo-600 underline underline-offset-2" href={`${explorer}/address/${result.issuer}`} target="_blank" rel="noreferrer">{short(result.issuer)}</a> : short(result.issuer)}
                    </dd>
                  </div>
                  <div><dt className="text-xs text-gray-500">Registered</dt><dd className="mt-0.5 font-medium">{new Date(result.timestamp * 1000).toLocaleString()}</dd></div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-gray-500">Registry contract</dt>
                    <dd className="mt-0.5 font-mono font-medium">
                      {explorer && configured ? <a className="text-indigo-600 underline underline-offset-2" href={`${explorer}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer">{short(CONTRACT_ADDRESS)} on Etherscan</a> : short(CONTRACT_ADDRESS)}
                    </dd>
                  </div>
                </dl>
              )}

              {canRevoke && (
                <button className="btn-danger mt-5 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm" disabled={!!busy} onClick={revoke}>
                  {busy === "revoke" && <Spinner />} Revoke this record
                </button>
              )}
            </div>

            {/* Issuer management */}
            <div className="card p-6 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-xl font-bold">Issuer management</h3>
                {account ? (
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={role.owner ? "info" : "mute"}>{role.owner ? "Contract owner" : "Not owner"}</Badge>
                    <Badge tone={role.issuer ? "good" : "mute"}>{role.issuer ? "Authorized issuer" : "Verifier only"}</Badge>
                  </div>
                ) : (
                  <Badge tone="mute">Wallet not connected</Badge>
                )}
              </div>

              {role.owner ? (
                <div className="mt-5">
                  <label htmlFor="issuer" className="mb-1.5 block text-sm font-medium text-gray-700">Authorize a new issuer</label>
                  <div className="flex gap-2">
                    <input id="issuer" value={newIssuer} onChange={(e) => setNewIssuer(e.target.value)} placeholder="0x..." className="min-w-0 flex-1 rounded-xl border-0 bg-white px-3 py-2.5 font-mono text-xs ring-1 ring-gray-900/15 placeholder:text-gray-400 focus:ring-2 focus:ring-indigo-600" />
                    <button className="btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm" disabled={!!busy} onClick={addIssuer}>
                      {busy === "issuer" && <Spinner />} Add issuer
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-gray-500">Issuers can register documents and revoke the ones they registered.</p>
                </div>
              ) : (
                <div className="mt-4 flex items-start gap-3 rounded-2xl bg-gray-50 p-4 text-sm text-gray-600 ring-1 ring-gray-900/5">
                  <Icon className="mt-0.5 h-5 w-5 shrink-0 text-gray-400"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Icon>
                  <p>Owner only. Connect the wallet that deployed the contract to authorize new issuers. Anyone can verify documents without a wallet.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ===================== 4. LIVE FEED ===================== */}
      <section id="feed" className="scroll-mt-24 mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Live on-chain activity</h2>
            <p className="mt-3 text-base leading-relaxed text-gray-600">
              The latest registrations and revocations, read straight from the contract&apos;s event log.
            </p>
          </div>
          <button onClick={() => loadFeed()} disabled={feedLoading || !configured} className="btn-outline inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm">
            {feedLoading ? <Spinner /> : <Icon className="h-4 w-4"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" /></Icon>}
            Refresh
          </button>
        </div>

        {showingSamples && (
          <p className="mb-4 rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-800 ring-1 ring-indigo-600/15">
            {configured
              ? feedLoading ? "Loading events from the contract..." : "No registrations found yet. These are sample entries. Register the sample file above to create the first real one."
              : "These are sample entries. Connect a deployed contract to see live events."}
          </p>
        )}

        <div className="card overflow-hidden">
          <div className="hidden grid-cols-[120px_1.4fr_1.2fr_150px_130px_90px] gap-4 border-b border-gray-900/5 bg-gray-50 px-6 py-3 text-xs font-semibold text-gray-500 md:grid">
            <span>Event</span><span>Label</span><span>Document hash</span><span>Issuer / actor</span><span>When</span><span>Proof</span>
          </div>
          <ul className="divide-y divide-gray-900/5">
            {feedRows.map((r, i) => (
              <li key={`${r.hash}-${i}`} className="grid gap-2 px-6 py-4 text-sm md:grid-cols-[120px_1.4fr_1.2fr_150px_130px_90px] md:items-center md:gap-4">
                <span><Badge tone={r.kind === "registered" ? "good" : "bad"}>{r.kind === "registered" ? "Registered" : "Revoked"}</Badge></span>
                <span className="truncate font-medium">{r.label || "Unlabeled record"}{r.sample && <span className="ml-2 text-xs font-normal text-gray-400">sample</span>}</span>
                <button onClick={() => copy(r.hash, "Hash copied")} className="truncate text-left font-mono text-xs text-gray-600 hover:text-indigo-600" title="Click to copy full hash">{shortHash(r.hash)}</button>
                <span className="font-mono text-xs text-gray-600" title={r.actor}>{short(r.actor)}</span>
                <span className="text-xs text-gray-500">{r.time}</span>
                <span>
                  {r.tx && explorer ? (
                    <a className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 underline underline-offset-2" href={`${explorer}/tx/${r.tx}`} target="_blank" rel="noreferrer">Etherscan</a>
                  ) : <span className="text-xs text-gray-400">n/a</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ===================== 5. USE CASES ===================== */}
      <section id="use-cases" className="scroll-mt-24 mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <SectionHead title="Where tamper-proof verification matters">
          Anywhere a document&apos;s authenticity decides money, safety or trust, a public fingerprint beats a trusted PDF.
        </SectionHead>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              t: "Academic degrees",
              d: "Fake diplomas cost employers time and honest graduates credibility. Universities seal each degree once; recruiters verify in seconds without emailing a registrar.",
              k: "Seals: diploma and transcript hashes",
              icon: <><path d="M12 3 2 8l10 5 10-5-10-5Z" /><path d="M6 10.5V15c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5M22 8v6" /></>,
              c: "bg-indigo-50 text-indigo-600",
            },
            {
              t: "Legal contracts",
              d: "A signed contract is only useful if nobody can quietly edit clause 7. A sealed hash proves the exact text existed at a given time and has not changed.",
              k: "Seals: final signed agreements",
              icon: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h4" /></>,
              c: "bg-emerald-50 text-emerald-600",
            },
            {
              t: "Medical records",
              d: "Lab results and prescriptions must be unaltered to be trusted. Only the fingerprint goes on-chain, so patient data stays private while integrity stays provable.",
              k: "Seals: report fingerprints, never the record",
              icon: <><path d="M12 21s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9Z" /><path d="M12 9.5v5M9.5 12h5" /></>,
              c: "bg-indigo-50 text-indigo-600",
            },
            {
              t: "Supply chain certificates",
              d: "Organic, safety and origin certificates are routinely forged. Regulators seal them, and buyers or customs officers can check a shipment's paperwork independently.",
              k: "Seals: origin and inspection certificates",
              icon: <><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" /><path d="m3 8 9 5 9-5M12 13v8" /></>,
              c: "bg-emerald-50 text-emerald-600",
            },
          ].map((u) => (
            <article key={u.t} className="card flex flex-col p-6">
              <div className={`grid h-12 w-12 place-items-center rounded-2xl ${u.c}`}><Icon className="h-6 w-6">{u.icon}</Icon></div>
              <h3 className="mt-5 font-display text-lg font-bold">{u.t}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-gray-600">{u.d}</p>
              <p className="mt-4 border-t border-gray-900/5 pt-3 text-xs font-medium text-gray-500">{u.k}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ===================== 6. ARCHITECTURE + COMPARISON ===================== */}
      <section id="architecture" className="scroll-mt-24 mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <SectionHead title="How it works, and why blockchain">
          A normal database could store these hashes too. Here is what changes when the registry lives on a public chain.
        </SectionHead>

        <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr]">
          {[
            ["Your browser", "Computes SHA-256 with crypto.subtle. Only the 32-byte hash is ever used.", "text-indigo-600 bg-indigo-50"],
            ["MetaMask", "Signs the transaction. Your key never touches the website.", "text-emerald-600 bg-emerald-50"],
            ["Verifier.sol", "Stores hash, issuer, time and status. Enforces issuer and owner roles.", "text-indigo-600 bg-indigo-50"],
            ["Etherscan", "Anyone can inspect events and transactions as independent proof.", "text-emerald-600 bg-emerald-50"],
          ].flatMap(([t, d, c], i, arr) => {
            const node = (
              <div key={t} className="card p-5">
                <span className={`inline-grid h-8 w-8 place-items-center rounded-lg text-sm font-bold ${c}`}>{i + 1}</span>
                <h3 className="mt-3 font-display font-bold">{t}</h3>
                <p className="mt-1 text-sm leading-relaxed text-gray-600">{d}</p>
              </div>
            );
            return i < arr.length - 1
              ? [node, <div key={`a${i}`} className="hidden place-items-center text-xl text-gray-300 md:grid" aria-hidden="true">&rarr;</div>]
              : [node];
          })}
        </div>

        <div className="card mt-8 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-gray-900/5 bg-gray-50 text-xs font-semibold text-gray-500">
                <th className="px-6 py-3.5">Challenge criterion</th>
                <th className="px-6 py-3.5">Centralized database</th>
                <th className="bg-indigo-50/60 px-6 py-3.5 text-indigo-700">ProofMark on Ethereum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-900/5">
              {[
                ["Tamper resistance", "An admin or attacker can edit or delete rows.", "Append-only. A registered hash can never be overwritten."],
                ["Availability", "Down when the issuer's server is down or the institution closes.", "Lives on a public network. Verification still works."],
                ["Independent verification", "Must trust the issuer's API and website.", "Anyone can read the contract with any RPC. No permission needed."],
                ["Audit trail", "Private logs the operator controls.", "Every issue and revoke is a public, timestamped event."],
                ["Privacy", "Often requires uploading the document.", "Only a hash is stored. The file never leaves the device."],
                ["Access control", "Application-level checks, hidden from users.", "Role checks (owner / issuer) are public, readable code."],
              ].map(([a, b, c]) => (
                <tr key={a}>
                  <td className="px-6 py-4 font-semibold text-gray-900">{a}</td>
                  <td className="px-6 py-4 text-gray-600"><span className="mr-2 text-red-500" aria-hidden="true">&#10007;</span>{b}</td>
                  <td className="bg-indigo-50/30 px-6 py-4 text-gray-800"><span className="mr-2 text-emerald-500" aria-hidden="true">&#10003;</span>{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ===================== FOOTER ===================== */}
      <footer className="mt-10 border-t border-gray-900/5 bg-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.3fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-2.5"><Logo className="h-8 w-8" /><span className="font-display text-lg font-bold">ProofMark</span></div>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-gray-600">
              Cryptographic proof for any document. Hashes are computed locally, sealed on Ethereum, and verifiable by anyone.
            </p>
          </div>
          <div className="text-sm">
            <h4 className="font-semibold text-gray-900">Contract</h4>
            <dl className="mt-3 grid gap-3">
              <div>
                <dt className="text-xs text-gray-500">Address</dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs">
                  {configured ? (
                    <>
                      <span className="break-all">{CONTRACT_ADDRESS}</span>
                      <button onClick={() => copy(CONTRACT_ADDRESS, "Contract address copied")} className="rounded-full px-2 py-0.5 font-sans text-xs font-semibold text-indigo-600 hover:bg-indigo-50">Copy</button>
                    </>
                  ) : <span className="text-gray-400">Not deployed yet</span>}
                </dd>
              </div>
              <div><dt className="text-xs text-gray-500">Network</dt><dd className="mt-0.5 font-medium">{TARGET_CHAIN_ID === 11155111 ? "Sepolia Testnet" : TARGET.name}</dd></div>
              {configured && explorer && (
                <div><a className="font-semibold text-indigo-600 underline underline-offset-2" href={`${explorer}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer">Open on Etherscan</a></div>
              )}
            </dl>
          </div>
          <div className="text-sm">
            <h4 className="font-semibold text-gray-900">Explore</h4>
            <ul className="mt-3 grid gap-2">
              {navLinks.map(([name, href]) => (
                <li key={href}><a className="text-gray-600 hover:text-indigo-600" href={href}>{name}</a></li>
              ))}
            </ul>
          </div>
        </div>
        <div className="border-t border-gray-900/5">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-gray-500 sm:px-6">
            <span>Built for ACM Web3 Challenge</span>
            <span>Testnet demo. Never use real funds or sensitive documents.</span>
          </div>
        </div>
      </footer>

      <Toasts toasts={toasts} close={closeToast} explorer={explorer} />
    </div>
  );
}
