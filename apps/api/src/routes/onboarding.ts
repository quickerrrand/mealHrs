import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  vendorApplicationInputSchema,
  vendorApplicationReviewInputSchema,
  type VendorApplication,
  type VendorApplicationInput,
} from "@mealhrs/contracts";
import { coverageHubsTable, getDb, usersTable, vendorApplicationsTable, vendorsTable, type VendorApplicationStatus } from "../db/index";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { encryptAccountNumber } from "../services/crypto";
import { ApiFailure, one, sendFailure } from "../services/errors";
import type { Tx } from "../services/payments";
import { writeAudit } from "../services/support";

type AppRow = typeof vendorApplicationsTable.$inferSelect;
type VendorRow = typeof vendorsTable.$inferSelect;
type Joined = { app: AppRow; vendor: VendorRow; user: { id: string; name: string } };

const vendorParams = z.object({ id: z.string().trim().min(1).max(128) });
const listQuery = z.object({ status: z.enum(["submitted", "approved", "rejected", "changes_requested"]).optional() });

/** Never includes the account number: only its last 4 digits (LEG-07). */
const toApplication = ({ app, vendor, user }: Joined): VendorApplication => ({
  id: app.id,
  vendorId: vendor.id,
  applicant: user,
  kitchenName: vendor.name,
  category: vendor.category,
  publicArea: vendor.publicArea,
  state: vendor.state,
  areaIds: app.areaIds,
  status: app.status,
  reviewNote: app.reviewNote,
  cacNumber: vendor.cacNumber,
  hygieneCertNumber: vendor.hygieneCertNumber,
  hygieneCertVerified: vendor.hygieneCertVerifiedAt !== null,
  bankName: vendor.bankName,
  accountNumberLast4: vendor.accountNumberLast4,
  accountName: vendor.accountName,
  submittedAt: app.updatedAt.toISOString(),
  reviewedAt: app.reviewedAt?.toISOString() ?? null,
});

const selectApplications = (db: Tx = getDb()) =>
  db
    .select({ app: vendorApplicationsTable, vendor: vendorsTable, user: { id: usersTable.id, name: usersTable.name } })
    .from(vendorApplicationsTable)
    .innerJoin(vendorsTable, eq(vendorApplicationsTable.vendorId, vendorsTable.id))
    .innerJoin(usersTable, eq(vendorApplicationsTable.userId, usersTable.id));

async function loadApplication(id: string): Promise<VendorApplication> {
  const rows: Joined[] = await selectApplications().where(eq(vendorApplicationsTable.id, id)).limit(1);
  return toApplication(one(rows));
}

const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "kitchen";

/** New application, or a resubmission after "request changes" (same kitchen row). Bank details are encrypted. */
async function submitApplication(userId: string, input: VendorApplicationInput): Promise<string> {
  const hubs: { areaId: string }[] = await getDb()
    .select({ areaId: coverageHubsTable.areaId })
    .from(coverageHubsTable)
    .where(inArray(coverageHubsTable.areaId, input.areaIds));
  const unknown = input.areaIds.filter((id) => !hubs.some((h) => h.areaId === id));
  if (unknown.length > 0) throw new ApiFailure("validation_failed", `Unknown area: ${unknown.join(", ")}.`);

  return getDb().transaction(async (tx: Tx) => {
    // Serialises concurrent submissions by the same user.
    await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId)).for("update");
    const [latest]: AppRow[] = await tx
      .select()
      .from(vendorApplicationsTable)
      .where(eq(vendorApplicationsTable.userId, userId))
      .orderBy(desc(vendorApplicationsTable.createdAt))
      .limit(1);
    if (latest && latest.status !== "changes_requested") {
      throw new ApiFailure(
        "conflict",
        latest.status === "rejected" ? "This application was declined. Contact support to apply again." : "Your application is already under review.",
      );
    }
    const vendorId = latest?.vendorId ?? `vendor-${randomUUID()}`;
    const fields = {
      name: input.kitchenName,
      category: input.category,
      publicArea: input.publicArea,
      state: input.state,
      kitchenAddress: input.kitchenAddress,
      cacNumber: input.cacNumber ?? null,
      hygieneCertNumber: input.hygieneCertNumber ?? null,
      hygieneCertVerifiedAt: null,
      bankName: input.bankName,
      accountName: input.accountName,
      ...encryptAccountNumber(vendorId, input.accountNumber),
    };
    if (latest) {
      await tx.update(vendorsTable).set(fields).where(eq(vendorsTable.id, vendorId));
      await tx
        .update(vendorApplicationsTable)
        .set({ status: "submitted", areaIds: input.areaIds, updatedAt: new Date() })
        .where(eq(vendorApplicationsTable.id, latest.id));
      return latest.id;
    }
    const slug = `${slugify(input.kitchenName)}-${vendorId.slice(7, 13)}`;
    await tx.insert(vendorsTable).values({
      id: vendorId,
      slug,
      handle: `@${slug}`,
      description: "",
      avatarUrl: "",
      coverUrl: "",
      status: "pending_review",
      verified: false,
      ...fields,
    });
    const id = `application-${randomUUID()}`;
    await tx.insert(vendorApplicationsTable).values({ id, userId, vendorId, areaIds: input.areaIds });
    return id;
  });
}

const DECISION: Record<"approve" | "reject" | "request_changes", VendorApplicationStatus> = {
  approve: "approved",
  reject: "rejected",
  request_changes: "changes_requested",
};

export async function onboardingRoutes(app: FastifyInstance) {
  const signedIn = { preHandler: requireUser() };
  const adminOnly = { preHandler: requireUser("admin") };

  app.post("/v1/vendor-applications", signedIn, async (req, reply) => {
    const user = req.user!;
    if (user.role === "admin" || user.vendorId) return sendError(reply, "forbidden", "This account cannot apply for a kitchen.");
    const input = parseOrReply(vendorApplicationInputSchema, req.body, reply);
    if (!input) return reply;
    try {
      return reply.code(201).send({ application: await loadApplication(await submitApplication(user.id, input)) });
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  app.get("/v1/vendor-applications/mine", signedIn, async (req) => {
    const rows: Joined[] = await selectApplications()
      .where(eq(vendorApplicationsTable.userId, req.user!.id))
      .orderBy(desc(vendorApplicationsTable.createdAt))
      .limit(1);
    return { application: rows[0] ? toApplication(rows[0]) : null };
  });

  app.get("/v1/admin/vendor-applications", adminOnly, async (req, reply) => {
    const query = parseOrReply(listQuery, req.query, reply);
    if (!query) return reply;
    const base = selectApplications();
    // shortcut: newest 200, no paging; add a cursor when the review queue grows.
    const rows: Joined[] = await (query.status ? base.where(eq(vendorApplicationsTable.status, query.status)) : base)
      .orderBy(desc(vendorApplicationsTable.updatedAt))
      .limit(200);
    return { items: rows.map(toApplication) };
  });

  app.post("/v1/admin/vendors/:id/review", adminOnly, async (req, reply) => {
    const params = parseOrReply(vendorParams, req.params, reply);
    const input = params && parseOrReply(vendorApplicationReviewInputSchema, req.body, reply);
    if (!params || !input) return reply;
    const actor = { id: req.user!.id, name: req.user!.name };
    try {
      const id = await getDb().transaction(async (tx: Tx) => {
        const [row]: AppRow[] = await tx
          .select()
          .from(vendorApplicationsTable)
          .where(eq(vendorApplicationsTable.vendorId, params.id))
          .for("update")
          .limit(1);
        if (!row) throw new ApiFailure("not_found", "Application not found.");
        if (row.status !== "submitted") throw new ApiFailure("conflict", "Only submitted applications can be reviewed.");
        const status = DECISION[input.decision];
        const now = new Date();
        await tx
          .update(vendorApplicationsTable)
          .set({ status, reviewNote: input.note, reviewedBy: actor.id, reviewedAt: now, updatedAt: now })
          .where(eq(vendorApplicationsTable.id, row.id));
        const vendorChanges = {
          ...(status === "approved" ? { status: "approved" } : {}),
          ...(input.hygieneCertVerified !== undefined ? { hygieneCertVerifiedAt: input.hygieneCertVerified ? now : null } : {}),
        };
        if (Object.keys(vendorChanges).length > 0) {
          await tx.update(vendorsTable).set(vendorChanges).where(eq(vendorsTable.id, row.vendorId));
        }
        if (status === "approved") {
          await tx.update(usersTable).set({ role: "vendor", vendorId: row.vendorId }).where(eq(usersTable.id, row.userId));
        }
        await writeAudit(tx, actor, `vendor_application_${status}`, row.vendorId, "vendor");
        return row.id;
      });
      return { application: await loadApplication(id) };
    } catch (err) {
      return sendFailure(reply, err);
    }
  });
}
