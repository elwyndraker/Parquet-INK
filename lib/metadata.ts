// Pins a coin's image and metadata JSON to IPFS; the JSON's ipfs:// link is
// the metadata URI the launch (Krakt or Hookit) fixes on the coin. With PINATA_JWT set they
// go to your own Pinata account, in the layout krakt.fun writes and reads
// (website, X and Telegram at the top level and under `extensions`).
// Otherwise they go to METADATA_UPLOAD_URL, which defaults to pump.fun's
// public IPFS endpoint (it pins any image; nothing about the coin is created
// on pump.fun). Its JSON also keeps name, symbol, description, image, website,
// twitter and telegram at the top level, which Krakt and Hookit read too.
const METADATA_UPLOAD_URL = process.env.METADATA_UPLOAD_URL || "https://pump.fun/api/ipfs";
const PINATA = "https://api.pinata.cloud/pinning";

export type CoinMetadata = {
  name: string;
  symbol: string;
  description: string;
  website: string | null;
  twitter: string | null;
  telegram: string | null;
};

async function pinata(image: File, meta: CoinMetadata, jwt: string): Promise<{ metadataUri: string; imageUrl: string }> {
  const headers = { authorization: `Bearer ${jwt}` };
  const file = new FormData();
  file.append("file", image, image.name || "image");
  const res = await fetch(`${PINATA}/pinFileToIPFS`, { method: "POST", headers, body: file, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`image upload failed (${res.status})`);
  const imageUrl = `ipfs://${((await res.json()) as { IpfsHash: string }).IpfsHash}`;

  const json = {
    name: meta.name,
    symbol: meta.symbol,
    description: meta.description,
    image: imageUrl,
    ...(meta.website && { external_url: meta.website, external_link: meta.website, website: meta.website }),
    ...(meta.twitter && { twitter: meta.twitter }),
    ...(meta.telegram && { telegram: meta.telegram }),
    extensions: {
      ...(meta.website && { website: meta.website }),
      ...(meta.twitter && { twitter: meta.twitter }),
      ...(meta.telegram && { telegram: meta.telegram }),
    },
  };
  const res2 = await fetch(`${PINATA}/pinJSONToIPFS`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ pinataContent: json, pinataMetadata: { name: `${meta.symbol}.json` } }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res2.ok) throw new Error(`metadata upload failed (${res2.status})`);
  return { metadataUri: `ipfs://${((await res2.json()) as { IpfsHash: string }).IpfsHash}`, imageUrl };
}

async function uploadEndpoint(image: File, meta: CoinMetadata): Promise<{ metadataUri: string; imageUrl: string | null }> {
  const upload = new FormData();
  upload.append("file", image, image.name || "image");
  upload.append("name", meta.name);
  upload.append("symbol", meta.symbol);
  upload.append("description", meta.description);
  upload.append("twitter", meta.twitter ?? "");
  upload.append("telegram", meta.telegram ?? "");
  upload.append("website", meta.website ?? "");
  upload.append("showName", "true");
  const res = await fetch(METADATA_UPLOAD_URL, { method: "POST", body: upload, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`metadata upload failed (${res.status})`);
  const json = (await res.json()) as { metadataUri?: string; metadata?: { image?: string } };
  if (!json.metadataUri) throw new Error("metadata upload returned no URI");
  return { metadataUri: json.metadataUri, imageUrl: json.metadata?.image ?? null };
}

export function pinCoinMetadata(image: File, meta: CoinMetadata) {
  const jwt = process.env.PINATA_JWT?.trim();
  return jwt ? pinata(image, meta, jwt) : uploadEndpoint(image, meta);
}
