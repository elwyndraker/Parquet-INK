// Compiles contracts/Disperse.sol and writes the ABI and bytecode to
// contracts/build/Disperse.json, which the deploy script reads. Run after
// changing the contract: npm run contracts:build
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error solc ships no types
import solc from "solc";

const dir = join(process.cwd(), "contracts");
const input = {
  language: "Solidity",
  sources: { "Disperse.sol": { content: readFileSync(join(dir, "Disperse.sol"), "utf8") } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: "shanghai",
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors ?? []).filter((e: { severity: string }) => e.severity === "error");
for (const e of output.errors ?? []) console.error(e.formattedMessage);
if (errors.length) process.exit(1);

const disperse = output.contracts["Disperse.sol"].Disperse;
mkdirSync(join(dir, "build"), { recursive: true });
writeFileSync(
  join(dir, "build", "Disperse.json"),
  JSON.stringify({ compiler: solc.version(), abi: disperse.abi, bytecode: `0x${disperse.evm.bytecode.object}` }, null, 2) + "\n",
);
console.log(`compiled with solc ${solc.version()}: contracts/build/Disperse.json`);
