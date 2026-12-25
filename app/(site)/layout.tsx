import { NavBar } from "@/components/NavBar";
import { WalletProvider } from "@/components/Wallet";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <WalletProvider>
      <NavBar />
      <main className="stage">{children}</main>
    </WalletProvider>
  );
}
