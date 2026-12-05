import type { SearchParams } from "@/lib/validation/search-params";
import LibraryView from "@/components/library/LibraryView";
import { getAccidentsViewData } from "@/db/queries/library";
import { getEmergingPatterns } from "@/db/queries/patterns";
import { requireApprovedUser } from "@/lib/auth/access";
import { parseIntelligenceFilters } from "@/lib/library/filters";

export const metadata = { title: "Library" };

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireApprovedUser();
  const params = await searchParams;
  const filters = parseIntelligenceFilters(params);
  const [patterns, { items, options }] = await Promise.all([
    getEmergingPatterns(),
    getAccidentsViewData(filters),
  ]);

  return (
    <LibraryView
      initialPatterns={patterns}
      accidents={items}
      itemFilters={filters}
      itemFilterOptions={options}
      initialView={params.view === "items" ? "items" : "patterns"}
      firstName={user.firstName}
      lastName={user.lastName}
      email={user.email}
      isAdmin={user.isAdmin}
    />
  );
}
