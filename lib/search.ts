/**
 * One search rule for the site (board, launch picker, coins): ticker, name or contract address, any case.
 * Pasting a full explorer link works too: the 0x… address inside it is what gets searched.
 * No server imports, so client components can use it.
 */
export function searchTerm(q: string): string {
  const address = q.match(/0x[0-9a-fA-F]{40}/);
  return address ? address[0].toLowerCase() : q.trim().toLowerCase();
}

export const isAddressTerm = (term: string) => /^0x[0-9a-f]{40}$/.test(term);

/** Names people search for that aren't in the token's official name (xStock symbols end in x). */
const NICKNAMES: Record<string, string> = {
  SPCXX: "spacex space x", ANTX: "anthropic claude", TSMX: "tsmc", GOOGLX: "google alphabet", METAX: "facebook instagram",
  DJTX: "truth social trump", SPYX: "s&p sp500 s&p500", QQQX: "nasdaq", XYZX: "block square cash app", KBTC: "bitcoin btc",
  XAUT0: "gold tether gold", KHYPE: "hyperliquid hype", VCXX: "fundrise venture",
};

export function matches(term: string, t: { symbol: string; name: string; address?: string }): boolean {
  if (!term) return true;
  return t.symbol.toLowerCase().includes(term) || t.name.toLowerCase().includes(term) || !!t.address?.toLowerCase().includes(term)
    || !!NICKNAMES[t.symbol.toUpperCase()]?.includes(term);
}
