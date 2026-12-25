/**
 * Creates the platform's wallets once.
 *
 *   .secrets/worker.mnemonic  system wallets + the per-coin fee wallets (the worker loads this, or WORKER_MNEMONIC)
 *   .secrets/private-keys.txt every wallet's raw private key, for importing one into a wallet app
 *
 * Addresses (never secrets) are written to WALLETS.md. Refuses to run twice; --from-existing rebuilds the outputs.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { bytesToHex } from "viem";
import { english, generateMnemonic, mnemonicToAccount } from "viem/accounts";
import { FEE_WALLET_COUNT, FEE_WALLET_START, SYSTEM_WALLETS } from "../lib/wallet-layout.ts";

const SECRETS = ".secrets";
const WORKER_FILE = `${SECRETS}/worker.mnemonic`;
const KEYS_FILE = `${SECRETS}/private-keys.txt`;

const fromExisting = process.argv.includes("--from-existing");
const exists = existsSync(WORKER_FILE);
if (exists && !fromExisting) {
  console.error("Wallets already exist in .secrets/. Refusing to overwrite them. Use --from-existing to rebuild WALLETS.md and private-keys.txt.");
  process.exit(1);
}
if (!exists && fromExisting) {
  console.error("--from-existing: no phrase in .secrets/.");
  process.exit(1);
}

mkdirSync(SECRETS, { recursive: true, mode: 0o700 });
const phrase = fromExisting ? readFileSync(WORKER_FILE, "utf8").trim() : generateMnemonic(english, 256);
if (!fromExisting) writeFileSync(WORKER_FILE, phrase + "\n", { mode: 0o600 });
chmodSync(SECRETS, 0o700);

const acct = (index: number) => mnemonicToAccount(phrase, { addressIndex: index });
const path = (index: number) => `m/44'/60'/0'/0/${index}`;
const keyLine = (label: string, index: number) => `${label.padEnd(10)} ${acct(index).address}  ${bytesToHex(acct(index).getHdKey().privateKey!)}`;
writeFileSync(KEYS_FILE, [
  "# Private keys. Anyone with one of these controls that wallet. Never share or commit.",
  ...SYSTEM_WALLETS.map((w) => keyLine(w.name, w.index)),
  ...Array.from({ length: FEE_WALLET_COUNT }, (_, i) => keyLine(`Fee ${i + 1}`, FEE_WALLET_START + i)),
].join("\n") + "\n", { mode: 0o600 });

const md = `# Wallets

Generated ${new Date().toISOString().slice(0, 10)} by \`npm run wallets:generate\`. Ink mainnet (chain id 57073).

**Secrets are NOT in this file.** They live in \`.secrets/\` (git-ignored, readable only by you): the 24-word recovery phrase, plus \`private-keys.txt\`.
On the server, put the phrase in the \`WORKER_MNEMONIC\` variable instead of the file. Back it up offline: a lost phrase cannot be recovered.

## System wallets

| Wallet | Address | Path | Purpose |
|---|---|---|---|
${SYSTEM_WALLETS.map((w) => `| ${w.name} | \`${acct(w.index).address}\` | \`${path(w.index)}\` | ${w.purpose} |`).join("\n")}

## Fee wallets, one per launched coin

Each new coin gets the next free wallet. The creator pays it the launch charge (plus their first buy), and it launches the coin on Krakt as the coin's only fee receiver.
That coin's trading fees land here, and the worker pays its holders from here. When all ${FEE_WALLET_COUNT} are used, raise \`FEE_WALLET_COUNT\`; more are derived from the same phrase.

| # | Address | Path |
|---|---|---|
${Array.from({ length: FEE_WALLET_COUNT }, (_, i) => `| ${i + 1} | \`${acct(FEE_WALLET_START + i).address}\` | \`${path(FEE_WALLET_START + i)}\` |`).join("\n")}

## Funding

- **Fee wallets** are paid by the creator at launch (the launch charge, set in the admin). That pays for launching, claiming fees and sending rewards.
- **Gas tank** is the backup: when a fee wallet runs low, the worker tops it up from here. Keep a little ETH on Ink in it.
`;
writeFileSync("WALLETS.md", md);
console.log(`Wrote WALLETS.md: ${SYSTEM_WALLETS.length} system and ${FEE_WALLET_COUNT} fee wallets. Secrets in .secrets/ (mode 600).`);
