"use server";

import type { ActionResult, DetailsChanges, PeopleNotice } from "./view";
import { revalidatePath } from "next/cache";
import {
  and,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import { onboardingFieldLimits } from "@/actions/onboarding/validation";
import { createSupabaseAdminClient } from "@/actions/supabase/admin";
import { authAccounts, authInvitedAt } from "@/actions/supabase/profile";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { siteUrl } from "@/lib/auth/site-url";
import { isUuid } from "@/lib/validation/uuid";
import { INVITE_MESSAGE_LIMIT, MAX_INVITES, parseInviteEmails } from "./view";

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
  currentStatus: "pending" | "rejected" | "approved" = "pending",
): Promise<ActionResult> {
  const admin = await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");

  const decidedAt = new Date().toISOString();
  const unacceptedInvite = currentStatus === "approved";
  const [updatedUser] = await db
    .update(users)
    .set({
      approvalStatus,
      approvalDecidedBy: admin.userId,
      approvalDecidedAt: decidedAt,
    })
    .where(
      and(
        eq(users.userId, userId),
        eq(users.approvalStatus, currentStatus),
        unacceptedInvite
          ? and(
              eq(users.onboardingComplete, false),
              exists(
                db
                  .select({ id: authAccounts.id })
                  .from(authAccounts)
                  .where(
                    and(
                      eq(authAccounts.id, users.userId),
                      isNotNull(authInvitedAt),
                      isNull(authAccounts.emailConfirmedAt),
                    ),
                  ),
              ),
            )
          : undefined,
      ),
    )
    .returning({ userId: users.userId });

  if (!updatedUser) {
    return fail(
      unacceptedInvite
        ? "not-invited"
        : currentStatus === "pending"
          ? "already-reviewed"
          : "user-changed",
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

// Serialize revocation and demotion so concurrent changes leave an active admin.
const lockAdminRemovals = (transaction: Transaction) =>
  transaction.execute(sql`select pg_advisory_xact_lock(320032)`);

const activeAdmin = and(
  eq(users.isAdmin, true),
  eq(users.approvalStatus, "approved"),
  eq(users.onboardingComplete, true),
);

async function hasOtherActiveAdmin(transaction: Transaction, userId: string) {
  const [otherAdmin] = await transaction
    .select({ id: users.userId })
    .from(users)
    .where(and(activeAdmin, ne(users.userId, userId)))
    .limit(1);
  return Boolean(otherAdmin);
}

async function removeAdmin(transaction: Transaction, userId: string) {
  await lockAdminRemovals(transaction);

  if (!(await hasOtherActiveAdmin(transaction, userId))) {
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
  if (userId.toLowerCase() === admin.userId) return fail("self-change");

  const result = await db.transaction(transaction =>
    removeAdmin(transaction, userId),
  );

  return result === "updated" ? done() : fail(result);
}

export async function revokeUser(userId: string) {
  const admin = await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");
  if (userId.toLowerCase() === admin.userId) return fail("self-change");

  const result = await db.transaction(async transaction => {
    await lockAdminRemovals(transaction);

    // Recheck the actor after waiting for a concurrent access change.
    const [actor] = await transaction
      .select({ id: users.userId })
      .from(users)
      .where(and(activeAdmin, eq(users.userId, admin.userId)));
    if (!actor) return "user-changed";

    const [person] = await transaction
      .select({ isAdmin: users.isAdmin })
      .from(users)
      .where(
        and(eq(users.userId, userId), eq(users.approvalStatus, "approved")),
      )
      .for("update");
    if (!person) return "user-changed";
    if (person.isAdmin && !(await hasOtherActiveAdmin(transaction, userId))) {
      return "last-admin";
    }

    await transaction
      .update(users)
      .set({
        approvalStatus: "rejected",
        isAdmin: false,
        approvalDecidedBy: admin.userId,
        approvalDecidedAt: new Date().toISOString(),
      })
      .where(eq(users.userId, userId));
    return "updated";
  });

  return result === "updated" ? done() : fail(result);
}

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
  if (access && userId.toLowerCase() === admin.userId)
    return fail("self-change");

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

// Null when SUPABASE_SECRET_KEY is missing, so the page shows a notice
// instead of crashing.
function adminClient() {
  try {
    return createSupabaseAdminClient();
  } catch (error) {
    console.error("Supabase admin client unavailable", error);
    return null;
  }
}

export type InviteOutcome =
  | {
      ok: true;
      sent: string[];
      repaired: string[];
      failed: { email: string; reason: string }[];
    }
  | { ok: false; notice: PeopleNotice };

async function saveInviteAccess(
  userId: string,
  email: string,
  adminId: string,
  isAdmin: boolean,
) {
  const [saved] = await db
    .insert(users)
    .values({
      userId,
      firstName: "",
      lastName: "",
      email,
      isAdmin,
      approvalStatus: "approved",
      approvalDecidedBy: adminId,
      approvalDecidedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: users.userId,
      set: { isAdmin },
      setWhere: and(
        eq(users.onboardingComplete, false),
        eq(users.approvalStatus, "approved"),
      ),
    })
    .returning({ userId: users.userId });
  return Boolean(saved);
}

// Sends a Supabase invite per address and adds each person as already
// approved with the chosen access. They finish onboarding after setting a
// password (see the auth callback's invite branch).
export async function inviteUsers(input: {
  emails: string[];
  access: "member" | "admin";
  message: string;
}): Promise<InviteOutcome> {
  const admin = await requireAdmin();

  const { emails, invalid } = parseInviteEmails(
    Array.isArray(input.emails) ? input.emails.join(",") : "",
  );
  const message = typeof input.message === "string" ? input.message.trim() : "";

  if (input.access !== "member" && input.access !== "admin") {
    return { ok: false, notice: "invalid-access" };
  }
  if (
    !emails.length ||
    emails.length > MAX_INVITES ||
    message.length > INVITE_MESSAGE_LIMIT
  ) {
    return { ok: false, notice: "invite-failed" };
  }

  const failed = invalid.map(email => ({
    email,
    reason: "Not a valid email address.",
  }));

  // Addresses Supabase already knows. An invite nobody has opened yet is
  // sent again; real accounts (and opened invites) are left alone.
  const known = new Map(
    (
      await db
        .select({
          email: authAccounts.email,
          userId: authAccounts.id,
          confirmedAt: authAccounts.emailConfirmedAt,
          invitedAt: authInvitedAt,
          onboardingComplete: users.onboardingComplete,
          approvalStatus: users.approvalStatus,
        })
        .from(authAccounts)
        .leftJoin(users, eq(users.userId, authAccounts.id))
        .where(inArray(authAccounts.email, emails))
    ).map(row => [row.email?.toLowerCase(), row]),
  );

  const supabase = adminClient();
  if (!supabase) return { ok: false, notice: "invite-failed" };

  const redirectTo = `${await siteUrl()}/auth/callback?flow=invite`;
  const inviterName = `${admin.firstName} ${admin.lastName}`.trim();
  const sent: string[] = [];
  const repaired: string[] = [];
  const saveAccess = async (userId: string, email: string) => {
    try {
      return await saveInviteAccess(
        userId,
        email,
        admin.userId,
        input.access === "admin",
      );
    } catch (error) {
      console.error("Could not save invite access", error);
      return false;
    }
  };

  // Send sequentially so rate limiting can be reported per recipient.
  for (const email of emails) {
    const account = known.get(email);
    const invitedOnly =
      account?.invitedAt && account.onboardingComplete !== true;
    if (
      account &&
      invitedOnly &&
      account.confirmedAt &&
      account.onboardingComplete === null
    ) {
      if (await saveAccess(account.userId, email)) repaired.push(email);
      else
        failed.push({
          email,
          reason:
            "The invite was accepted, but access couldn’t be saved. Check their status in People.",
        });
      continue;
    }
    if (account?.approvalStatus === "rejected") {
      failed.push({
        email,
        reason:
          "Access was revoked. Restore it in People before inviting again.",
      });
      continue;
    }
    if (
      account &&
      (!invitedOnly ||
        account.confirmedAt ||
        account.approvalStatus === "pending")
    ) {
      failed.push({
        email,
        reason: invitedOnly
          ? "Already accepted the invite."
          : "Already has an account.",
      });
      continue;
    }

    const { data, error } = await supabase.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: { invited_by: inviterName, invite_message: message },
    });

    if (error || !data.user) {
      failed.push({
        email,
        reason:
          error?.status === 429
            ? "Too many emails sent. Try again later."
            : "Couldn't send the invite.",
      });
      continue;
    }

    if (await saveAccess(data.user.id, email)) {
      sent.push(email);
    } else {
      failed.push({
        email,
        reason:
          "The email was sent, but access couldn’t be saved. Check People or retry to recover the invite.",
      });
    }
  }

  revalidatePath("/admin/users");
  return { ok: true, sent, repaired, failed };
}

// An invite nobody has opened yet. Once the link is used the email is
// confirmed, and Resend/Cancel must not touch that (now real) account.
async function pendingInvite(userId: string) {
  const [invite] = await db
    .select({ userId: users.userId, email: users.email })
    .from(users)
    .innerJoin(authAccounts, eq(authAccounts.id, users.userId))
    .where(
      and(
        eq(users.userId, userId),
        isNotNull(authInvitedAt),
        eq(users.onboardingComplete, false),
        eq(users.approvalStatus, "approved"),
        isNull(authAccounts.emailConfirmedAt),
      ),
    )
    .limit(1);

  return invite;
}

export async function resendInvite(userId: string) {
  await requireAdmin();

  if (!isUuid(userId)) return fail("invalid-user");

  const invite = await pendingInvite(userId);
  if (!invite?.email) return fail("not-invited");

  const supabase = adminClient();
  if (!supabase) return fail("invite-failed");

  const { data: account } = await supabase.auth.admin.getUserById(userId);
  // Supabase re-sends the invite email to an unconfirmed invited user.
  const { error } = await supabase.auth.admin.inviteUserByEmail(invite.email, {
    redirectTo: `${await siteUrl()}/auth/callback?flow=invite`,
    data: account.user?.user_metadata,
  });

  return error ? fail("invite-failed") : done();
}

export async function cancelInvite(userId: string) {
  return updateApprovalStatus(userId, "rejected", "approved");
}
