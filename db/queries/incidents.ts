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
import { accidents, itemArticles, patterns, sources } from "@/db/schema";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import {
  credibilityFromTier,
  formatIncidentLocation,
  formatIncidentType,
} from "@/lib/library/incidents";
import { toIsoTimestamp } from "@/lib/utils";
import { incidentVisibility, sharedIncident } from "./incident-access";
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

// Articles attached to an incident, oldest first. Ones still awaiting review
// or replaced by a newer version are not its sources.
const attachedStatuses = [
  "new_item",
  "source_updated",
  "duplicate_content",
  "matched",
] as const;

async function getAttachedSources(itemIds: string[]) {
  const rows = await db
    .select({
      id: itemArticles.articleId,
      itemId: itemArticles.itemId,
      url: itemArticles.url,
      title: itemArticles.title,
      publishedAt: itemArticles.publishedAt,
      addedAt: itemArticles.createdAt,
      // Sources added by hand keep no article text.
      removable: sql<boolean>`${itemArticles.articleText} = ''`,
      publisher: sources.name,
      siteType: sources.type,
      tier: sources.tier,
    })
    .from(itemArticles)
    .leftJoin(sources, eq(itemArticles.sourceId, sources.sourceId))
    .where(
      and(
        inArray(itemArticles.itemId, itemIds),
        inArray(itemArticles.matchStatus, attachedStatuses),
      ),
    )
    .orderBy(asc(itemArticles.createdAt));

  const byItem = new Map<string, SourceDocument[]>();
  for (const row of rows) {
    if (!row.itemId) continue;
    const uploaded = row.url.startsWith("upload:");
    // "Imported links" and "Uploaded documents" hold what has no publisher.
    const shared = row.siteType === "document";
    byItem.set(row.itemId, [
      ...(byItem.get(row.itemId) ?? []),
      {
        id: row.id,
        itemId: row.itemId,
        url: row.url,
        title: row.title?.trim() || null,
        docType: shared ? null : row.siteType,
        format: uploaded || /\.pdf$/i.test(row.url) ? "pdf" : "web",
        publishedAt: iso(row.publishedAt),
        addedAt: iso(row.addedAt),
        publisher: shared ? null : row.publisher,
        credibility: shared ? null : credibilityFromTier(row.tier),
        uploaded,
        removable: row.removable,
      },
    ]);
  }
  return byItem;
}

// Everything the incident pages and panels show, for a set of incidents.
export async function getIncidentDetails(
  itemIds: string[],
): Promise<IncidentDetail[]> {
  if (!itemIds.length) return [];

  const visible = await incidentVisibility();
  const [rows, locations, containing, attached] = await Promise.all([
    db
      .select({
        id: accidents.itemId,
        title: accidents.title,
        summary: accidents.tldr,
        intelType: accidents.intelType,
        platform: accidents.platform,
        publishedAt: accidents.publishedAt,
        editedAt: accidents.editedAt,
        archivedAt: accidents.archivedAt,
        adminOnly: sql<boolean>`not (${sharedIncident})`,
        addedAt: accidents.addedAt,
        sourceUrl: accidents.sourceUrl,
        publisher: sources.name,
        siteType: sources.type,
        tier: sources.tier,
      })
      .from(accidents)
      .leftJoin(sources, eq(accidents.sourceId, sources.sourceId))
      .where(and(inArray(accidents.itemId, itemIds), visible)),
    getLocations(itemIds),
    getPatternsContaining(itemIds),
    getAttachedSources(itemIds),
  ]);

  return rows.map(row => {
    const placed = locations.get(row.id) ?? [];
    // The incident's own source comes first; an attached copy of it is left out.
    const others = (attached.get(row.id) ?? []).filter(
      (source, index, all) =>
        source.url !== row.sourceUrl &&
        all.findIndex(other => other.url === source.url) === index,
    );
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
      archived: row.archivedAt !== null,
      adminOnly: row.adminOnly,
      editedAt: iso(row.editedAt),
      updatedAt: iso(row.editedAt ?? row.addedAt),
      sources: [
        ...(row.sourceUrl
          ? [
              {
                id: row.id,
                itemId: row.id,
                url: row.sourceUrl,
                title: row.title?.trim() || null,
                docType: row.siteType,
                format: /\.pdf$/i.test(row.sourceUrl) ? "pdf" : "web",
                publishedAt: iso(row.publishedAt),
                addedAt: iso(row.addedAt),
                publisher: row.publisher,
                credibility: credibilityFromTier(row.tier),
                uploaded: false,
                removable: false,
              } satisfies SourceDocument,
            ]
          : []),
        ...others,
      ],
      patterns: row.adminOnly
        ? []
        : containing
            .filter(pattern => pattern.itemIds.includes(row.id))
            .map(pattern => pattern.ref),
    };
  });
}

// Incidents that cite the same source, keyed by URL.
export async function getEvidenceUses(
  urls: string[],
): Promise<Record<string, IncidentRef[]>> {
  if (!urls.length) return {};

  const rows = await db
    .select({
      url: accidents.sourceUrl,
      id: accidents.itemId,
      title: accidents.title,
      intelType: accidents.intelType,
      publishedAt: accidents.publishedAt,
    })
    .from(accidents)
    .where(and(inArray(accidents.sourceUrl, urls), await incidentVisibility()));

  // Incidents that carry the link as an attached source.
  rows.push(
    ...(await db
      .select({
        url: itemArticles.url,
        id: accidents.itemId,
        title: accidents.title,
        intelType: accidents.intelType,
        publishedAt: accidents.publishedAt,
      })
      .from(itemArticles)
      .innerJoin(accidents, eq(itemArticles.itemId, accidents.itemId))
      .where(
        and(
          inArray(itemArticles.url, urls),
          inArray(itemArticles.matchStatus, attachedStatuses),
          await incidentVisibility(),
        ),
      )),
  );

  const locations = await getLocations([...new Set(rows.map(row => row.id))]);
  const uses: Record<string, IncidentRef[]> = {};
  for (const row of rows) {
    if (!row.url || uses[row.url]?.some(use => use.id === row.id)) continue;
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
