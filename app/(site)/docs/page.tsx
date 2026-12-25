import Link from "next/link";
import { Footer } from "@/components/Footer";
import { BRAND } from "@/lib/brand";
import { CHAIN_ID, EXPLORER } from "@/lib/config";
import { disperseAddress, KRAKT, UNISWAP } from "@/lib/krakt";
import { HOOKIT } from "@/lib/hookit";
import { HOOKIT_TAX_OPTIONS } from "@/lib/launchpads";
import { publicRules, rules } from "@/lib/settings";
import { ready } from "@/lib/ready";

export const metadata = { title: "Docs", description: `How ${BRAND} coins on Ink pay their holders in tokenized stocks, and where every cent goes.` };
export const dynamic = "force-dynamic"; // shows the admin's current settings

const SECTIONS = [
  ["overview", "Overview"], ["creators", "For creators"], ["launchpads", "Krakt or Hookit"], ["holders", "For holders"], ["fees", "Fees & the pot"],
  ["turns", "Turns & snapshots"], ["rewards", "Where rewards come from"], ["protocols", "Protocols"], ["safety", "Safety & proof"], ["contracts", "Contracts"], ["faq", "FAQ"],
] as const;

export default async function DocsPage() {
  await ready();
  const R = rules();
  const P = publicRules();
  const gap = P.snapshotText;
  const pct = (b: number) => `${b / 100}%`;
  const fees = R.projectFeeOptions.map((b) => `${b / 100}%`).join(", ");
  return (
    <div className="interior guide">
      <header className="mast">
        <div>
          <span className="network">Documentation</span>
          <h1>How it works</h1>
          <p>From launching a coin to tracking a payout on Ink.</p>
        </div>
        
      </header>
      <aside className="region" aria-label="Contents">
        <div className="stack" style={{ gap: 18 }}>

          <nav aria-label="Docs sections">
            <ol className="steps">{SECTIONS.map(([id, t]) => <li key={id}><a href={`#${id}`} style={{ fontWeight: 600 }}>{t}</a></li>)}</ol>
          </nav>
        </div>
      </aside>
      <section className="region" aria-label="Docs">
        <article className="stack prose" style={{ gap: 18 }}>
          <Doc id="overview" title="Overview">
            <p>Every coin launched on {BRAND} is a normal <a href="https://krakt.fun" target="_blank" rel="noreferrer">Krakt</a> or <a href="https://www.hookit.fun" target="_blank" rel="noreferrer">Hookit</a> coin on Ink, with one difference: its trading fees go into a <strong>pot</strong> (a fee wallet we run for that coin), and the pot pays the people holding the coin in real tokens from <Link href="/board">the board</Link>: <strong>stocks</strong> (Tesla, Nvidia…) as xStocks, <strong>pre-IPO</strong> names (like SpaceX) and <strong>yield</strong> tokens.</p>
            <p>The creator picks up to {R.maxBasket} of them. They take turns being <strong>on air</strong>, {R.turnSeconds / 60} minutes each. Whatever is on air when a payout snapshot is taken is what holders receive.</p>
          </Doc>

          <Doc id="creators" title="For creators">
            <ol>
              <li><strong>Name, ticker, image, links.</strong> Shown on the coin page and pinned to IPFS as the coin&apos;s metadata.</li>
              <li><strong>Rewards.</strong> 1–{R.maxBasket} reward tokens in the order they go on air. Fixed forever, and written into the coin&apos;s metadata.</li>
              <li><strong>Launchpad and fee.</strong> On Krakt: {fees} on every buy and sell, on top of Krakt&apos;s own platform fee. On Hookit: 0.6% plus an extra tax you pick. All of it goes to the coin&apos;s pot. See <a href="#launchpads">Krakt or Hookit</a>.</li>
              <li><strong>Starting market cap.</strong> ${R.minStartCapUsd.toLocaleString()}–${R.maxStartCapUsd.toLocaleString()}. Where the price starts. Hookit sets this itself.</li>
              <li><strong>First buy (optional).</strong> Buy some of your coin at launch. The tokens are sent to your wallet; you can sell them anytime.</li>
              <li><strong>Pay once.</strong> You send one ETH payment to your coin&apos;s new fee wallet: the {P.launchGasEth} ETH launch charge plus your first buy (and Hookit&apos;s launch fee, if you picked Hookit). The fee wallet then launches the coin. If the launch can&apos;t go through, the ETH is sent back.</li>
            </ol>
            <p>Why the fee wallet launches it: on both launchpads, the wallet that launches a coin owns its fees. Launching from the coin&apos;s own fee wallet means nobody (not the creator, not us) can ever send its fees anywhere else.</p>
            <p>Creators don&apos;t earn from fees; everything goes to holders and the split below.</p>
          </Doc>

          <Doc id="launchpads" title="Krakt or Hookit">
            <p>Both put the coin in its own Uniswap v4 pool on Ink, paired with ETH, open from the first block. The pot, payouts and Flywheel work the same way on either.</p>
            <div className="table-wrap"><table className="t">
              <thead><tr><th></th><th>Krakt</th><th>Hookit</th></tr></thead>
              <tbody>
                <tr><td>Goes to the pot</td><td>{fees}</td><td>0.6% + an extra tax of {HOOKIT_TAX_OPTIONS.map((b) => `${b / 100}%`).join(", ")}</td></tr>
                <tr><td>The launchpad keeps</td><td>Its own platform fee</td><td>0.4% (0.3% protocol, 0.1% to $HKT holders)</td></tr>
                <tr><td>Starting market cap</td><td>${R.minStartCapUsd.toLocaleString()}–${R.maxStartCapUsd.toLocaleString()}</td><td>Set by Hookit, $5,000 at writing</td></tr>
                <tr><td>Launch fee</td><td>None</td><td>0.0005 ETH, to Hookit</td></tr>
                <tr><td>First buy</td><td>Up to 5 ETH</td><td>Up to 2.5% of supply</td></tr>
                <tr><td>Protection</td><td>None</td><td>Anti-snipe and anti-MEV, optional</td></tr>
              </tbody>
            </table></div>
            <p>Hookit credits the coin&apos;s share to its fee wallet inside every trade, in Hookit&apos;s FeeEscrow contract. Only that wallet can claim it. Hookit&apos;s other modules (floor, vesting, airdrops, stock pairs) are off here, because they would take the fees away from the pot.</p>
          </Doc>

          <Doc id="holders" title="For holders">
            <ul>
              <li>Hold at least <strong>${R.minHolderUsd}</strong> of a coin at its snapshot to be eligible. No maximum.</li>
              <li>Your share is proportional to how much you held at the snapshot.</li>
              <li>Rewards are <strong>pushed</strong> to your wallet automatically, seconds after the snapshot. Nothing to claim.</li>
              <li>You must still hold ${R.minHolderUsd}+ when the reward is sent. If not, your share rolls into that coin&apos;s next round for everyone else.</li>
              <li>Smart-contract wallets, pools and our own wallets are never paid. Wallets upgraded with EIP-7702 count as people.</li>
            </ul>
            <p>See everything you&apos;ve received on <Link href="/rewards">My rewards</Link>.</p>
          </Doc>

          <Doc id="fees" title="Fees & the pot">
            <p>Every trade pays the coin&apos;s fee (picked at launch) in ETH. Krakt pays it to the coin&apos;s fee wallet on its own as people trade; Hookit holds it for that wallet. Every minute we claim what is waiting, once it&apos;s worth ${R.collectMinUsd} or more, and again before every snapshot.</p>
            <div className="table-wrap"><table className="t">
              <thead><tr><th>When a round pays</th><th>Share</th></tr></thead>
              <tbody>
                <tr><td>Holders, in the token on air</td><td className="mono">{pct(R.splitBps.holders)}</td></tr>
                <tr><td>Operations</td><td className="mono">{pct(R.splitBps.ops)}</td></tr>
                <tr><td>Buyback</td><td className="mono">{pct(R.splitBps.buyback)}</td></tr>
                <tr><td>Protocol fee (runs and improves the site)</td><td className="mono">{pct(R.splitBps.gas)}</td></tr>
              </tbody>
            </table></div>
            <p>A round only runs when the pot is worth <strong>${R.payoutThresholdUsd}</strong> or more. Below that, the pot keeps growing until the next snapshot.</p>
          </Doc>

          <Doc id="turns" title="Turns & snapshots">
            <ul>
              <li><strong>Turns:</strong> the rewards rotate every {R.turnSeconds / 60} minutes from launch, in the creator&apos;s order. The coin page shows which is on air and the countdown.</li>
              <li><strong>Snapshots:</strong> each coin has its own clock. The first snapshot is a random {gap} after launch, then a random {gap} after each snapshot.</li>
              <li>The token on air at the snapshot is the one bought for that round.</li>
            </ul>
          </Doc>

          <Doc id="rewards" title="Where rewards come from">
            <p>Stocks are <a href="https://xstocks.fi" target="_blank" rel="noreferrer">xStocks</a>: tokens on Ink backed 1:1 by real shares. The pot buys them with ETH through <a href="https://li.fi" target="_blank" rel="noreferrer">LI.FI</a>, which finds the best price across Ink&apos;s exchanges and market makers.</p>
            <p>Market makers quote most xStocks during US market hours. If the token on air can&apos;t be bought at a fair price at a snapshot, the round pays the next one in the coin&apos;s list that can. If none can, the pot waits for the next snapshot. The board shows which tokens are buyable right now.</p>
          </Doc>

          <Doc id="protocols" title="Protocols">
            <p>A protocol replaces stock rewards with something else the fees do. It&apos;s picked at launch, written into the coin&apos;s metadata, and fixed for life. See <Link href="/protocols">all protocols</Link>.</p>
            <p><strong>Flywheel.</strong> Once the pot reaches ${R.flywheelMinUsd} at a snapshot, {(10_000 - R.splitBps.ops - R.splitBps.gas) / 100}% of it buys the coin and burns every token bought with the token&apos;s own <code>burn()</code>, so the total supply really shrinks. Operations ({pct(R.splitBps.ops)}) and the protocol fee ({pct(R.splitBps.gas)}) are the same as for stock-reward coins.</p>
          </Doc>

          <Doc id="safety" title="Safety & proof">
            <ul>
              <li>Each coin gets its <strong>own fee wallet</strong>; one coin&apos;s fees can never pay another&apos;s holders.</li>
              <li>The fee wallet launched the coin and is its only payout wallet, so the creator can&apos;t redirect its fees.</li>
              <li>Every claim, swap and transfer is on-chain and listed on <Link href="/transparency">Transparency</Link>.</li>
              <li>The site never holds your keys; you sign everything in your own wallet.</li>
            </ul>
          </Doc>

          <Doc id="contracts" title="Contracts">
            <div className="table-wrap"><table className="t">
              <tbody>
                {[["Krakt factory", KRAKT.factory], ["Krakt router", KRAKT.router], ["Krakt quoter", KRAKT.quoter], ["Krakt fee module", KRAKT.market], ["Krakt hook", KRAKT.hook], ["Hookit factory", HOOKIT.factory], ["Hookit router", HOOKIT.router], ["Hookit hook", HOOKIT.hook], ["Hookit fee escrow", HOOKIT.feeEscrow], ["Uniswap v4 pool manager", UNISWAP.poolManager], ["Disperse (batch sender)", disperseAddress()]].map(([n, a]) => (
                  <tr key={n}><td>{n}</td><td className="mono"><a href={`${EXPLORER}/address/${a}`} target="_blank" rel="noreferrer" style={{ overflowWrap: "anywhere" }}>{a}</a></td></tr>
                ))}
              </tbody>
            </table></div>
            <p className="muted small">Ink mainnet, chain id {CHAIN_ID}.</p>
          </Doc>

          <Doc id="faq" title="FAQ">
            {[
              ["Do I trade against the stock?", "No. You trade the coin against ETH. The stocks are only rewards."],
              ["Why didn't I get paid this round?", `You held under $${R.minHolderUsd} at the snapshot or when it was sent, or the pot was under $${R.payoutThresholdUsd}.`],
              ["Can the creator change the rewards or fee later?", "No. Rewards, their order and the fee are fixed at launch."],
              ["Where do I see a coin's payouts?", "On the coin page under Payouts, and on Transparency."],
            ].map(([q, a]) => (
              <details key={q} className="faq">
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </Doc>
          <Footer />
        </article>
      </section>
    </div>
  );
}

function Doc({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="chapter">
      <h2 style={{ fontSize: 22, marginBottom: 8 }}>{title}</h2>
      {children}
    </section>
  );
}
