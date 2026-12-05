import "server-only";
import type { EmergingPattern } from "@/lib/library/pattern-filters";
import { desc, sql } from "drizzle-orm";
import { db } from "@/db";
import { accidents, patterns } from "@/db/schema";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import { evidenceOptions, reviewOptions } from "@/lib/library/pattern-filters";
import { toIsoTimestamp } from "@/lib/utils";

export type LatestPattern = {
  patternId: string;
  title: string;
  itemCount: number;
  emergedAt: string | null;
};

const patternSelection = {
  patternId: patterns.patternId,
  title: patterns.title,
  itemCount: sql<number>`coalesce(cardinality(${patterns.itemIds}), 0)`.mapWith(
    Number,
  ),
  emergedAt: patterns.emergedAt,
};
const newestFirst = [desc(patterns.emergedAt), desc(patterns.patternId)];

export const getLatestPatterns = async (limit: number) => {
  const rows = await db
    .select({
      ...patternSelection,
      // Window functions run before LIMIT, so this counts every pattern.
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(patterns)
    // The ID breaks ties between patterns inserted in the same transaction.
    .orderBy(...newestFirst)
    .limit(limit);

  const latestPatterns: LatestPattern[] = rows.map(row => ({
    patternId: row.patternId,
    title: row.title,
    itemCount: row.itemCount,
    emergedAt: toIsoTimestamp(row.emergedAt),
  }));

  return { patterns: latestPatterns, total: rows[0]?.total ?? 0 };
};

export async function getEmergingPatterns(): Promise<EmergingPattern[]> {
  const rows = await db
    .select({
      ...patternSelection,
      description: patterns.description,
      signal: patterns.signalStatus,
      evidence: patterns.evidenceStatus,
      reviewed: sql<boolean>`${patterns.reviewedBy} is not null`,
      topic: patterns.patternType,
      sourceCount: sql<number>`count(distinct ${accidents.sourceId})`.mapWith(
        Number,
      ),
      platforms: sql<
        (string | null)[]
      >`array_agg(distinct ${accidents.platform})`,
      populations: sql<
        (string | null)[]
      >`array_agg(distinct ${accidents.affectedPopulation})`,
    })
    .from(patterns)
    .leftJoin(accidents, sql`${accidents.itemId} = any(${patterns.itemIds})`)
    .groupBy(patterns.patternId)
    .orderBy(...newestFirst);

  return rows.map(row => {
    const signal = row.signal?.trim().toLowerCase();
    const evidence = row.evidence?.trim().toLowerCase();
    const confirmed = signal === "confirmed" || signal === "reviewed";
    return {
      id: row.patternId,
      title: row.title,
      description: row.description ?? "",
      surfacedAt: toIsoTimestamp(row.emergedAt)?.slice(0, 10) ?? null,
      supportingItemCount: row.itemCount,
      sourceCount: row.sourceCount,
      // The patterns schema has no priority or per-user bookmark fields.
      priority: "Unassessed",
      saved: false,
      archived: signal === "archived",
      reviewStatus: confirmed ? "Confirmed" : "Needs review",
      review:
        reviewOptions.find(option => option.toLowerCase() === signal) ??
        (confirmed || row.reviewed ? "Reviewed" : "Awaiting review"),
      evidence:
        evidenceOptions.find(option => option.toLowerCase() === evidence) ??
        (row.sourceCount === 1 ? "Single source" : "Needs corroboration"),
      topic: row.topic ?? "",
      platforms: [...new Set(row.platforms.flatMap(parseClassificationLabels))],
      populations: [
        ...new Set(row.populations.flatMap(parseClassificationLabels)),
      ],
    };
  });
}
