import { cache } from "react";
import { notFound } from "next/navigation";
import AccidentView from "@/components/accident/AccidentView";
import { getEvidenceUses, getIncidentDetails } from "@/db/queries/incidents";
import { requireApprovedUser } from "@/lib/auth/access";
import { isUuid } from "@/lib/validation/uuid";

const loadIncident = cache(async (itemId: string) => {
  await requireApprovedUser();
  if (!isUuid(itemId)) return null;
  const [incident] = await getIncidentDetails([itemId.toLowerCase()]);
  return incident ?? null;
});

type ItemPageProps = { params: Promise<{ itemId: string }> };

export async function generateMetadata({ params }: ItemPageProps) {
  const incident = await loadIncident((await params).itemId);
  return { title: incident?.title || "Incident" };
}

export default async function AccidentPage({ params }: ItemPageProps) {
  const user = await requireApprovedUser();
  const incident = await loadIncident((await params).itemId);
  if (!incident) notFound();

  const evidenceUses = await getEvidenceUses(
    incident.sources.flatMap(source =>
      source.url && !source.filename ? [source.url] : [],
    ),
  );

  return (
    <AccidentView
      key={incident.id}
      evidenceUses={evidenceUses}
      incident={incident}
      isAdmin={user.isAdmin}
      now={new Date().toISOString()}
    />
  );
}
