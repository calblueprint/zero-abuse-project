import "server-only";
import type {
  IncidentDetail,
  IncidentRef,
  PatternRef,
  SourceDocument,
} from "@/lib/library/incidents";
import type { ItemLocation } from "@/lib/library/locations";
import type { PatternPriority } from "@/lib/library/pattern-filters";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { accidents, itemSources, patterns, sources, users } from "@/db/schema";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import {
  credibilityFromTier,
  formatIncidentLocation,
  formatIncidentType,
} from "@/lib/library/incidents";
import { toIsoTimestamp } from "@/lib/utils";
import { getItemLocations } from "./library";
import { notArchived } from "./patterns";

const iso = (value: string | null) => toIsoTimestamp(value);

async function getLocations(itemIds: string[]) {
  const byItem = new Map<string, ItemLocation[]>();
  for (const location of await getItemLocations(itemIds)) {
    byItem.set(location.itemId, [
      ...(byItem.get(location.itemId) ?? []),
      location,
    ]);
  }
  return byItem;
}

// Non-archived patterns that contain any of these incidents.
async function getPatternsContaining(itemIds: string[]) {
  if (!itemIds.length) return [];

  const rows = await db
    .select({
      id: patterns.patternId,
      title: patterns.title,
      priority: patterns.priority,
      itemIds: patterns.itemIds,
      emergedAt: patterns.emergedAt,
      updatedAt: patterns.updatedAt,
    })
    .from(patterns)
    .where(
      and(
        sql`${patterns.itemIds} && array[${sql.join(
          itemIds.map(id => sql`${id}`),
          sql`, `,
        )}]::uuid[]`,
        notArchived,
      ),
    )
    .orderBy(asc(patterns.title));

  return rows.map(row => ({
    itemIds: row.itemIds ?? [],
    ref: {
      id: row.id,
      title: row.title,
      priority: (row.priority ?? "Unassessed") as PatternPriority,
      incidentCount: row.itemIds?.length ?? 0,
      emergedAt: iso(row.emergedAt),
      updatedAt: iso(row.updatedAt),
    } satisfies PatternRef,
  }));
}

async function getSourceDocuments(itemIds: string[]) {
  const byItem = new Map<string, SourceDocument[]>();
  if (!itemIds.length) return byItem;

  const rows = await db
    .select({
      id: itemSources.id,
      itemId: itemSources.itemId,
      url: itemSources.url,
      title: itemSources.title,
      description: itemSources.description,
      docType: itemSources.docType,
      format: itemSources.format,
      publishedAt: itemSources.publishedAt,
      addedAt: itemSources.addedAt,
      addedByFirst: users.firstName,
      addedByLast: users.lastName,
      publisher: sources.name,
      siteType: sources.type,
      tier: sources.tier,
    })
    .from(itemSources)
    .leftJoin(sources, eq(itemSources.sourceId, sources.sourceId))
    .leftJoin(users, eq(itemSources.addedBy, users.userId))
    .where(inArray(itemSources.itemId, itemIds))
    .orderBy(asc(sources.tier), asc(itemSources.addedAt));

  for (const row of rows) {
    const document: SourceDocument = {
      id: row.id,
      itemId: row.itemId,
      url: row.url,
      title: row.title,
      description: row.description,
      docType: row.docType ?? row.siteType,
      format: row.format,
      publishedAt: iso(row.publishedAt),
      addedAt: iso(row.addedAt) ?? row.addedAt,
      addedBy:
        row.addedByFirst === null
          ? null
          : `${row.addedByFirst} ${row.addedByLast ?? ""}`.trim(),
      publisher: row.publisher,
      credibility: credibilityFromTier(row.tier),
    };
    byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), document]);
  }
  return byItem;
}

// Everything the incident pages and panels show, for a set of incidents.
export async function getIncidentDetails(
  itemIds: string[],
): Promise<IncidentDetail[]> {
  if (!itemIds.length) return [];

  const [rows, locations, documents, containing] = await Promise.all([
    db
      .select({
        id: accidents.itemId,
        title: accidents.title,
        summary: accidents.tldr,
        intelType: accidents.intelType,
        platform: accidents.platform,
        publishedAt: accidents.publishedAt,
        editedAt: accidents.editedAt,
        addedAt: accidents.addedAt,
      })
      .from(accidents)
      .where(inArray(accidents.itemId, itemIds)),
    getLocations(itemIds),
    getSourceDocuments(itemIds),
    getPatternsContaining(itemIds),
  ]);

  return rows.map(row => {
    const placed = locations.get(row.id) ?? [];
    return {
      id: row.id,
      title: row.title?.trim() || "Untitled incident",
      summary: row.summary ?? "",
      type: formatIncidentType(row.intelType),
      typeValue: parseClassificationLabels(row.intelType)[0] ?? null,
      location: formatIncidentLocation(placed),
      locations: placed,
      platforms: parseClassificationLabels(row.platform),
      publishedAt: iso(row.publishedAt),
      editedAt: iso(row.editedAt),
      updatedAt: iso(row.editedAt ?? row.addedAt),
      sources: documents.get(row.id) ?? [],
      patterns: containing
        .filter(pattern => pattern.itemIds.includes(row.id))
        .map(pattern => pattern.ref),
    };
  });
}

// Other incidents that cite the same documents, keyed by URL.
export async function getEvidenceUses(
  urls: string[],
): Promise<Record<string, IncidentRef[]>> {
  if (!urls.length) return {};

  const rows = await db
    .selectDistinct({
      url: itemSources.url,
      id: accidents.itemId,
      title: accidents.title,
      intelType: accidents.intelType,
      publishedAt: accidents.publishedAt,
    })
    .from(itemSources)
    .innerJoin(accidents, eq(itemSources.itemId, accidents.itemId))
    .where(inArray(itemSources.url, urls));

  const locations = await getLocations([...new Set(rows.map(row => row.id))]);
  const uses: Record<string, IncidentRef[]> = {};
  for (const row of rows) {
    (uses[row.url] ??= []).push({
      id: row.id,
      title: row.title?.trim() || "Untitled incident",
      type: formatIncidentType(row.intelType),
      location: formatIncidentLocation(locations.get(row.id) ?? []),
      publishedAt: iso(row.publishedAt),
    });
  }
  return uses;
}
