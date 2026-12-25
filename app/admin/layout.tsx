import type { Metadata } from "next";
import { AdminNav } from "@/components/AdminNav";
import { isAdmin } from "@/lib/admin/auth";

export const metadata: Metadata = { title: { default: "PARQUET admin", template: "%s · PARQUET admin" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AdminNav signedIn={await isAdmin()} />
      <main className="stage admin">{children}</main>
    </>
  );
}
