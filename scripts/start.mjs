// Runs the website and the payout worker together. Ctrl+C stops both.
// Usage: npm start (production build) or npm run local (dev server).
// The website is what the health check watches, so a worker crash restarts only the worker
// (with backoff) instead of taking the site down with it.
// SERVICE_ROLE=admin runs only the admin panel (no worker: the main service runs it).
import { spawn } from "node:child_process";

const dev = process.argv.includes("--local");
const admin = process.env.SERVICE_ROLE === "admin";
const tag = (name, s) => s.toString().split("\n").filter(Boolean).map((l) => `[${name}] ${l}`).join("\n");
const procs = new Map();
let stopping = false;

function run(name, cmd, args, onExit) {
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env: process.env });
  p.stdout.on("data", (d) => console.log(tag(name, d)));
  p.stderr.on("data", (d) => console.error(tag(name, d)));
  p.on("exit", (code) => { procs.delete(name); if (!stopping) onExit(code); });
  procs.set(name, p);
}

const port = process.env.PORT || (admin ? "3001" : "3000");
run(admin ? "admin" : "web", "npx", dev ? ["next", "dev", "-H", "127.0.0.1", "-p", port] : ["next", "start", "-p", port], (code) => {
  console.log(`[web] exited (${code}). Stopping.`);
  shutdown(code ?? 1);
});

let failures = 0;
function startWorker() {
  const started = Date.now();
  run("worker", "npx", ["tsx", "--env-file-if-exists=.env", "worker/index.ts"], (code) => {
    failures = Date.now() - started > 5 * 60_000 ? 1 : failures + 1; // ran 5+ min = healthy, reset
    const wait = Math.min(5 * 60_000, 5_000 * 2 ** (failures - 1));
    console.error(`[worker] exited (${code}). Restarting in ${Math.round(wait / 1000)}s. The website keeps running.`);
    setTimeout(() => { if (!stopping) startWorker(); }, wait);
  });
}
if (!admin && process.env.RUN_WORKER !== "false") startWorker();

function shutdown(code) {
  stopping = true;
  for (const p of procs.values()) p.kill("SIGTERM");
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
