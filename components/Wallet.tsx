"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPublicClient, http, type Hex } from "viem";
import { ink } from "viem/chains";

/** Ink mainnet (Kraken's OP Stack L2). */
const CHAIN_ID = 57073;
const CHAIN_HEX = "0x" + CHAIN_ID.toString(16);
const RPC = process.env.NEXT_PUBLIC_RPC_URL || "https://rpc-gel.inkonchain.com";
const EXPLORER = "https://explorer.inkonchain.com";

export const browserClient = createPublicClient({ chain: ink, transport: http(RPC), batch: { multicall: true } });

type Eth = {
  request: (a: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (e: string, f: (...a: unknown[]) => void) => void;
  removeListener?: (e: string, f: (...a: unknown[]) => void) => void;
};
const eth = (): Eth | undefined => (typeof window !== "undefined" ? (window as unknown as { ethereum?: Eth }).ethereum : undefined);

type Ctx = {
  address: string | null;
  connect: () => Promise<string | null>;
  disconnect: () => void;
  sendTx: (tx: { to: string; data?: string; value?: string | bigint }) => Promise<Hex>;
  error: string | null;
};
const WalletCtx = createContext<Ctx | null>(null);

async function ensureChain(p: Eth) {
  const id = (await p.request({ method: "eth_chainId" })) as string;
  if (parseInt(id, 16) === CHAIN_ID) return;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
  } catch {
    await p.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: CHAIN_HEX, chainName: "Ink", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: [RPC], blockExplorerUrls: [EXPLORER] }],
    });
  }
}

// Browser wallets have no real "disconnect": the site stays authorised until the user revokes it.
// We remember the choice so a reload doesn't silently reconnect, and ask the wallet to revoke where it can.
const OFF_KEY = "parquet-ink:wallet-disconnected";
const isOff = () => { try { return localStorage.getItem(OFF_KEY) === "1"; } catch { return false; } };
const setOff = (v: boolean) => { try { v ? localStorage.setItem(OFF_KEY, "1") : localStorage.removeItem(OFF_KEY); } catch {} };

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const p = eth();
    if (!p) return;
    const first = (a: unknown) => ((a as string[])?.[0] ?? null)?.toLowerCase() ?? null;
    if (!isOff()) p.request({ method: "eth_accounts" }).then((a) => setAddress(first(a))).catch(() => {});
    const onAccounts = (a: unknown) => { if (!isOff()) setAddress(first(a)); };
    p.on?.("accountsChanged", onAccounts);
    return () => p.removeListener?.("accountsChanged", onAccounts);
  }, []);

  const connect = useCallback(async () => {
    const p = eth();
    if (!p) { setError("No wallet found. Install MetaMask, Rabby or another browser wallet."); return null; }
    try {
      const a = ((await p.request({ method: "eth_requestAccounts" })) as string[])[0]?.toLowerCase() ?? null;
      await ensureChain(p);
      setOff(false);
      setAddress(a); setError(null);
      return a;
    } catch (e) { setError((e as Error).message); return null; }
  }, []);

  const disconnect = useCallback(() => {
    setOff(true);
    setAddress(null);
    setError(null);
    // MetaMask and some others support revoking; the rest ignore it, which is fine.
    eth()?.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(() => {});
  }, []);

  const sendTx = useCallback(async (tx: { to: string; data?: string; value?: string | bigint }) => {
    const p = eth();
    if (!p) throw new Error("No wallet found");
    const from = address ?? (await connect());
    if (!from) throw new Error("Wallet not connected");
    await ensureChain(p);
    const value = tx.value ? "0x" + BigInt(tx.value).toString(16) : "0x0";
    const hash = (await p.request({ method: "eth_sendTransaction", params: [{ from, to: tx.to, data: tx.data ?? "0x", value }] })) as Hex;
    const r = await browserClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (r.status !== "success") throw new Error("Transaction failed on-chain");
    return hash;
  }, [address, connect]);

  return <WalletCtx.Provider value={{ address, connect, disconnect, sendTx, error }}>{children}</WalletCtx.Provider>;
}

export function useWallet() {
  const c = useContext(WalletCtx);
  if (!c) throw new Error("useWallet outside WalletProvider");
  return c;
}

export function ConnectButton() {
  const { address, connect, disconnect, error } = useWallet();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!address) {
    return (
      <span>
        <button className="btn navlink keep" data-goo="lav" type="button" onClick={() => connect()} style={{ minHeight: 46 }} title={error ?? undefined}>
          Connect
        </button>
      </span>
    );
  }

  const item = { display: "block", width: "100%", textAlign: "left" as const, padding: "10px 14px", background: "none", border: 0, font: "600 14px var(--sans)", color: "var(--text)", cursor: "pointer", borderRadius: "var(--r-sm)" };
  return (
    <span ref={box} style={{ position: "relative" }}>
      <button className="btn navlink keep mono" data-goo="lav" type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} style={{ minHeight: 46 }}>
        {`${address.slice(0, 6)}…${address.slice(-4)}`} <span aria-hidden>▾</span>
      </button>
      {open && (
        <span role="menu" className="card" style={{ position: "absolute", right: 0, top: "calc(100% + 12px)", zIndex: 50, minWidth: 200, padding: 6, display: "block", boxShadow: "var(--shadow)" }}>
          <button role="menuitem" type="button" style={item} onClick={() => { navigator.clipboard?.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }).catch(() => {}); }}>
            {copied ? "Copied" : "Copy address"}
          </button>
          <a role="menuitem" style={{ ...item, textDecoration: "none" }} href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
            View on explorer ↗
          </a>
          <button role="menuitem" type="button" style={{ ...item, color: "var(--bad)" }} onClick={() => { setOpen(false); disconnect(); }}>
            Disconnect
          </button>
        </span>
      )}
    </span>
  );
}
