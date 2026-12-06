import type { SearchParams } from "@/lib/validation/search-params";
import { eq } from "drizzle-orm";
import AppShell from "@/components/AppShell";
import { db } from "@/db";
import { authAccounts } from "@/db/auth";
import { users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth/access";
import { toIsoTimestamp } from "@/lib/utils";
import PeopleView from "./PeopleView";
import { applyPeopleView, parsePeopleView } from "./view";

export const metadata = { title: "People" };

type Props = { searchParams: Promise<SearchParams> };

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
      joinedAt: authAccounts.createdAt,
      decidedAt: users.approvalDecidedAt,
      invitedAt: users.invitedAt,
      onboardingComplete: users.onboardingComplete,
    })
    .from(users)
    .leftJoin(authAccounts, eq(authAccounts.id, users.userId));

  const result = applyPeopleView(
    people.map(person => ({
      ...person,
      joinedAt: toIsoTimestamp(person.joinedAt),
      decidedAt: toIsoTimestamp(person.decidedAt),
      invitedAt: toIsoTimestamp(person.invitedAt),
    })),
    view,
  );

  return (
    <AppShell
      firstName={admin.firstName}
      lastName={admin.lastName}
      email={admin.email}
      isAdmin={admin.isAdmin}
    >
      <PeopleView
        currentUserId={admin.userId}
        now={new Date().toISOString()}
        result={result}
        view={view}
      />
    </AppShell>
  );
}
