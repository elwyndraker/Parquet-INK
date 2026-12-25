# PARQUET on Ink

Launch a coin on Ink that pays its holders in tokenized stocks. This is Parquet, ported from Robinhood Chain
and Pons to **Ink mainnet** and **Krakt**, with a new fluid look inspired by the Ink website.

- Coins launch on [Krakt](https://krakt.fun) or [Hookit](https://www.hookit.fun) (the creator picks) and trade in their own Uniswap v4 pool, paired with ETH, from the first block.
- Every trade pays the coin's fee (Krakt: 1, 2 or 3%; Hookit: 0.6% plus a 0–5% tax) into its own fee wallet: the pot.
- Every 5–10 minutes, if the pot holds enough, it buys the reward token that's on air (xStocks via LI.FI) and sends it to every holder with $20+.
- Not every xStock on Ink has a seller. The worker checks each reward token with a real quote, and creators can only pick those for sale in the last 7 days; the rest of the ~1,550 are listed as "No LP" (LP is read on-chain for all of them; price checks for the whole list need a `LIFI_API_KEY`) (`npm run stocks:check` runs the check by hand). If the one on air has no seller or a bad price, the round pays the next in the coin's list.
- Or pick the **Flywheel** protocol: the pot buys the coin back and burns it.

## How a launch works

1. The creator fills in the form. The image and details are pinned to IPFS, and a fee wallet is reserved for the coin.
2. The creator sends one ETH payment to that fee wallet: the launch charge plus an optional first buy.
3. The worker launches the coin on Krakt or Hookit **from the fee wallet**, so the fee wallet is the coin's creator and its only fee receiver. Nobody can redirect the fees.
4. The first-buy tokens are forwarded to the creator. If the launch fails, the ETH is refunded.

## Hookit

- The worker builds the launch itself (no Hookit API or key). `test/hookit.test.ts` checks it matches Hookit's own API byte for byte.
- Fees wait in Hookit's FeeEscrow and are claimed by the coin's fee wallet, like Krakt's unpaid fees.
- If Hookit switches to a new hook contract, launches there stop with a clear message until `lib/hookit.ts` is checked against it. Coins already launched keep working.
- `npm run db:migrate` (or starting the worker) adds the two new columns on `coins`.

## Run it

```bash
npm install
cp .env.example .env         # then fill it in
npm run wallets:generate     # once: worker phrase in .secrets/, addresses in WALLETS.md
npm run db:migrate
npm run local                # website + worker on http://127.0.0.1:3000
npm run dev:admin            # admin panel on http://127.0.0.1:3001
```

Production: `npm run build && npm start` runs the website and the worker. Run a second service with
`SERVICE_ROLE=admin` for the admin panel (same database).

## Admin panel

Sign in with `ADMIN_PASSWORD` (the only way in). Pages: Overview (worker status, problems, wallets, coins,
pause, **Coming soon** switch, previews), **Share kit** (posters with their post text, from live numbers),
Tokens, Settings, Rounds, Logs.

**Coming soon** is enforced in `proxy.ts`: while it's on, every public page is replaced by the Coming soon screen
and the public API answers 503, so nothing real reaches a browser. It's stored in the database, so it applies
within seconds, with no redeploy. The admin panel is never blocked.

## Checks

```bash
npm run typecheck
npm test                     # in-memory unit tests, no chain, no network
```

## Layout

- `app/(site)`: the public pages. `app/admin`: the admin panel. `app/api`: public API.
- `lib/krakt.ts`, `lib/hookit.ts`: everything that talks to each launchpad. `lib/pads.ts` picks the right one for a coin. `lib/lifi.ts`: buying rewards. `lib/db.ts`: schema and queries.
- `worker/`: indexer, fee claims, launches, payout rounds, Flywheel burns.
- `components/Goo.tsx`, `components/InkDock.tsx`, `app/globals.css`: the fluid "ink" design.
