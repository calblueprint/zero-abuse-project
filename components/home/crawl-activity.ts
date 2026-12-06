import type { SourceRecord } from "@/app/(authenticated)/(approved)/admin/sources/view";
import type { CrawlDay } from "@/db/queries/crawl-history";
import { getCrawlHealth } from "@/app/(authenticated)/(approved)/admin/sources/view";

export function summarizeCrawlActivity(
  sources: SourceRecord[],
  now: number,
  history: CrawlDay[],
) {
  const active = sources.filter(source => source.isActive);
  const needsAttention = active.flatMap(source => {
    const health = getCrawlHealth(source, now);
    return health.status === "healthy"
      ? []
      : [{ id: source.sourceId, name: source.name, ...health }];
  });
  const latest = sources.reduce<string | null>((latestSoFar, source) => {
    const attempt = source.lastCrawledAt;
    return attempt && (!latestSoFar || attempt > latestSoFar)
      ? attempt
      : latestSoFar;
  }, null);

  return {
    active: active.length,
    paused: sources.length - active.length,
    latest,
    needsAttention,
    history,
  };
}

export type CrawlSummary = ReturnType<typeof summarizeCrawlActivity>;
