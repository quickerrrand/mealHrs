import { createSession } from "./plugins/auth";

/** Creates a real session for a seeded user and returns headers for app.inject(). */
export async function authHeaderFor(userId: string): Promise<{ authorization: string }> {
  const { token } = await createSession(userId);
  return { authorization: `Bearer ${token}` };
}

/** Narrows a nullable value a test expects to be set; fails loudly otherwise. */
export function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected a value");
  return value;
}
