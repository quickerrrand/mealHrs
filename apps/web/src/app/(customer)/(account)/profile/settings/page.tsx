import type { Metadata } from "next";
import { SettingsScreen } from "@/features/settings/settings-screen";
import { usesHttpApi } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireRole("customer", "vendor", "admin");
  return <SettingsScreen user={user} previewMode={!usesHttpApi} />;
}
