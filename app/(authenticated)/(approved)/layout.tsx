import type { ReactNode } from "react";
import AppShell from "@/components/AppShell";
import { getSavedGroups } from "@/db/queries/saved-groups";
import { requireApprovedUser } from "@/lib/auth/access";

export default async function ApprovedLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requireApprovedUser();

  return (
    <AppShell
      firstName={user.firstName}
      lastName={user.lastName}
      email={user.email}
      isAdmin={user.isAdmin}
      groups={await getSavedGroups()}
    >
      {children}
    </AppShell>
  );
}
