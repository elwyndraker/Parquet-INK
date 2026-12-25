// Deploys contracts/Disperse.sol (the batch sender payouts use) to Ink mainnet through the standard
// CREATE2 deployer, paid by the Deployer system wallet. The address depends only on the bytecode, so
// it is the same on every chain. It is already deployed on Ink, so normally this only confirms that.
//
//   npm run contracts:deploy            dry run: address, whether it exists, cost
//   npm run contracts:deploy -- --yes   deploys (only if it is not there yet)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Hex, concat, createWalletClient, formatEther, getContractAddress, http } from "viem";
import { CHAIN_ID, ink, RPC_URL } from "../lib/config.ts";
import { getClient } from "../lib/chain.ts";
import { CREATE2_DEPLOYER, DISPERSE_DEFAULT, DISPERSE_SALT } from "../lib/krakt.ts";
import { systemAccount } from "../worker/wallets.ts";

async function main() {
  const { bytecode } = JSON.parse(readFileSync(join(process.cwd(), "contracts/build/Disperse.json"), "utf8")) as { bytecode: Hex };
  const address = getContractAddress({ opcode: "CREATE2", from: CREATE2_DEPLOYER, salt: DISPERSE_SALT, bytecode });
  if (address !== DISPERSE_DEFAULT) throw new Error(`Disperse build gives ${address}, but lib/krakt.ts expects ${DISPERSE_DEFAULT}`);

  const client = getClient();
  const chainId = await client.getChainId();
  if (chainId !== CHAIN_ID) throw new Error(`RPC ${RPC_URL} is chain ${chainId}, not Ink mainnet (${CHAIN_ID})`);
  console.log(`Disperse address: ${address}`);
  if (await client.getCode({ address })) { console.log("Already deployed on Ink. Nothing to do."); return; }

  const deployer = systemAccount("Deployer");
  const data = concat([DISPERSE_SALT, bytecode]);
  const [balance, gas, gasPrice] = await Promise.all([
    client.getBalance({ address: deployer.address }),
    client.estimateGas({ account: deployer.address, to: CREATE2_DEPLOYER, data }),
    client.getGasPrice(),
  ]);
  console.log(`deployer: ${deployer.address}, balance ${formatEther(balance)} ETH, estimated cost ${formatEther(gas * gasPrice)} ETH`);
  if (!process.argv.includes("--yes")) { console.log("dry run: nothing sent. Run again with --yes to deploy."); return; }

  const wallet = createWalletClient({ account: deployer, chain: ink, transport: http(RPC_URL) });
  const hash = await wallet.sendTransaction({ to: CREATE2_DEPLOYER, data, gas: (gas * 13n) / 10n });
  console.log(`deploy transaction: ${hash}`);
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== "success" || !(await client.getCode({ address }))) throw new Error("deployment failed");
  console.log(`Deployed: ${address}`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
