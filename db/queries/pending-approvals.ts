import "server-only";
import { count, eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";

export async function getPendingApprovalCount() {
  await requireAdmin();
  const [row] = await db
    .select({ total: count() })
    .from(users)
    .where(eq(users.approvalStatus, "pending"));

  return row?.total ?? 0;
}
