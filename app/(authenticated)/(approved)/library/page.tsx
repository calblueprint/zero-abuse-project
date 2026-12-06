import type { ItemLocation } from "@/lib/research-library/locations";
import type { SearchParams } from "@/lib/validation/search-params";
import { notFound } from "next/navigation";
import ResearchLibraryView from "@/components/research-library/ResearchLibraryView";
import { getAccidents, getIncidentCount } from "@/db/queries/library";
import {
  getActivePatternCount,
  getEmergingPatterns,
} from "@/db/queries/patterns";
import { getItemLocations } from "@/db/queries/research-library";
import { getSavedGroups } from "@/db/queries/saved-groups";
import { requireApprovedUser } from "@/lib/auth/access";
import { parseIntelligenceFilters } from "@/lib/library/filters";
import { parseFilters } from "@/lib/research-library/filters";
import { toIncidentRow, toPatternRow } from "@/lib/research-library/rows";
import { toIsoTimestamp } from "@/lib/utils";
import { getValues } from "@/lib/validation/search-params";
import { isUuid } from "@/lib/validation/uuid";

export const metadata = { title: "Research library" };

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireApprovedUser();
  const params = await searchParams;
  const openedPatternId = isUuid(params.pattern)
    ? params.pattern.toLowerCase()
    : undefined;
  const view =
    !openedPatternId && (params.view === "items" || params.view === "incidents")
      ? "incidents"
      : "patterns";
  const filters = parseIntelligenceFilters(params);
  const through =
    toIsoTimestamp(getValues(params, "through")[0] ?? null) ?? undefined;
  const since = through
    ? (toIsoTimestamp(getValues(params, "since")[0] ?? null) ?? undefined)
    : undefined;
  const now = new Date();
  const libraryTotals = Promise.all([
    getActivePatternCount(),
    getIncidentCount(),
  ]).then(([patterns, incidents]) => ({ patterns, incidents }));

  if (view === "incidents") {
    const [items, groups, totals] = await Promise.all([
      getAccidents({ ...filters, search: "" }),
      getSavedGroups(),
      libraryTotals,
    ]);
    const savedIds = new Set(groups.flatMap(group => group.item?.id ?? []));
    const locationsByItem = new Map<string, ItemLocation[]>();
    for (const location of await getItemLocations(
      items.map(item => item.itemId),
    )) {
      const locations = locationsByItem.get(location.itemId);
      if (locations) locations.push(location);
      else locationsByItem.set(location.itemId, [location]);
    }

    return (
      <ResearchLibraryView
        key={JSON.stringify(params)}
        view={view}
        totals={totals}
        rows={items.map(item =>
          toIncidentRow(
            item,
            now,
            locationsByItem.get(item.itemId),
            savedIds.has(item.itemId),
          ),
        )}
        initialSearch={filters.search}
        initialSort={filters.sort}
        initialFilters={parseFilters(params, view)}
        now={now.toISOString()}
      />
    );
  }

  const [patterns, totals] = await Promise.all([
    getEmergingPatterns({ id: openedPatternId, since, through }),
    libraryTotals,
  ]);
  const openedPattern = openedPatternId ? patterns[0] : undefined;
  if (openedPatternId && !openedPattern) notFound();

  return (
    <ResearchLibraryView
      key={JSON.stringify(params)}
      view={view}
      totals={totals}
      rows={patterns.map(pattern => toPatternRow(pattern, now))}
      openedPattern={openedPattern}
      newPatternsOnly={Boolean(through)}
      initialSearch={filters.search}
      initialSort={filters.sort}
      initialFilters={parseFilters(params, view)}
      now={now.toISOString()}
    />
  );
}
