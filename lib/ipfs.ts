// Coin images are pinned on IPFS (see lib/metadata.ts), and public gateways
// such as ipfs.io rate-limit hard (429) and leave the image blank. Pages load
// images from /api/coin-image/<coin> instead, which fetches them through these
// gateways in order and caches the result.
export const IPFS_GATEWAYS = [
  "https://pump.mypinata.cloud/ipfs/",
  "https://ipfs.filebase.io/ipfs/",
  "https://gateway.pinata.cloud/ipfs/",
  "https://ipfs.io/ipfs/",
];

/** The CID and path of an IPFS link in any common form, or null for a link that is not IPFS. */
export function ipfsPath(url: string): string | null {
  const scheme = url.match(/^ipfs:\/\/(?:ipfs\/)?(.+)$/i);
  if (scheme) return scheme[1];
  const subdomain = url.match(/^https?:\/\/([a-z0-9]+)\.ipfs\.[^/]+\/?(.*)$/i);
  if (subdomain) return subdomain[2] ? `${subdomain[1]}/${subdomain[2]}` : subdomain[1];
  const gateway = url.match(/^https?:\/\/[^/]+\/ipfs\/(.+)$/i);
  return gateway ? gateway[1] : null;
}

/** Where pages load a coin's image from. */
export const coinImageUrl = (coin: string, stored: string | null): string | null => (stored ? `/api/coin-image/${coin}` : null);
