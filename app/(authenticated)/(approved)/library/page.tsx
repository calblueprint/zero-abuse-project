import type { ItemLocation } from "@/lib/library/locations";
import type { SearchParams } from "@/lib/validation/search-params";
import { redirect } from "next/navigation";
import DocumentUpload from "@/components/library/DocumentUpload";
import LibraryView from "@/components/library/LibraryView";
import {
  getAccidents,
  getIncidentCount,
  getItemLocations,
} from "@/db/queries/library";
import {
  getActivePatternCount,
  getEmergingPatterns,
} from "@/db/queries/patterns";
import { getSavedGroups } from "@/db/queries/saved-groups";
import { requireApprovedUser } from "@/lib/auth/access";
import { parseFilters, parseIntelligenceFilters } from "@/lib/library/filters";
import { documentUploadsEnabled } from "@/lib/library/process-document";
import { toIncidentRow, toPatternRow } from "@/lib/library/rows";
import { toIsoTimestamp } from "@/lib/utils";
import { getValues } from "@/lib/validation/search-params";
import { isUuid } from "@/lib/validation/uuid";

export const metadata = { title: "Research library" };

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireApprovedUser();
  const params = await searchParams;
  // Patterns used to open here; keep old links working.
  if (isUuid(params.pattern)) {
    redirect(`/patterns/${params.pattern.toLowerCase()}`);
  }
  const view =
    params.view === "items" || params.view === "incidents"
      ? "incidents"
      : "patterns";
  const filters = parseIntelligenceFilters(params);
  const unviewed = getValues(params, "unviewed")[0] === "1";
  const now = new Date();
  const through = unviewed
    ? now.toISOString()
    : (toIsoTimestamp(getValues(params, "through")[0] ?? null) ?? undefined);
  const since =
    !unviewed && through
      ? (toIsoTimestamp(getValues(params, "since")[0] ?? null) ?? undefined)
      : undefined;
  const libraryTotals = Promise.all([
    getActivePatternCount(),
    getIncidentCount(),
  ]).then(([patterns, incidents]) => ({ patterns, incidents }));

  if (view === "incidents") {
    const [items, groups, totals] = await Promise.all([
      getAccidents({ ...filters, search: "" }, { includeArchived: true }),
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
      <LibraryView
        key={JSON.stringify(params)}
        view={view}
        totals={totals}
        documentUpload={
          user.isAdmin && documentUploadsEnabled() ? <DocumentUpload /> : null
        }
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
    getEmergingPatterns({
      since,
      through,
      unviewedFor: unviewed ? user.userId : undefined,
    }),
    libraryTotals,
  ]);

  return (
    <LibraryView
      key={JSON.stringify(params)}
      view={view}
      totals={totals}
      rows={patterns.map(pattern => toPatternRow(pattern, now))}
      newPatternsOnly={Boolean(through)}
      initialSearch={filters.search}
      initialSort={filters.sort}
      initialFilters={parseFilters(params, view)}
      now={now.toISOString()}
    />
  );
}
