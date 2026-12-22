import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { and, eq, isNull } from "drizzle-orm";
import { hashPassword } from "../auth";
import { getDb, usersTable, vendorsTable } from "./index";

// Run only from a trusted operator shell with an explicitly selected database.
// Example (PowerShell):
// $env:DATABASE_URL='<database URL>'; $env:PROVISION_ROLE='vendor';
// $env:PROVISION_VENDOR_ID='<existing vendor ID>'; $env:PROVISION_EMAIL='<email>';
// $env:PROVISION_NAME='<name>'; $env:PROVISION_PASSWORD='<password>';
// pnpm --filter @mealhrs/api provision:user

async function readPassword(): Promise<string> {
  if (process.env.PROVISION_PASSWORD !== undefined) return process.env.PROVISION_PASSWORD;
  if (process.stdin.isTTY) throw new Error("Set PROVISION_PASSWORD or pipe a password through stdin.");
  let input = "";
  for await (const chunk of process.stdin) {
    input += String(chunk);
    if (input.length > 258) throw new Error("Password input is too long.");
  }
  return input.replace(/\r?\n$/, "");
}

export async function provisionUser() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for provisioning.");
  const role = process.env.PROVISION_ROLE;
  if (role !== "vendor" && role !== "admin") throw new Error("PROVISION_ROLE must be vendor or admin.");
  const name = process.env.PROVISION_NAME?.trim() ?? "";
  const email = process.env.PROVISION_EMAIL?.trim().toLowerCase() ?? "";
  const vendorId = process.env.PROVISION_VENDOR_ID?.trim() ?? "";
  if (!name || name.length > 120) throw new Error("PROVISION_NAME must be 1 to 120 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error("PROVISION_EMAIL must be a valid email address.");
  if (role === "vendor" && (!vendorId || vendorId.length > 128)) throw new Error("PROVISION_VENDOR_ID must identify an existing vendor.");
  if (role === "admin" && vendorId) throw new Error("PROVISION_VENDOR_ID applies only to vendors.");
  const password = await readPassword();
  if (password.length < 12 || password.length > 256) throw new Error("Password must be 12 to 256 characters.");

  const db = getDb();
  if (role === "vendor") {
    const vendor = (await db.select({ id: vendorsTable.id }).from(vendorsTable).where(eq(vendorsTable.id, vendorId)))[0];
    if (!vendor) throw new Error("Vendor ID does not exist.");
  }
  const byEmail = (await db.select().from(usersTable).where(eq(usersTable.email, email)))[0];
  const byId = role === "vendor" ? (await db.select().from(usersTable).where(eq(usersTable.id, vendorId)))[0] : undefined;
  if (byEmail && (byEmail.role !== role || (role === "vendor" && byEmail.id !== vendorId))) throw new Error("Email belongs to a different account or role.");
  if (byId && byId.role !== "vendor") throw new Error("Vendor ID belongs to a different role.");
  if (byId && byEmail && byId.id !== byEmail.id) throw new Error("Vendor ID and email belong to different accounts.");
  const existing = byId ?? byEmail;
  if (existing?.status !== undefined && existing.status !== "active") throw new Error("Cannot provision a restricted account.");
  if (existing?.passwordHash && process.env.PROVISION_REPLACE !== "1") throw new Error("Account already has a password. Set PROVISION_REPLACE=1 to rotate it.");
  const passwordHash = await hashPassword(password);

  if (existing) {
    const condition = existing.passwordHash ? eq(usersTable.passwordHash, existing.passwordHash) : isNull(usersTable.passwordHash);
    const updated = await db.update(usersTable).set({ name, email, passwordHash }).where(and(eq(usersTable.id, existing.id), eq(usersTable.role, role), eq(usersTable.status, "active"), condition)).returning({ id: usersTable.id });
    if (!updated.length) throw new Error("Account changed during provisioning; retry after inspection.");
    console.log(`Provisioned ${role} account ${updated[0].id}.`);
    return;
  }

  const id = role === "vendor" ? vendorId : crypto.randomUUID();
  await db.insert(usersTable).values({ id, name, email, passwordHash, role, status: "active" });
  console.log(`Provisioned ${role} account ${id}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  provisionUser().catch((cause: unknown) => {
    const message = cause instanceof Error ? cause.message : "";
    const expected = /^(DATABASE_URL is required|PROVISION_ROLE must|PROVISION_NAME must|PROVISION_EMAIL must|PROVISION_VENDOR_ID must|PROVISION_VENDOR_ID applies|Set PROVISION_PASSWORD|Password input is too long|Password must|Vendor ID does not exist|Email belongs|Vendor ID belongs|Vendor ID and email belong|Cannot provision a restricted account|Account already has a password|Account changed during provisioning)/.test(message);
    console.error(expected ? message : "Provisioning failed. Inspect the database connection and account constraints.");
    process.exitCode = 1;
  });
}
