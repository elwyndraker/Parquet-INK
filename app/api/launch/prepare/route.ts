import { NextResponse } from "next/server";
import { BaseError, formatEther, isAddress, parseEther, type Address } from "viem";
import { publicClient } from "@/lib/chain";
import { basketLine, createLaunch, type LaunchData } from "@/lib/coins";
import { hasDb } from "@/lib/db";
import { hookitTerms, launchCall } from "@/lib/hookit";
import { HOOKIT_CREATOR_BPS, HOOKIT_TAX_OPTIONS, isLaunchpad, LAUNCHPADS } from "@/lib/launchpads";
import { padOf } from "@/lib/pads";
import { pinCoinMetadata } from "@/lib/metadata";
import { protocolInfo, protocolLine, type ProtocolId } from "@/lib/protocols";
import { ready } from "@/lib/ready";
import { isPaused, rules } from "@/lib/settings";
import { offeredTokens } from "@/lib/tokens";

export const runtime = "nodejs";

// The launch form only accepts these, and SVG is left out on purpose: served from this origin it could run script.
const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_IMAGE = 4 * 1024 * 1024;
const MAX_FIRST_BUY = parseEther("5");

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const url = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  try { const u = new URL(s); return u.protocol === "https:" || u.protocol === "http:" ? u.toString().slice(0, 200) : null; } catch { return null; }
};

/**
 * Step 1 of a launch. Checks the form, pins the image and metadata on IPFS, reserves a fee wallet
 * and says how much ETH to send it. The creator then sends that ETH (step 2, /api/launch/paid), and
 * the worker launches the coin from that fee wallet, on Krakt or Hookit.
 */
export async function POST(req: Request) {
  if (!hasDb) return bad("Launching is off: the site has no database yet.", 503);
  const form = await req.formData().catch(() => null);
  if (!form) return bad("Invalid request");
  await ready();
  if (await isPaused()) return bad("Launches are paused for a moment. Try again soon.", 503);
  const R = rules();

  const creator = String(form.get("creator") ?? "");
  if (!isAddress(creator)) return bad("Connect your wallet first");
  const name = String(form.get("name") ?? "").trim();
  const symbol = String(form.get("symbol") ?? "").trim().toUpperCase();
  if (!name || name.length > 32) return bad("Name must be 1–32 characters");
  if (!/^[A-Z0-9]{1,10}$/.test(symbol)) return bad("Ticker must be 1–10 letters or numbers");
  const description = String(form.get("description") ?? "").trim().slice(0, 500);

  const requested = String(form.get("protocol") || "rewards");
  const info = requested === "rewards" ? null : protocolInfo(requested);
  if (requested !== "rewards" && info?.status !== "live") return bad("That protocol isn't available");
  const protocol = requested as ProtocolId;

  let basket: string[] = [];
  try { basket = info && !info.stockRewards ? [] : JSON.parse(String(form.get("basket") ?? "[]")); } catch { return bad("Invalid reward list"); }
  if (!Array.isArray(basket)) return bad("Invalid reward list");
  if (!info || info.stockRewards) {
    if (basket.length < 1 || basket.length > R.maxBasket) return bad(`Pick 1–${R.maxBasket} reward tokens`);
    if (new Set(basket).size !== basket.length) return bad("A reward token is listed twice");
    const offered = new Set((await offeredTokens()).map((t) => t.symbol));
    const missing = basket.find((s) => typeof s !== "string" || !offered.has(s));
    if (missing !== undefined) return bad(`${String(missing).slice(0, 12)} has no LP on Ink at the moment, so it can't be bought. Pick another reward`);
  }

  const launchpad = form.get("launchpad") ?? "krakt";
  if (!isLaunchpad(launchpad)) return bad("Unknown launchpad");
  const onHookit = launchpad === "hookit";
  const terms = onHookit ? await hookitTerms().catch(() => null) : null;
  if (onHookit && !terms) return bad("Hookit can't be reached right now. Try again in a minute.", 503);

  let projectFeeBps = Math.round(Number(form.get("feeBps")));
  if (onHookit) {
    if (!HOOKIT_TAX_OPTIONS.includes(projectFeeBps)) return bad("Pick one of the extra taxes listed");
    projectFeeBps += HOOKIT_CREATOR_BPS; // what reaches the pot: the tax plus the launching wallet's 0.6%
  } else if (!R.projectFeeOptions.includes(projectFeeBps)) return bad("The coin fee must be 1%, 2% or 3%");
  const antiSnipe = onHookit && form.get("antiSnipe") === "1", antiMev = onHookit && form.get("antiMev") === "1";
  const startCapUsd = terms ? terms.startCapUsd : Math.round(Number(form.get("startCapUsd")));
  if (!terms && !(startCapUsd >= R.minStartCapUsd && startCapUsd <= R.maxStartCapUsd)) return bad(`Starting market cap must be $${R.minStartCapUsd.toLocaleString()}–$${R.maxStartCapUsd.toLocaleString()}`);

  let firstBuyWei = 0n;
  try { const fb = String(form.get("firstBuy") ?? "").trim(); firstBuyWei = fb && Number(fb) > 0 ? parseEther(fb) : 0n; } catch { return bad("Invalid first-buy amount"); }
  if (firstBuyWei > MAX_FIRST_BUY) return bad(`First buy can be at most ${formatEther(MAX_FIRST_BUY)} ETH`);

  const image = form.get("image");
  if (!(image instanceof File) || !image.size) return bad("Add an image for your coin");
  if (!TYPES.includes(image.type)) return bad("Image must be PNG, JPG, WEBP or GIF");
  if (image.size > MAX_IMAGE) return bad("Image must be under 4 MB");

  const socials = { twitter: url(form.get("twitter")), telegram: url(form.get("telegram")), website: url(form.get("website")) };

  const blocker = await padOf(launchpad).launchBlocker(projectFeeBps).catch((e) => `${LAUNCHPADS[launchpad].name} can't be reached right now (${(e as Error).message.slice(0, 80)})`);
  if (blocker) return bad(blocker, 503);

  const charge = R.launchGasWei + (terms ? parseEther(terms.launchFeeEth) : 0n);
  const required = charge + firstBuyWei;
  const balance = await publicClient.getBalance({ address: creator as Address });
  if (balance < required) return bad(`Not enough ETH on Ink: the launch needs ${formatEther(required)} ETH plus a little gas`);

  // Dry run from the creator's wallet, which holds the ETH: a refused launch is caught before anyone pays.
  if (onHookit) {
    try {
      await launchCall({ name, symbol, uri: "ipfs://check", feeWallet: creator as Address, projectFeeBps, antiSnipe, antiMev, firstBuyWei });
    } catch (e) {
      const m = e instanceof BaseError ? e.shortMessage : (e as Error).message;
      return bad(m.startsWith("On Hookit") ? m : `Hookit would refuse this launch: ${m.slice(0, 160)}`);
    }
  }

  // Machine-readable lines go at the end, so the coin's rewards and protocol can be checked in its metadata.
  const onchainDescription = [description, basket.length ? basketLine(basket) : "", info ? protocolLine(protocol, symbol) : ""].filter(Boolean).join("\n\n");
  let pinned: { metadataUri: string; imageUrl: string | null };
  try {
    pinned = await pinCoinMetadata(image, { name, symbol, description: onchainDescription, website: socials.website, twitter: socials.twitter, telegram: socials.telegram });
  } catch (e) {
    return bad(`Couldn't upload the image: ${(e as Error).message}`, 502);
  }

  const data: LaunchData = {
    name, symbol, description, onchainDescription, metadataUri: pinned.metadataUri, image: pinned.imageUrl,
    socials: Object.fromEntries(Object.entries(socials).filter(([, v]) => v)) as Record<string, string>,
    basket, protocol, projectFeeBps, startCapUsd,
    launchpad, ...(onHookit && { antiSnipe, antiMev }),
  };
  const launch = await createLaunch({ creator: creator as Address, data, requiredWei: required, firstBuyWei });
  if (!launch) return bad("Every fee wallet is in use. Try again later.", 503);

  return NextResponse.json({ id: launch.id, feeWallet: launch.fee_wallet, value: required.toString(), valueEth: formatEther(required), firstBuyEth: formatEther(firstBuyWei), chargeEth: formatEther(charge) });
}
