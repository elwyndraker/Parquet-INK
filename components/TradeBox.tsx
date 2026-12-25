"use client";

import { useEffect, useState } from "react";
import { encodeFunctionData, formatUnits, parseUnits, zeroAddress, type Address } from "viem";
import { Loader } from "./Loader";
import { browserClient, useWallet } from "./Wallet";
import { HOOKIT_CREATOR_BPS, HOOKIT_BASE_BPS, type LaunchpadId, LAUNCHPADS } from "@/lib/launchpads";
import { hookitHops, hookitRouterAbi, HOOKIT_ROUTER } from "./hookitTrade";
import { erc20Abi, QUOTER, quoterAbi, ROUTER, routerAbi } from "./kraktTrade";

const SLIPPAGE_BPS = 200n;
/** platformFee and moveBps are null on Hookit: its router only answers with the amount out, all fees included. */
type Quote = { out: bigint; platformFee: bigint | null; moveBps: bigint | null; complete: boolean };
/** Quoting needs no wallet: any address works, it is only a simulation. */
const NOBODY = "0x000000000000000000000000000000000000dEaD" as Address;

/** Buy or sell the coin in its Krakt or Hookit pool (Uniswap v4 on Ink), straight from the creator's or trader's wallet. */
export function TradeBox({ coin, symbol, feeBps, launchpad, launchpadId, launchedAt, onTraded }: {
  coin: string; symbol: string; feeBps: number; launchpad: LaunchpadId; launchpadId: string | null; launchedAt: number; onTraded: () => void;
}) {
  const onHookit = launchpad === "hookit";
  const router = onHookit ? HOOKIT_ROUTER : ROUTER;
  const { address, connect, sendTx } = useWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [noQuote, setNoQuote] = useState(false);
  const [bal, setBal] = useState<{ eth: bigint; coin: bigint }>({ eth: 0n, coin: 0n });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  let amountIn = 0n;
  try { amountIn = amount ? parseUnits(amount, 18) : 0n; } catch {}

  async function refreshBalances() {
    if (!address) return;
    const [eth, c] = await Promise.all([
      browserClient.getBalance({ address: address as Address }),
      browserClient.readContract({ address: coin as Address, abi: erc20Abi, functionName: "balanceOf", args: [address as Address] }),
    ]);
    setBal({ eth, coin: c });
  }
  useEffect(() => { refreshBalances().catch(() => {}); const t = setInterval(() => refreshBalances().catch(() => {}), 15_000); return () => clearInterval(t); }, [address, coin]); // eslint-disable-line react-hooks/exhaustive-deps

  async function getQuote(who: Address): Promise<Quote> {
    if (onHookit) {
      const [cin, cout] = side === "buy" ? [zeroAddress, coin as Address] : [coin as Address, zeroAddress];
      const { result } = await browserClient.simulateContract({ account: who, address: HOOKIT_ROUTER, abi: hookitRouterAbi, functionName: "quoteExactIn", args: [cin, cout, amountIn, hookitHops(launchpadId!), who, deadline()] });
      return { out: result, platformFee: null, moveBps: null, complete: true };
    }
    const q = await browserClient.readContract({ address: QUOTER, abi: quoterAbi, functionName: side === "buy" ? "quoteBuy" : "quoteSell", args: [coin as Address, amountIn] });
    return { out: q.amountOut, platformFee: q.platformFee, moveBps: q.priceMoveBps, complete: q.complete };
  }

  useEffect(() => {
    setQuote(null); setNoQuote(false);
    if (amountIn === 0n) return;
    let stop = false;
    const t = setTimeout(() => {
      getQuote((address as Address | null) ?? NOBODY).then((q) => { if (!stop) setQuote(q); }).catch(() => { if (!stop) setNoQuote(true); });
    }, 250);
    return () => { stop = true; clearTimeout(t); };
  }, [amount, side, coin, address]); // eslint-disable-line react-hooks/exhaustive-deps

  const minOut = quote ? (quote.out * (10_000n - SLIPPAGE_BPS)) / 10_000n : 0n;
  const presets = side === "buy" ? ["0.005", "0.01", "0.05", "0.1"] : ["25", "50", "75", "100"];
  const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 300);

  async function trade() {
    setMsg(null);
    try {
      const me = address ?? (await connect());
      if (!me || amountIn === 0n || !quote) return;
      if (!quote.complete) throw new Error("The pool can't fill that whole amount. Try less.");
      if (side === "sell") {
        const allowance = await browserClient.readContract({ address: coin as Address, abi: erc20Abi, functionName: "allowance", args: [me as Address, router] });
        if (allowance < amountIn) {
          setBusy(`Allow the ${LAUNCHPADS[launchpad].name} router to sell your ${symbol}…`);
          await sendTx({ to: coin, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [router, amountIn] }) });
        }
      }
      setBusy("Confirm in your wallet…");
      const data = onHookit
        ? encodeFunctionData({ abi: hookitRouterAbi, functionName: "swapExactIn", args: [side === "buy" ? zeroAddress : (coin as Address), side === "buy" ? (coin as Address) : zeroAddress, amountIn, minOut, hookitHops(launchpadId!), me as Address, me as Address, deadline()] })
        : side === "buy"
        ? encodeFunctionData({ abi: routerAbi, functionName: "buyExactInput", args: [coin as Address, amountIn, minOut, me as Address, deadline(), zeroAddress] })
        : encodeFunctionData({ abi: routerAbi, functionName: "sellExactInput", args: [coin as Address, amountIn, minOut, me as Address, deadline()] });
      await sendTx({ to: router, data, value: side === "buy" ? amountIn : 0n });
      setMsg({ ok: true, text: side === "buy" ? `Bought about ${fmt(quote.out)} ${symbol}` : `Sold for about ${fmt(quote.out)} ETH` });
      setAmount("");
      await refreshBalances();
      onTraded();
    } catch (e) {
      const m = (e as Error).message ?? "";
      setMsg({ ok: false, text: /rejected|denied/i.test(m) ? "Cancelled in your wallet." : m.slice(0, 200) });
    } finally { setBusy(null); }
  }

  return (
    <section className="card" aria-label="Trade" style={{ padding: 16 }}>
      <div className="stack">
        <div className="tabs" role="group" aria-label="Buy or sell" style={{ width: "100%" }}>
          {(["buy", "sell"] as const).map((s) => (
            <button key={s} type="button" className="pill" aria-pressed={side === s} onClick={() => { setSide(s); setAmount(""); }} style={{ flex: 1, minHeight: 42, fontSize: 15 }}>{s === "buy" ? "Buy" : "Sell"}</button>
          ))}
        </div>
        <label className="lbl" htmlFor="amt" style={{ margin: 0 }}>You pay</label>
        <div style={{ display: "flex", alignItems: "center", border: "1px solid var(--line-2)", borderRadius: "var(--r-sm)", padding: "0 14px", background: "var(--panel)" }}>
          <input id="amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.0"
            style={{ flex: "1 1 auto", minWidth: 0, border: 0, background: "transparent", font: "700 24px var(--mono)", padding: "12px 0", outline: "none" }} />
          <strong>{side === "buy" ? "ETH" : symbol}</strong>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>
          {presets.map((v) => (
            <button key={v} type="button" className="chip" style={{ justifyContent: "center", minHeight: 32 }} onClick={() => setAmount(side === "buy" ? v : formatUnits((bal.coin * BigInt(v)) / 100n, 18))}>{side === "buy" ? v : `${v}%`}</button>
          ))}
        </div>
        <div className="well stack" style={{ gap: 6 }}>
          <div className="kv"><span>You get about</span><span>{quote ? `${fmt(quote.out)} ${side === "buy" ? symbol : "ETH"}` : "—"}</span></div>
          <div className="kv"><span>Coin fee (to holders)</span><span>{feeBps / 100}%</span></div>
          <div className="kv"><span>{LAUNCHPADS[launchpad].name} fee</span><span>{onHookit ? `${(HOOKIT_BASE_BPS - HOOKIT_CREATOR_BPS) / 100}%` : quote?.platformFee != null && amountIn ? `${fmt(quote.platformFee)} ETH` : "—"}</span></div>
          {!onHookit && <div className="kv"><span>Price move</span><span>{quote?.moveBps != null ? `${(Number(quote.moveBps) / 100).toFixed(2)}%` : "—"}</span></div>}
          <div className="kv"><span>Max slippage</span><span>2%</span></div>
          {address && <div className="kv"><span>Your balance</span><span>{side === "buy" ? `${fmt(bal.eth)} ETH` : `${fmt(bal.coin)} ${symbol}`}</span></div>}
        </div>
        {noQuote && <div className="notice" role="status">No price for this amount right now. It may be more than the pool can fill.</div>}
        {onHookit && side === "buy" && Date.now() / 1000 - launchedAt < 45 && <div className="notice" suppressHydrationWarning>This coin just launched. If it has anti-snipe on, buys pay an extra tax that fades over the first 30 seconds.</div>}
        {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
        {busy && <div className="notice lav with-loader" role="status"><Loader label={null} />{busy}</div>}
        <button type="button" className={`btn big ${side === "sell" ? "sell" : ""}`} disabled={!!busy || (address !== null && (amountIn === 0n || !quote))} onClick={trade}>
          {address ? `${side === "buy" ? "Buy" : "Sell"} ${symbol}` : "Connect wallet"}
        </button>
      </div>
    </section>
  );
}

function fmt(v: bigint) {
  const n = Number(formatUnits(v, 18));
  if (n === 0) return "0";
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1) return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
  return n.toPrecision(4);
}
