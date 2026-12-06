import type { ItemLocation } from "@/lib/research-library/locations";
import type { SearchParams } from "@/lib/validation/search-params";
import AppShell, { Card } from "@/components/AppShell";
import ResearchLibraryView from "@/components/research-library/ResearchLibraryView";
import { getAccidents } from "@/db/queries/library";
import { getEmergingPatterns } from "@/db/queries/patterns";
import { getItemLocations } from "@/db/queries/research-library";
import { requireApprovedUser } from "@/lib/auth/access";
import { parseIntelligenceFilters } from "@/lib/library/filters";
import { parseFilters } from "@/lib/research-library/filters";
import { toIncidentRow, toPatternRow } from "@/lib/research-library/rows";

export const metadata = { title: "Research library" };

export default async function ResearchLibraryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireApprovedUser();
  const params = await searchParams;
  // Everything is loaded and filtered in the page, which also gives the
  // filter panel its counts.
  const [patterns, items, locations] = await Promise.all([
    getEmergingPatterns(),
    getAccidents(parseIntelligenceFilters({})),
    getItemLocations(),
  ]);
  const now = new Date();
  const locationsByItem = new Map<string, ItemLocation[]>();
  for (const location of locations) {
    locationsByItem.set(location.itemId, [
      ...(locationsByItem.get(location.itemId) ?? []),
      location,
    ]);
  }
  const initialView = params.view === "incidents" ? "incidents" : "patterns";

  const view = (
    <ResearchLibraryView
      patterns={patterns.map(pattern => toPatternRow(pattern, now))}
      incidents={items.map(item =>
        toIncidentRow(item, now, locationsByItem.get(item.itemId)),
      )}
      // TODO(backend): Load the user's saved items, groups and the archive
      // once there are tables for them; until then they live in the page.
      initialGroups={[]}
      initialView={initialView}
      initialFilters={parseFilters(params, initialView)}
      now={now.toISOString()}
    />
  );

  // TODO(app shell): When the new sidebar shell wraps every page from
  // app/(authenticated)/(approved)/layout.tsx, delete the AppShell and Card
  // below and `return view;` — ResearchLibraryView has no shell dependencies.
  return (
    <AppShell
      firstName={user.firstName}
      lastName={user.lastName}
      email={user.email}
      isAdmin={user.isAdmin}
    >
      <Card aria-label="Research library">{view}</Card>
    </AppShell>
  );
}
