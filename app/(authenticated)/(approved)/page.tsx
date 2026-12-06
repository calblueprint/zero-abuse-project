import type { SearchParams } from "@/lib/validation/search-params";
import { summarizeCrawlActivity } from "@/components/home/crawl-activity";
import HomeView from "@/components/home/HomeView";
import { getCrawlHistory } from "@/db/queries/crawl-history";
import { getAccidents } from "@/db/queries/library";
import { getEmergingPatterns } from "@/db/queries/patterns";
import { getPendingApprovalCount } from "@/db/queries/pending-approvals";
import { getRecentlyAccessedItems } from "@/db/queries/recently-accessed";
import { getSources } from "@/db/queries/sources";
import { requireApprovedUser } from "@/lib/auth/access";
import { parseIntelligenceFilters } from "@/lib/library/filters";
import { matchesPatternSearch } from "@/lib/library/pattern-filters";
import { getValues } from "@/lib/validation/search-params";
import { applySourceView, parseSourceView } from "./admin/sources/view";

export const metadata = { title: "Home" };

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireApprovedUser();
  const params = await searchParams;
  const query = getValues(params, "q")[0]?.slice(0, 200) ?? "";
  const today = new Date().toISOString();
  const [sources, recent, patterns, accidents, pendingApprovals, history] =
    await Promise.all([
      getSources(),
      query ? [] : getRecentlyAccessedItems(),
      query ? getEmergingPatterns() : [],
      query ? getAccidents(parseIntelligenceFilters({ q: query })) : [],
      !query && user.isAdmin ? getPendingApprovalCount() : 0,
      query ? [] : getCrawlHistory(today),
    ]);

  return (
    <HomeView
      firstName={user.firstName}
      isAdmin={user.isAdmin}
      today={today}
      recent={recent}
      crawl={summarizeCrawlActivity(sources, Date.parse(today), history)}
      pendingApprovals={pendingApprovals}
      search={
        query
          ? {
              query,
              patterns: patterns
                .filter(pattern => matchesPatternSearch(pattern, query))
                .map(pattern => ({ id: pattern.id, title: pattern.title })),
              accidents: accidents.map(accident => ({
                id: accident.itemId,
                title: accident.title?.trim() || "Untitled accident",
              })),
              sources: applySourceView(
                sources,
                parseSourceView({ q: query }),
                Date.parse(today),
              ).rows.map(source => ({
                id: source.sourceId,
                title: source.name,
              })),
            }
          : null
      }
    />
  );
}
