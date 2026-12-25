/**
 * HD layout of the worker phrase (m/44'/60'/0'/0/<index>).
 * Shared by the wallet generator and the worker, so the two can never disagree.
 */
export const SYSTEM_WALLETS = [
  { name: "Ops", index: 0, purpose: "Receives the operations share of every round" },
  { name: "Buyback", index: 1, purpose: "Receives the buyback share of every round" },
  { name: "Gas tank", index: 2, purpose: "Backup gas: tops up a fee wallet when its launch charge runs low. Funded by you" },
  { name: "Deployer", index: 3, purpose: "Can deploy the Disperse batch sender (already deployed on Ink, so normally unused)" },
  { name: "Protocol", index: 4, purpose: "Receives the protocol fee of every round (runs and improves the website)" },
] as const;

export type SystemWalletName = (typeof SYSTEM_WALLETS)[number]["name"];

export const FEE_WALLET_START = 10;
export const FEE_WALLET_COUNT = Number(process.env.FEE_WALLET_COUNT ?? 50);

export function systemIndex(name: SystemWalletName): number {
  return SYSTEM_WALLETS.find((w) => w.name === name)!.index;
}
