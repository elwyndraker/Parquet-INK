import type { Address, TransactionReceipt } from "viem";
import * as hookit from "./hookit";
import * as krakt from "./krakt";
import { launchpadOf } from "./launchpads";

/** What the worker and the registry need from a launchpad. lib/krakt.ts and lib/hookit.ts each provide it. */
export type Pad = {
  launchBlocker(projectFeeBps?: number): Promise<string | null>;
  launchCall(p: krakt.LaunchParams & hookit.HookitLaunchParams): Promise<krakt.Call>;
  launchedIn(receipt: TransactionReceipt): krakt.Launched | null;
  /** `launchBlock` is used where the launchpad does not record it itself. */
  readLaunch(token: Address, launchBlock?: number): Promise<krakt.Launch | null>;
  payoutProblem(launch: krakt.Launch, feeWallet: Address): Promise<string | null>;
  priceEth(launch: krakt.Launch): Promise<number>;
  unclaimedFees(launch: krakt.Launch, feeWallet: Address): Promise<bigint>;
  claimCall(launch: krakt.Launch, feeWallet: Address): krakt.Call;
  paidIn(receipt: TransactionReceipt, token: Address, feeWallet: Address): krakt.Payout[];
  buyCall(p: { launch: krakt.Launch; recipient: Address; wei: bigint; slippagePct: number }): Promise<(krakt.Call & { quoted: bigint }) | null>;
  protocolOwners(launch: krakt.Launch | null): Address[];
};

const kraktPad: Pad = { ...krakt, priceEth: async (l) => (await krakt.fetchCoinState(l.token)).priceEth };
export const padOf = (launchpad: string | null | undefined): Pad => (launchpadOf(launchpad) === "hookit" ? hookit : kraktPad);
