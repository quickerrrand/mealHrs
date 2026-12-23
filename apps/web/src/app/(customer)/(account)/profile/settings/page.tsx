import type { Metadata } from "next";
import { SettingsScreen } from "@/features/settings/settings-screen";
import { repositories, usesHttpApi } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireRole("customer", "vendor", "admin");
  const profile = await repositories.account.getProfile();
  if (!profile.ok) throw new Error(profile.error.message);
  return <SettingsScreen user={user} profile={profile.data} previewMode={!usesHttpApi} />;
}
