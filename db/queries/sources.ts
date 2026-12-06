import "server-only";
import type { SourceRecord } from "@/app/(authenticated)/(approved)/admin/sources/view";
import { and, asc, count, gte, lte, sql } from "drizzle-orm";
import { getCrawlHealth } from "@/app/(authenticated)/(approved)/admin/sources/view";
import { db } from "@/db";
import { accidents, sourceCrawlRuns, sources, users } from "@/db/schema";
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
      addedByName: sql<
        string | null
      >`nullif(concat_ws(' ', ${users.firstName}, ${users.lastName}), '')`,
      usageCount:
        sql<number>`(select count(*) from ${accidents} where ${accidents.sourceId} = ${sources.sourceId})`.mapWith(
          Number,
        ),
    })
    .from(sources)
    .leftJoin(users, sql`${sources.addedBy} = ${users.userId}`)
    .orderBy(asc(sources.name));

  return rows.map(source => ({
    ...source,
    lastCrawledAt: toIsoTimestamp(source.lastCrawledAt),
    addedAt: toIsoTimestamp(source.addedAt),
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
  sourceList: SourceRecord[],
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
