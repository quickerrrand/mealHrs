import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { seedDatabase } from "./seed";
import { getDb, usersTable } from "./index";
import { assertProvisionAllowed, provisionUser, readProvisionInput, ProvisionError } from "./provision-user";

const userByPhone = async (phone: string) => (await getDb().select().from(usersTable).where(eq(usersTable.phone, phone)))[0];

beforeAll(async () => {
  await seedDatabase();
});

describe("provision-user", () => {
  it("refuses production without the explicit flag", () => {
    expect(() => assertProvisionAllowed("production", ["node", "provision-user.ts"])).toThrow(ProvisionError);
    expect(() => assertProvisionAllowed("production", ["node", "provision-user.ts", "--allow-production"])).not.toThrow();
    expect(() => assertProvisionAllowed("development", [])).not.toThrow();
  });

  it("validates env input: E.164 phone, vendor id only for vendors", () => {
    expect(() => readProvisionInput({ PROVISION_ROLE: "admin", PROVISION_PHONE: "08031234567", PROVISION_NAME: "Ops" })).toThrow(/phone/);
    expect(() => readProvisionInput({ PROVISION_ROLE: "vendor", PROVISION_PHONE: "+2348031234567", PROVISION_NAME: "Ops" })).toThrow(/vendorId/);
    expect(() => readProvisionInput({ PROVISION_ROLE: "admin", PROVISION_PHONE: "+2348031234567", PROVISION_NAME: "Ops", PROVISION_VENDOR_ID: "vendor-amaka" })).toThrow(/vendorId/);
    expect(() => readProvisionInput({ PROVISION_ROLE: "customer", PROVISION_PHONE: "+2348031234567", PROVISION_NAME: "Ops" })).toThrow(/role/);
  });

  it("creates an admin, links a vendor owner, and refuses conflicting accounts", async () => {
    const admin = await provisionUser({ role: "admin", phone: "+2348031234567", name: "Ops Admin" });
    expect(admin.created).toBe(true);
    expect(await userByPhone("+2348031234567")).toMatchObject({ role: "admin", vendorId: null, status: "active" });

    // An existing customer (customer-chidera) is promoted to run a kitchen with no owner yet.
    const chidera = (await getDb().select().from(usersTable).where(eq(usersTable.id, "customer-chidera")))[0]!;
    const linked = await provisionUser({ role: "vendor", phone: chidera.phone!, name: "Chidera Okafor", vendorId: "vendor-royal-suya" });
    expect(linked).toEqual({ id: "customer-chidera", created: false });
    expect(await userByPhone(chidera.phone!)).toMatchObject({ role: "vendor", vendorId: "vendor-royal-suya" });

    await expect(provisionUser({ role: "vendor", phone: "+2348031234568", name: "X", vendorId: "vendor-nope" })).rejects.toThrow("does not exist");
    await expect(provisionUser({ role: "vendor", phone: "+2348031234568", name: "X", vendorId: "vendor-amaka" })).rejects.toThrow("already linked");
    await expect(provisionUser({ role: "vendor", phone: "+2348031234567", name: "X", vendorId: "vendor-butter-crumb" })).rejects.toThrow("admin account");
    const restricted = (await getDb().select().from(usersTable).where(eq(usersTable.id, "customer-adaeze")))[0]!;
    await expect(provisionUser({ role: "admin", phone: restricted.phone!, name: "X" })).rejects.toThrow("restricted");
  });
});
