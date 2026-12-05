import type { SearchParams } from "@/lib/validation/search-params";
import AppShell, { Card } from "@/components/AppShell";
import ResearchLibraryView from "@/components/research-library/ResearchLibraryView";
import { getIntelligenceLibraryItems } from "@/db/queries/intelligence-library";
import { requireApprovedUser } from "@/lib/auth/access";
import { getEmergingPatterns } from "@/lib/intelligence-library/emerging-patterns";
import { parseIntelligenceFilters } from "@/lib/intelligence-library/filters";
import { toIncidentRow, toPatternRow } from "@/lib/research-library/rows";

export const metadata = { title: "Research library" };

export default async function ResearchLibraryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireApprovedUser();
  const params = await searchParams;
  const [patterns, items] = await Promise.all([
    getEmergingPatterns(),
    // No filters yet (Figma "3.2 library filters"): load everything.
    getIntelligenceLibraryItems(parseIntelligenceFilters({})),
  ]);
  const now = new Date();

  const view = (
    <ResearchLibraryView
      patterns={patterns.map(pattern => toPatternRow(pattern, now))}
      incidents={items.map(item => toIncidentRow(item, now))}
      initialView={params.view === "incidents" ? "incidents" : "patterns"}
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
