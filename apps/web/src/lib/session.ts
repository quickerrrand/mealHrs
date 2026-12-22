import "server-only";

import type { AuthRole, AuthUser } from "@mealhrs/contracts";
import { asVendorId } from "@mealhrs/domain";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { repositories, usesHttpApi } from "./repositories";
import { SESSION_COOKIE } from "./session-cookie";

/** Mock mode only (never production): a clearly-labelled preview identity so fixture screens render. */
export const PREVIEW_USER: AuthUser = {
  id: "preview-user",
  role: "customer",
  vendorId: null,
  name: "Preview customer",
  phone: null,
};

// The fixture vendor behind the mock vendor dashboard.
const PREVIEW_VENDOR_ID = asVendorId("vendor-amaka");

export const isPreviewSession = (user: AuthUser) => user.id === PREVIEW_USER.id;

/**
 * The signed-in user, verified server-side with GET /v1/auth/me. `null` when signed out.
 * Throws when the API cannot be reached so the route's error boundary offers a retry
 * instead of silently treating an outage as "signed out".
 */
export const getSessionUser = cache(async (): Promise<AuthUser | null> => {
  if (!usesHttpApi) return process.env.NODE_ENV !== "production" ? PREVIEW_USER : null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const result = await repositories.auth.getMe();
  if (!result.ok) throw new Error("We couldn't verify your sign-in right now.");
  return result.data;
});

/** Path of the current request, for `?next=` after sign-in. Set by src/proxy.ts. */
async function currentPath(): Promise<string> {
  const value = (await headers()).get("x-mealhrs-path");
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

/**
 * Server-side guard for pages, layouts and actions. Signed out → /auth?next=<path>; wrong role → /.
 * In mock mode the preview user takes the first requested role so fixture dashboards stay reachable.
 */
export async function requireRole(...roles: AuthRole[]): Promise<AuthUser> {
  const user = await getSessionUser();
  if (!user) redirect(`/auth?next=${encodeURIComponent(await currentPath())}`);
  if (isPreviewSession(user)) {
    const role = roles[0] ?? "customer";
    return { ...user, role, vendorId: role === "vendor" ? PREVIEW_VENDOR_ID : null };
  }
  if (roles.length && !roles.includes(user.role)) redirect("/");
  return user;
}

