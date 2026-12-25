import { RewardsClient } from "@/components/RewardsClient";
import { rules } from "@/lib/settings";
import { allTokens } from "@/lib/tokens";
import { ready } from "@/lib/ready";

export const metadata = { title: "My rewards" };
export const dynamic = "force-dynamic";

export default async function RewardsPage() {
  await ready();
  const tokens = Object.fromEntries(allTokens().map((t) => [t.symbol, { decimals: t.decimals, icon: t.icon ?? null }]));
  return <RewardsClient tokens={tokens} minHolderUsd={rules().minHolderUsd} />;
}
