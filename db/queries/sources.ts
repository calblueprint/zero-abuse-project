import "server-only";
import { asc, sql } from "drizzle-orm";
import { db } from "@/db";
import { sources } from "@/db/schema";
import { toIsoTimestamp } from "@/lib/utils";

export async function getSources() {
  const rows = await db
    .select({
      sourceId: sources.sourceId,
      name: sources.name,
      tier: sources.tier,
      type: sources.type,
      baseUrl: sources.baseUrl,
      isActive: sources.isActive,
      lastCrawledAt: sources.lastCrawledAt,
      // A missing outcome column on databases awaiting migration reads as NULL.
      lastCrawlSucceeded: sql<
        boolean | null
      >`(to_jsonb(${sources}) ->> ${sources.lastCrawlSucceeded.name}::text)::boolean`,
      addedAt: sources.addedAt,
    })
    .from(sources)
    .orderBy(asc(sources.name));

  return rows.map(source => ({
    ...source,
    lastCrawledAt: toIsoTimestamp(source.lastCrawledAt),
    addedAt: toIsoTimestamp(source.addedAt),
  }));
}
