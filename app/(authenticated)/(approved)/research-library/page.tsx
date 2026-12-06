import type { SearchParams } from "@/lib/validation/search-params";
import { redirect } from "next/navigation";

export default async function ResearchLibraryRedirect({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (entry !== undefined) params.append(key, entry);
    }
  }
  redirect(params.size ? `/library?${params}` : "/library");
}
