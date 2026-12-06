import { getSourcesWithDetails } from "@/db/queries/sources";
import { requireAdmin } from "@/lib/auth/access";
import SourcesView from "./SourcesView";

export const metadata = { title: "Sources" };

export default async function AdminSourcesPage() {
  await requireAdmin();

  return (
    <SourcesView
      isAdmin
      sources={await getSourcesWithDetails()}
      now={new Date().toISOString()}
    />
  );
}
