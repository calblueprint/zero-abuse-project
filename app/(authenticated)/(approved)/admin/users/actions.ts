"use server";

import type { ActionResult, PeopleNotice } from "./view";
import { revalidatePath } from "next/cache";
import { and, count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { isUuid } from "@/lib/validation/uuid";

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

export async function promoteUser(userId: string) {
  await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");

  const [updatedUser] = await db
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

  return updatedUser ? done() : fail("user-changed");
}

export async function demoteUser(userId: string) {
  const admin = await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");
  if (userId === admin.userId) return fail("self-change");

  const result = await db.transaction(async transaction => {
    // Serialize demotions so two admins cannot both remove the final admin.
    await transaction.execute(sql`select pg_advisory_xact_lock(320032)`);

    const [{ activeAdmins }] = await transaction
      .select({ activeAdmins: count() })
      .from(users)
      .where(
        and(eq(users.isAdmin, true), eq(users.approvalStatus, "approved")),
      );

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
  });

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
