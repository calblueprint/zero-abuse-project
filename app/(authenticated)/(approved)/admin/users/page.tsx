import type { SearchParams } from "@/lib/validation/search-params";
import { eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase/rls";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { toIsoTimestamp } from "@/lib/utils";
import PeopleView from "./PeopleView";
import { applyPeopleView, parsePeopleView } from "./view";

export const metadata = { title: "People" };

type Props = { searchParams: Promise<SearchParams> };

const authAccounts = alias(authUsers, "auth_accounts");

export default async function AdminUsersPage({ searchParams }: Props) {
  const admin = await requireAdmin();
  const view = parsePeopleView(await searchParams);
  const people = await db
    .select({
      userId: users.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      organization: users.organization,
      role: users.role,
      isAdmin: users.isAdmin,
      approvalStatus: users.approvalStatus,
      joinedAt: sql<string | null>`${authAccounts.createdAt}`,
      decidedAt: users.approvalDecidedAt,
    })
    .from(users)
    .leftJoin(authAccounts, eq(authAccounts.id, users.userId));

  const result = applyPeopleView(
    people.map(person => ({
      ...person,
      joinedAt: toIsoTimestamp(person.joinedAt),
      decidedAt: toIsoTimestamp(person.decidedAt),
    })),
    view,
  );

  return (
    <PeopleView
      currentUserId={admin.userId}
      now={new Date().toISOString()}
      result={result}
      view={view}
    />
  );
}
