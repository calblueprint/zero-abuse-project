import type { SearchParams } from "@/lib/validation/search-params";
import AccidentsView from "@/components/library/AccidentsView";
import { getAccidentsViewData } from "@/db/queries/library";
import { requireApprovedUser } from "@/lib/auth/access";
import { parseIntelligenceFilters } from "@/lib/library/filters";

export const metadata = { title: "Accidents" };

type AccidentsPageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function AccidentsPage({
  searchParams,
}: AccidentsPageProps) {
  await requireApprovedUser();
  const filters = parseIntelligenceFilters(await searchParams);
  const { items, options } = await getAccidentsViewData(filters);

  return <AccidentsView filters={filters} items={items} options={options} />;
}
