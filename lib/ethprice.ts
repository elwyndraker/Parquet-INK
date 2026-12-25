// ETH/USD from Coinbase's and Kraken's public spot prices, which must agree.
const MAX_DISAGREEMENT = 0.05;

let cache: { price: number; at: number } | undefined;

async function fromCoinbase(): Promise<number> {
  const res = await fetch("https://api.coinbase.com/v2/prices/ETH-USD/spot", { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Coinbase price request failed: ${res.status}`);
  const json = (await res.json()) as { data?: { amount?: string } };
  return Number(json.data?.amount);
}

async function fromKraken(): Promise<number> {
  const res = await fetch("https://api.kraken.com/0/public/Ticker?pair=ETHUSD", { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Kraken price request failed: ${res.status}`);
  const json = (await res.json()) as { result?: Record<string, { c?: string[] }> };
  const pair = Object.values(json.result ?? {})[0];
  return Number(pair?.c?.[0]);
}

export async function getEthUsd(maxAgeMs = 30_000): Promise<number> {
  if (cache && Date.now() - cache.at < maxAgeMs) return cache.price;
  const results = await Promise.allSettled([fromCoinbase(), fromKraken()]);
  const prices = results.flatMap((r) => (r.status === "fulfilled" && r.value > 0 && Number.isFinite(r.value) ? [r.value] : []));
  if (!prices.length) throw new Error("no ETH/USD price source is available");
  // With both sources up, a large gap means one of them is wrong: stop rather than guess.
  if (prices.length === 2 && Math.abs(prices[0] - prices[1]) / Math.min(...prices) > MAX_DISAGREEMENT) {
    throw new Error(`ETH/USD sources disagree: ${prices[0]} vs ${prices[1]}`);
  }
  const price = prices.reduce((a, b) => a + b, 0) / prices.length;
  cache = { price, at: Date.now() };
  return price;
}
