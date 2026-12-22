import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin-shell";
import { getServerSessionUser } from "@/lib/server-session";
import { redirect } from "next/navigation";

export default async function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  if (process.env.USE_HTTP_API === "true" || process.env.NEXT_PUBLIC_USE_HTTP_API === "true") {
    const user = await getServerSessionUser();
    if (!user) redirect("/auth");
    if (user.role !== "admin") redirect("/profile");
  }
  return <AdminShell>{children}</AdminShell>;
}
