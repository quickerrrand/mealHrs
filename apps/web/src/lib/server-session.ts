import "server-only";

import { cookies } from "next/headers";

export type SessionUser = Readonly<{
  id: string;
  name: string;
  email: string;
  role: "customer" | "vendor" | "admin";
  status: "active" | "restricted";
}>;

export async function getServerSessionUser(): Promise<SessionUser | null> {
  const session = (await cookies()).get("mealhrs_session");
  if (!session) return null;

  try {
    const baseUrl = process.env.API_URL || "http://127.0.0.1:4000";
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/v1/auth/me`, {
      headers: { Cookie: `mealhrs_session=${encodeURIComponent(session.value)}` },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || !("user" in body)) return null;
    const user = body.user;
    if (!user || typeof user !== "object" || !("role" in user) || !("status" in user)) return null;
    if (user.status !== "active") return null;
    if (user.role !== "customer" && user.role !== "vendor" && user.role !== "admin") return null;
    if (!("id" in user) || typeof user.id !== "string") return null;
    if (!("name" in user) || typeof user.name !== "string") return null;
    if (!("email" in user) || typeof user.email !== "string") return null;
    return { id: user.id, name: user.name, email: user.email, role: user.role, status: user.status };
  } catch {
    return null;
  }
}
