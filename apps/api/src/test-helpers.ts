import { createSession } from "./plugins/auth";

/** Creates a real session for a seeded user and returns headers for app.inject(). */
export async function authHeaderFor(userId: string): Promise<{ authorization: string }> {
  const { token } = await createSession(userId);
  return { authorization: `Bearer ${token}` };
}
