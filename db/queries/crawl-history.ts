import "server-only";
import { and, count, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { sourceCrawlRuns } from "@/db/schema";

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
