import type { SearchParams } from "@/lib/validation/search-params";
import { notFound } from "next/navigation";
import LibraryView from "@/components/library/LibraryView";
import { getAccidentsViewData } from "@/db/queries/library";
import { getEmergingPatterns } from "@/db/queries/patterns";
import { requireApprovedUser } from "@/lib/auth/access";
import { parseIntelligenceFilters } from "@/lib/library/filters";
import { toIsoTimestamp } from "@/lib/utils";
import { getValues } from "@/lib/validation/search-params";
import { isUuid } from "@/lib/validation/uuid";

export const metadata = { title: "Library" };

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireApprovedUser();
  const params = await searchParams;
  const filters = parseIntelligenceFilters(params);
  const openedPatternId = isUuid(params.pattern)
    ? params.pattern.toLowerCase()
    : undefined;
  const through =
    toIsoTimestamp(getValues(params, "through")[0] ?? null) ?? undefined;
  const since = through
    ? (toIsoTimestamp(getValues(params, "since")[0] ?? null) ?? undefined)
    : undefined;
  const [patterns, { items, options }] = await Promise.all([
    getEmergingPatterns({ id: openedPatternId, since, through }),
    getAccidentsViewData(filters),
  ]);
  if (openedPatternId && !patterns.length) notFound();

  return (
    <LibraryView
      key={`${openedPatternId ?? ""}:${filters.search}:${since ?? ""}:${through ?? ""}`}
      initialPatterns={patterns}
      newPatternsOnly={Boolean(through)}
      openedPatternId={openedPatternId}
      initialSearch={openedPatternId ? "" : filters.search}
      accidents={items}
      itemFilters={filters}
      itemFilterOptions={options}
      initialView={params.view === "items" ? "items" : "patterns"}
    />
  );
}
