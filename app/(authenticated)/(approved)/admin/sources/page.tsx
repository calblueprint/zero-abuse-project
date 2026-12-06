import { asc, count, eq } from "drizzle-orm";
import AppShell from "@/components/AppShell";
import { db } from "@/db";
import { accidents, sources, users } from "@/db/schema";
import { requireApprovedUser } from "@/lib/auth/access";
import { toIsoTimestamp } from "@/lib/utils";
import SourcesView from "./SourcesView";

export const metadata = { title: "Sources" };

export default async function AdminSourcesPage() {
  const user = await requireApprovedUser();
  const sourceList = await db
    .select({
      sourceId: sources.sourceId,
      name: sources.name,
      tier: sources.tier,
      type: sources.type,
      baseUrl: sources.baseUrl,
      isActive: sources.isActive,
      lastCrawledAt: sources.lastCrawledAt,
      addedAt: sources.addedAt,
      addedByFirstName: users.firstName,
      addedByLastName: users.lastName,
    })
    .from(sources)
    .leftJoin(users, eq(sources.addedBy, users.userId))
    .orderBy(asc(sources.name));
  const usageRows = await db
    .select({ sourceId: accidents.sourceId, total: count() })
    .from(accidents)
    .groupBy(accidents.sourceId);
  const usageCounts = new Map(usageRows.map(row => [row.sourceId, row.total]));

  return (
    <AppShell
      firstName={user.firstName}
      lastName={user.lastName}
      email={user.email}
      isAdmin={user.isAdmin}
    >
      <SourcesView
        isAdmin={user.isAdmin}
        sources={sourceList.map(source => ({
          sourceId: source.sourceId,
          name: source.name,
          tier: source.tier,
          type: source.type,
          baseUrl: source.baseUrl,
          isActive: source.isActive,
          lastCrawledAt: toIsoTimestamp(source.lastCrawledAt),
          addedAt: toIsoTimestamp(source.addedAt),
          addedByName: source.addedByFirstName
            ? [source.addedByFirstName, source.addedByLastName]
                .filter(Boolean)
                .join(" ")
            : null,
          usageCount: usageCounts.get(source.sourceId) ?? 0,
        }))}
        now={new Date().toISOString()}
      />
    </AppShell>
  );
}
