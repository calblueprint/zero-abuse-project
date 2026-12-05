"use server";

import type { ActionResult, DetailsChanges, PeopleNotice } from "./view";
import { revalidatePath } from "next/cache";
import { and, count, eq, sql } from "drizzle-orm";
import { onboardingFieldLimits } from "@/actions/onboarding/validation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { isUuid } from "@/lib/validation/uuid";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const done = (): ActionResult => {
  revalidatePath("/admin/users");
  return { ok: true };
};

// Refresh on failure too: most failures mean someone else changed the person,
// so the list on screen is out of date.
const fail = (notice: PeopleNotice): ActionResult => {
  revalidatePath("/admin/users");
  return { ok: false, notice };
};

async function updateApprovalStatus(
  userId: string,
  approvalStatus: "approved" | "rejected",
  currentStatus: "pending" | "rejected" = "pending",
): Promise<ActionResult> {
  const admin = await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");

  const decidedAt = new Date().toISOString();
  const [updatedUser] = await db
    .update(users)
    .set({
      approvalStatus,
      approvalDecidedBy: admin.userId,
      approvalDecidedAt: decidedAt,
    })
    .where(
      and(eq(users.userId, userId), eq(users.approvalStatus, currentStatus)),
    )
    .returning({ userId: users.userId });

  if (!updatedUser) {
    return fail(
      currentStatus === "pending" ? "already-reviewed" : "user-changed",
    );
  }

  revalidatePath("/admin/users");
  revalidatePath("/");
  return { ok: true, decidedAt };
}

export async function approveUser(userId: string) {
  return updateApprovalStatus(userId, "approved");
}

export async function rejectUser(userId: string) {
  return updateApprovalStatus(userId, "rejected");
}

export async function restoreUser(userId: string) {
  return updateApprovalStatus(userId, "approved", "rejected");
}

// Undo from the approval toast: reverts that one approval (this admin's, at
// that time), and only while the person is still a non-admin member.
export async function undoApproval(userId: string, decidedAt: string) {
  const admin = await requireAdmin();

  if (!isUuid(userId) || Number.isNaN(Date.parse(decidedAt))) {
    return fail("invalid-user");
  }

  const [updatedUser] = await db
    .update(users)
    .set({
      approvalStatus: "pending",
      approvalDecidedBy: null,
      approvalDecidedAt: null,
    })
    .where(
      and(
        eq(users.userId, userId),
        eq(users.approvalStatus, "approved"),
        eq(users.isAdmin, false),
        eq(users.approvalDecidedBy, admin.userId),
        eq(users.approvalDecidedAt, decidedAt),
      ),
    )
    .returning({ userId: users.userId });

  return updatedUser ? done() : fail("user-changed");
}

async function grantAdmin(executor: typeof db | Transaction, userId: string) {
  const [updatedUser] = await executor
    .update(users)
    .set({ isAdmin: true })
    .where(
      and(
        eq(users.userId, userId),
        eq(users.approvalStatus, "approved"),
        eq(users.isAdmin, false),
      ),
    )
    .returning({ userId: users.userId });

  return updatedUser ? "updated" : "user-changed";
}

// Serialized so two admins can't both remove the final admin.
async function removeAdmin(transaction: Transaction, userId: string) {
  await transaction.execute(sql`select pg_advisory_xact_lock(320032)`);

  const [{ activeAdmins }] = await transaction
    .select({ activeAdmins: count() })
    .from(users)
    .where(and(eq(users.isAdmin, true), eq(users.approvalStatus, "approved")));

  if (activeAdmins <= 1) {
    return "last-admin";
  }

  const [updatedUser] = await transaction
    .update(users)
    .set({ isAdmin: false })
    .where(
      and(
        eq(users.userId, userId),
        eq(users.isAdmin, true),
        eq(users.approvalStatus, "approved"),
      ),
    )
    .returning({ userId: users.userId });

  return updatedUser ? "updated" : "user-changed";
}

export async function promoteUser(userId: string) {
  await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");

  const result = await grantAdmin(db, userId);
  return result === "updated" ? done() : fail(result);
}

export async function demoteUser(userId: string) {
  const admin = await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");
  if (userId === admin.userId) return fail("self-change");

  const result = await db.transaction(transaction =>
    removeAdmin(transaction, userId),
  );

  return result === "updated" ? done() : fail(result);
}

export async function revokeUser(userId: string) {
  const admin = await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");
  if (userId === admin.userId) return fail("self-change");

  const [updatedUser] = await db
    .update(users)
    .set({
      approvalStatus: "rejected",
      approvalDecidedBy: admin.userId,
      approvalDecidedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(users.userId, userId),
        eq(users.approvalStatus, "approved"),
        eq(users.isAdmin, false),
      ),
    )
    .returning({ userId: users.userId });

  return updatedUser ? done() : fail("user-changed");
}

// Saves the panel's edits. Only the fields the admin changed are sent.
export async function updatePersonDetails(
  userId: string,
  changes: DetailsChanges,
) {
  const admin = await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");

  const text = (value: unknown) =>
    typeof value === "string" ? value.trim() : undefined;
  const organization = text(changes.organization);
  const role = text(changes.role);
  const access = changes.access;

  if (
    (organization?.length ?? 0) > onboardingFieldLimits.organization ||
    (role?.length ?? 0) > onboardingFieldLimits.role
  ) {
    return fail("invalid-details");
  }
  if (access !== undefined && access !== "admin" && access !== "member") {
    return fail("invalid-access");
  }
  if (access && userId === admin.userId) return fail("self-change");

  const result = await db.transaction(async transaction => {
    // Access first: it is the change that can be refused.
    if (access) {
      const changed =
        access === "admin"
          ? await grantAdmin(transaction, userId)
          : await removeAdmin(transaction, userId);
      if (changed !== "updated") return changed;
    }

    if (organization === undefined && role === undefined) return "updated";

    const [updatedUser] = await transaction
      .update(users)
      .set({
        ...(organization !== undefined && {
          organization: organization || null,
        }),
        ...(role !== undefined && { role: role || null }),
      })
      .where(eq(users.userId, userId))
      .returning({ userId: users.userId });

    return updatedUser ? "updated" : "user-changed";
  });

  return result === "updated" ? done() : fail(result);
}
