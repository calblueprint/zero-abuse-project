import "server-only";
import type { SourceRecord } from "@/app/(authenticated)/(approved)/admin/sources/view";
import { and, asc, count, eq, exists, gte, lte, or, sql } from "drizzle-orm";
import { getCrawlHealth } from "@/app/(authenticated)/(approved)/admin/sources/view";
import { db } from "@/db";
import { accidents, sourceCrawlRuns, sources, users } from "@/db/schema";
import { toIsoTimestamp } from "@/lib/utils";
import { incidentVisibility } from "./incident-access";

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
      // Databases awaiting the outcome migration return NULL.
      lastCrawlSucceeded: sql<
        boolean | null
      >`(to_jsonb(${sources}) ->> ${sources.lastCrawlSucceeded.name}::text)::boolean`,
      addedAt: sources.addedAt,
    })
    .from(sources)
    .where(
      or(
        sql`${sources.type} is distinct from 'document'`,
        exists(
          db
            .select({ id: accidents.itemId })
            .from(accidents)
            .where(
              and(
                eq(accidents.sourceId, sources.sourceId),
                await incidentVisibility(),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(sources.name));

  return rows.map(source => ({
    ...source,
    lastCrawledAt: toIsoTimestamp(source.lastCrawledAt),
    addedAt: toIsoTimestamp(source.addedAt),
  }));
}

export async function getSourcesWithDetails(): Promise<SourceRecord[]> {
  const [sourceList, details] = await Promise.all([
    getSources(),
    db
      .select({
        sourceId: sources.sourceId,
        addedByName: sql<
          string | null
        >`nullif(concat_ws(' ', ${users.firstName}, ${users.lastName}), '')`,
        usageCount: count(accidents.sourceId),
      })
      .from(sources)
      .leftJoin(users, eq(sources.addedBy, users.userId))
      .leftJoin(accidents, eq(sources.sourceId, accidents.sourceId))
      .groupBy(sources.sourceId, users.firstName, users.lastName),
  ]);
  const byId = new Map(details.map(row => [row.sourceId, row]));
  return sourceList.map(source => ({
    ...source,
    addedByName: byId.get(source.sourceId)?.addedByName ?? null,
    usageCount: byId.get(source.sourceId)?.usageCount ?? 0,
  }));
}

const HISTORY_DAYS = 30;

export type CrawlDay = {
  day: string;
  runs: number;
  failures: number;
};

export async function getCrawlHistory(now: string): Promise<CrawlDay[]> {
  const end = new Date(now);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (HISTORY_DAYS - 1));
  start.setUTCHours(0, 0, 0, 0);

  // Keep Home available while the history migration is rolling out.
  const availability = await db.execute<{ available: boolean }>(
    sql`select to_regclass('public.source_crawl_runs') is not null as available`,
  );
  const day = sql<string>`to_char(${sourceCrawlRuns.finishedAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  const rows = availability.rows[0]?.available
    ? await db
        .select({
          day,
          runs: count(),
          failures:
            sql<number>`count(*) filter (where not ${sourceCrawlRuns.succeeded})`.mapWith(
              Number,
            ),
        })
        .from(sourceCrawlRuns)
        .where(
          and(
            gte(sourceCrawlRuns.finishedAt, start.toISOString()),
            lte(sourceCrawlRuns.finishedAt, now),
          ),
        )
        .groupBy(day)
    : [];

  const byDay = new Map(rows.map(row => [row.day, row]));
  return Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    return byDay.get(key) ?? { day: key, runs: 0, failures: 0 };
  });
}

export function summarizeCrawlActivity(
  sourceList: Awaited<ReturnType<typeof getSources>>,
  now: number,
  history: CrawlDay[],
) {
  const active = sourceList.filter(source => source.isActive);
  const needsAttention = active.flatMap(source => {
    const health = getCrawlHealth(source, now);
    return health.status === "healthy"
      ? []
      : [{ id: source.sourceId, name: source.name, ...health }];
  });
  const latest = sourceList.reduce<string | null>((latestSoFar, source) => {
    const attempt = source.lastCrawledAt;
    return attempt && (!latestSoFar || attempt > latestSoFar)
      ? attempt
      : latestSoFar;
  }, null);

  return {
    active: active.length,
    paused: sourceList.length - active.length,
    latest,
    needsAttention,
    history,
  };
}

export type CrawlSummary = ReturnType<typeof summarizeCrawlActivity>;
