import { cache } from "react";
import { notFound } from "next/navigation";
import PatternView from "@/components/research/PatternView";
import { getEvidenceUses, getIncidentDetails } from "@/db/queries/incidents";
import { getPattern } from "@/db/queries/patterns";
import { getRecentVisits } from "@/db/queries/recently-accessed";
import { requireApprovedUser } from "@/lib/auth/access";
import { isUuid } from "@/lib/validation/uuid";

const loadPattern = cache(async (patternId: string) => {
  await requireApprovedUser();
  return isUuid(patternId) ? getPattern(patternId.toLowerCase()) : null;
});

type PatternPageProps = { params: Promise<{ patternId: string }> };

export async function generateMetadata({ params }: PatternPageProps) {
  const pattern = await loadPattern((await params).patternId);
  return { title: pattern?.title.trim() || "Pattern" };
}

export default async function PatternPage({ params }: PatternPageProps) {
  const user = await requireApprovedUser();
  const pattern = await loadPattern((await params).patternId);
  if (!pattern) notFound();

  const [incidents, visits] = await Promise.all([
    getIncidentDetails(pattern.itemIds),
    getRecentVisits(),
  ]);
  const evidenceUses = await getEvidenceUses([
    ...new Set(
      incidents.flatMap(incident =>
        incident.sources.flatMap(source =>
          source.url && !source.filename ? [source.url] : [],
        ),
      ),
    ),
  ]);
  // Newest first; undated incidents last.
  incidents.sort((a, b) =>
    (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""),
  );

  return (
    <PatternView
      key={pattern.id}
      evidenceUses={evidenceUses}
      incidents={incidents}
      isAdmin={user.isAdmin}
      now={new Date().toISOString()}
      openedIds={visits
        .filter(visit => visit.kind === "accident")
        .map(visit => visit.id)}
      pattern={pattern}
    />
  );
}
