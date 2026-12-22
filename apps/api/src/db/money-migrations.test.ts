import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// 0010/0011 must convert pre-existing naira/JSON data, not just create empty tables.
describe("money migrations on legacy data", () => {
  it("converts naira to kobo, maps statuses and moves JSON items into order_items", async () => {
    const dir = fileURLToPath(new URL("./migrations/", import.meta.url));
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const db = new PGlite();
    for (const f of files.filter((f) => f < "0010")) await db.exec(readFileSync(dir + f, "utf8"));
    await db.exec(`
      INSERT INTO vendors (id,slug,name,handle,description,public_area,category,avatar_url,cover_url,status) VALUES ('v','v','V','h','d','a','c','x','y','approved');
      INSERT INTO users (id,name,email,role) VALUES ('u','U','u@x.com','customer');
      INSERT INTO dishes (id,vendor_id,name,slug,description,category,price_ngn,image_url) VALUES ('d','v','D','d','d','Wine & beer',4500,'i');
      INSERT INTO meal_drops (id,vendor_id,dish_id,title,batch_date,cutoff_time,portions_max,portions_reserved)
        VALUES ('m1','v','d','t','b','Saturday 12:00 PM',10,2), ('m2','v','d','t','b','2026-12-30T12:00:00Z',10,2);
      INSERT INTO orders (id,reference,customer_id,vendor_id,vendor_name,total_ngn,subtotal_ngn,fulfillment_mode,fulfillment_status,payment_status,delivery_address,customer_name,paystack_reference,items) VALUES
        ('o1','MH-1','u','v','V',12400,11300,'delivery','received','paid','addr','U','p1','[{"name":"A","quantity":2,"unitPrice":4500}]'),
        ('o2','MH-2','u','v','V',9500,8400,'delivery','dispatched','weird','addr','U','p2','[{"name":"B","quantity":1,"unitPrice":{"amount":4200,"currency":"NGN"}},{"name":"C"}]'),
        ('o3','MH-3','u','v','V',1,1,'pickup','preparing','paid','addr','U',NULL,'{}');
    `);
    for (const f of files.filter((f) => f >= "0010" && f < "0020")) await db.exec(readFileSync(dir + f, "utf8"));

    expect((await db.query("select price_kobo::int as p, restricted from dishes")).rows).toEqual([{ p: 450000, restricted: true }]);
    const drops = (await db.query<{ id: string; cutoff_at: Date | null }>("select id, cutoff_at from meal_drops order by id")).rows;
    expect(drops[0]?.cutoff_at).toBeNull(); // free text: closed until a vendor sets a real cutoff
    expect(drops[1]?.cutoff_at?.toISOString()).toBe("2026-12-30T12:00:00.000Z");
    expect(
      (await db.query("select id, total_kobo::int as t, payment_status, order_status, fulfillment_status, payment_reference from orders order by id")).rows,
    ).toEqual([
      { id: "o1", t: 1240000, payment_status: "paid", order_status: "confirmed", fulfillment_status: "scheduled", payment_reference: "p1" },
      { id: "o2", t: 950000, payment_status: "failed", order_status: "cancelled", fulfillment_status: "out_for_delivery", payment_reference: "p2" },
      { id: "o3", t: 100, payment_status: "paid", order_status: "preparing", fulfillment_status: "preparing", payment_reference: null },
    ]);
    expect((await db.query("select order_id, name, quantity, unit_kobo::int as u, line_kobo::int as l from order_items order by order_id, name")).rows).toEqual([
      { order_id: "o1", name: "A", quantity: 2, u: 450000, l: 900000 },
      { order_id: "o2", name: "B", quantity: 1, u: 420000, l: 420000 },
      { order_id: "o2", name: "C", quantity: 1, u: 0, l: 0 },
    ]);
    // New rows must add up.
    await expect(
      db.exec(`INSERT INTO orders (id,reference,customer_id,vendor_id,vendor_name,fulfillment_mode,customer_name,subtotal_kobo,delivery_fee_kobo,service_fee_kobo,total_kobo)
               VALUES ('o4','MH-4','u','v','V','pickup','U',100,0,0,1)`),
    ).rejects.toThrow();
    await db.close();
  });
});
