/**
 * Protocols: what a coin's fees are used for. Picked once at launch, written into the coin's
 * on-chain description (like the reward basket) so anyone can verify it, and fixed for life.
 *
 * "rewards" is the original PARQUET model (the pot buys stocks for holders). Everything else is
 * an opt-in protocol listed on /protocols.
 */
export type ProtocolId = "rewards" | "flywheel";

export type ProtocolInfo = {
  id: Exclude<ProtocolId, "rewards">;
  name: string;
  tagline: string;
  steps: string[];
  stockRewards: boolean;
  status: "live" | "soon";
};

export const PROTOCOLS: ProtocolInfo[] = [
  {
    id: "flywheel",
    name: "Flywheel",
    tagline: "Every trade buys the coin back and burns it forever.",
    steps: [
      "Every trade of the coin pays its fee in ETH, straight to the coin's own fee wallet.",
      "On a random 5–10 minute clock, that ETH buys the coin in its own Uniswap v4 pool on Ink.",
      "Every token bought is burned with the coin's own burn(), so the total supply shrinks for good.",
      "Every buy and every burn is a public transaction you can check on Ink's explorer.",
    ],
    stockRewards: false,
    status: "live",
  },
];

export const protocolInfo = (id: string) => PROTOCOLS.find((p) => p.id === id);

export const PROTOCOL_TAG = "Protocol:";

/** Line written into the on-chain description, e.g. "Protocol: Flywheel (fees buy back $X and burn it)". */
export function protocolLine(id: ProtocolId, symbol: string) {
  if (id === "flywheel") return `${PROTOCOL_TAG} Flywheel (fees buy back $${symbol} and burn it)`;
  return "";
}

/** Reads the protocol back from a coin's description. No tag = the original stock rewards. */
export function parseProtocol(description: string): ProtocolId {
  const line = description.split("\n").find((l) => l.trim().startsWith(PROTOCOL_TAG));
  if (!line) return "rewards";
  const name = line.trim().slice(PROTOCOL_TAG.length).trim().split(/[\s(]/)[0].toLowerCase();
  return PROTOCOLS.some((p) => p.id === name) ? (name as ProtocolId) : "rewards";
}

/** Strip the machine-readable lines (reward basket, protocol) from a description shown to people. */
export const isTagLine = (line: string) => /^(Rewards|Protocol):/.test(line.trim());
