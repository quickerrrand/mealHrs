import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthScreen } from "@/features/auth/auth-screen";
import { safeNextPath } from "@/features/auth/phone";
import { usesHttpApi } from "@/lib/repositories";
import { getSessionUser, isPreviewSession } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function AuthPage({ searchParams }: Readonly<{ searchParams: Promise<{ next?: string }> }>) {
  const [{ next }, user] = await Promise.all([searchParams, getSessionUser()]);
  // Already signed in with a real session: continue to where they were going.
  if (user && !isPreviewSession(user)) redirect(safeNextPath(next));
  return <AuthScreen next={next} previewMode={!usesHttpApi} />;
}
