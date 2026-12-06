import "server-only";
import type {
  EmergingPattern,
  PatternEvidence,
  PatternPriority,
} from "@/lib/library/pattern-filters";
import { and, desc, eq, gt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { accidents, patterns } from "@/db/schema";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import { evidenceOptions, reviewOptions } from "@/lib/library/pattern-filters";
import { toIsoTimestamp } from "@/lib/utils";

export type LatestPattern = {
  patternId: string;
  title: string;
  itemCount: number;
  newItemCount: number;
  evidence: PatternEvidence | null;
  priority: PatternPriority | null;
};

const patternSelection = {
  patternId: patterns.patternId,
  title: patterns.title,
  itemCount: sql<number>`coalesce(cardinality(${patterns.itemIds}), 0)`.mapWith(
    Number,
  ),
  emergedAt: patterns.emergedAt,
  // Read the new field when present while older Supabase schemas still serve the dashboard.
  priority: sql<PatternPriority | null>`to_jsonb(${patterns}) ->> ${patterns.priority.name}::text`,
};
export const notArchived = sql`lower(trim(coalesce(${patterns.signalStatus}, ''))) <> 'archived'`;
const storedEvidenceLabel = (value: string | null) =>
  evidenceOptions.find(
    option => option.toLowerCase() === value?.trim().toLowerCase(),
  );
const newestFirst = [desc(patterns.emergedAt), desc(patterns.patternId)];

export function getActivePatternCount() {
  return db.$count(patterns, notArchived);
}

export const getLatestPatterns = async (
  limit: number,
  since: string | null,
  through: string,
) => {
  const rows = await db
    .select({
      ...patternSelection,
      evidence: patterns.evidenceStatus,
      newItemCount: since
        ? sql<number>`(
            select count(*) from ${accidents}
            where ${accidents.itemId} = any(${patterns.itemIds})
              and ${accidents.addedAt} > ${since}
              and ${accidents.addedAt} <= ${through}
          )`.mapWith(Number)
        : sql<number>`0`,
      // Window functions run before LIMIT, so this counts every pattern.
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(patterns)
    .where(
      and(
        notArchived,
        since ? gt(patterns.emergedAt, since) : undefined,
        lte(patterns.emergedAt, through),
      ),
    )
    // The ID breaks ties between patterns inserted in the same transaction.
    .orderBy(...newestFirst)
    .limit(limit);

  const latestPatterns: LatestPattern[] = rows.map(row => ({
    patternId: row.patternId,
    title: row.title,
    itemCount: row.itemCount,
    newItemCount: row.newItemCount,
    evidence: storedEvidenceLabel(row.evidence) ?? null,
    priority: row.priority,
  }));

  return { patterns: latestPatterns, total: rows[0]?.total ?? 0 };
};

export async function getEmergingPatterns({
  since,
  through,
}: {
  since?: string;
  through?: string;
} = {}): Promise<EmergingPattern[]> {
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
    .where(
      and(
        since ? gt(patterns.emergedAt, since) : undefined,
        through ? lte(patterns.emergedAt, through) : undefined,
        through ? notArchived : undefined,
      ),
    )
    .groupBy(patterns.patternId)
    .orderBy(...newestFirst);

  return rows.map(row => {
    const signal = row.signal?.trim().toLowerCase();
    const confirmed = signal === "confirmed" || signal === "reviewed";
    return {
      id: row.patternId,
      title: row.title,
      description: row.description ?? "",
      surfacedAt: toIsoTimestamp(row.emergedAt)?.slice(0, 10) ?? null,
      supportingItemCount: row.itemCount,
      sourceCount: row.sourceCount,
      priority: row.priority ?? "Unassessed",
      saved: false,
      archived: signal === "archived",
      reviewStatus: confirmed ? "Confirmed" : "Needs review",
      review:
        reviewOptions.find(option => option.toLowerCase() === signal) ??
        (confirmed || row.reviewed ? "Reviewed" : "Awaiting review"),
      evidence:
        storedEvidenceLabel(row.evidence) ??
        (row.sourceCount === 1 ? "Single source" : "Needs corroboration"),
      topic: row.topic ?? "",
      platforms: [...new Set(row.platforms.flatMap(parseClassificationLabels))],
      populations: [
        ...new Set(row.populations.flatMap(parseClassificationLabels)),
      ],
    };
  });
}

export type PatternDetail = {
  id: string;
  title: string;
  summary: string;
  whatChanged: string;
  priority: PatternPriority;
  archived: boolean;
  emergedAt: string | null;
  updatedAt: string | null;
  itemIds: string[];
};

export async function getPattern(id: string): Promise<PatternDetail | null> {
  const [row] = await db
    .select({
      id: patterns.patternId,
      title: patterns.title,
      summary: patterns.description,
      whatChanged: patterns.whySurfaced,
      priority: patterns.priority,
      signal: patterns.signalStatus,
      emergedAt: patterns.emergedAt,
      updatedAt: patterns.updatedAt,
      itemIds: patterns.itemIds,
    })
    .from(patterns)
    .where(eq(patterns.patternId, id))
    .limit(1);
  if (!row) return null;

  return {
    id: row.id,
    title: row.title,
    summary: row.summary ?? "",
    whatChanged: row.whatChanged ?? "",
    priority: row.priority ?? "Unassessed",
    archived: row.signal?.trim().toLowerCase() === "archived",
    emergedAt: toIsoTimestamp(row.emergedAt),
    updatedAt: toIsoTimestamp(row.updatedAt),
    itemIds: [...new Set(row.itemIds ?? [])],
  };
}
