import { LaunchForm } from "@/components/LaunchForm";
import { hookitTerms } from "@/lib/hookit";
import { publicRules } from "@/lib/settings";
import { buyableMap, isOffered, presets, rewardTokens, tokenStatus } from "@/lib/tokens";
import { ready } from "@/lib/ready";

export const metadata = { title: "Launch a coin", description: "Launch a coin on Ink that pays its holders in tokenized stocks, or burns itself with every trade." };
export const dynamic = "force-dynamic";

export default async function LaunchPage({ searchParams }: { searchParams: Promise<{ protocol?: string; launchpad?: string }> }) {
  await ready();
  const { protocol, launchpad } = await searchParams;
  const buyable = await buyableMap();
  const seen = (t: { address: string }) => buyable.get(t.address.toLowerCase());
  const offered = rewardTokens().filter((t) => isOffered(t, seen(t)));
  // Read live from Hookit's contract. If Ink is unreachable the page still loads, without the Hookit option.
  const hookit = await hookitTerms().catch(() => null);
  return (
    <LaunchForm
      rewards={[...offered, ...rewardTokens().filter((t) => !isOffered(t, seen(t)))].map((t) => ({ symbol: t.symbol, name: t.name, address: t.address, type: t.type, limited: t.limited, category: t.category ?? null, icon: t.icon ?? null, status: tokenStatus(t, seen(t)), offered: isOffered(t, seen(t)) }))}
      presets={presets(offered)}
      rules={publicRules()}
      initialProtocol={protocol}
      initialLaunchpad={launchpad}
      hookit={hookit}
    />
  );
}
