import "server-only";
import type {
  EmergingPattern,
  PatternEvidence,
  PatternPriority,
} from "@/lib/library/pattern-filters";
import { and, desc, eq, gt, lte, notExists, sql } from "drizzle-orm";
import { db } from "@/db";
import { accidents, patterns, patternViews } from "@/db/schema";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import { evidenceOptions, reviewOptions } from "@/lib/library/pattern-filters";
import { toIsoTimestamp } from "@/lib/utils";
import { sharedIncident } from "./incident-access";

export type LatestPattern = {
  patternId: string;
  title: string;
  itemCount: number;
  evidence: PatternEvidence | null;
  priority: PatternPriority | null;
};

// Patterns are shared. Even an accidental association must not count or expose
// a restricted incident in a pattern.
const sharedItemIds = sql<
  string[]
>`array(select ${accidents.itemId} from unnest(${patterns.itemIds}) with ordinality as item(id, position) join ${accidents} on ${accidents.itemId} = item.id where ${sharedIncident} order by item.position)`;

const patternSelection = {
  patternId: patterns.patternId,
  title: patterns.title,
  itemCount: sql<number>`cardinality(${sharedItemIds})`.mapWith(Number),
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

const unviewedBy = (userId: string) =>
  notExists(
    db
      .select({ id: patternViews.patternId })
      .from(patternViews)
      .where(
        and(
          eq(patternViews.userId, userId),
          eq(patternViews.patternId, patterns.patternId),
        ),
      ),
  );

export const getLatestUnviewedPatterns = async (
  userId: string,
  limit: number,
  through: string,
) => {
  const rows = await db
    .select({
      ...patternSelection,
      evidence: patterns.evidenceStatus,
      // Window functions run before LIMIT, so this counts every pattern.
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(patterns)
    .where(
      and(notArchived, unviewedBy(userId), lte(patterns.emergedAt, through)),
    )
    // The ID breaks ties between patterns inserted in the same transaction.
    .orderBy(...newestFirst)
    .limit(limit);

  const latestPatterns: LatestPattern[] = rows.map(row => ({
    patternId: row.patternId,
    title: row.title,
    itemCount: row.itemCount,
    evidence: storedEvidenceLabel(row.evidence) ?? null,
    priority: row.priority,
  }));

  return { patterns: latestPatterns, total: rows[0]?.total ?? 0 };
};

export async function getEmergingPatterns({
  since,
  through,
  unviewedFor,
}: {
  since?: string;
  through?: string;
  unviewedFor?: string;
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
    .leftJoin(
      accidents,
      sql`${accidents.itemId} = any(${patterns.itemIds}) and ${sharedIncident}`,
    )
    .where(
      and(
        since ? gt(patterns.emergedAt, since) : undefined,
        through ? lte(patterns.emergedAt, through) : undefined,
        through || unviewedFor ? notArchived : undefined,
        unviewedFor ? unviewedBy(unviewedFor) : undefined,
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
      itemIds: sharedItemIds,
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
