import "server-only";
import type { IntelligenceFilters } from "@/lib/library/filters";
import type { ItemLocation } from "@/lib/library/locations";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { accidents, itemArticles, itemLocations, sources } from "@/db/schema";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import { incidentSearchFields } from "@/lib/library/incident-search";
import INTELLIGENCE_TAXONOMY from "@/lib/library/taxonomy";
import { incidentVisibility } from "./incident-access";

export type Accident = {
  itemId: string;
  sourceId: string;
  sourceName: string;
  sourceUrl: string | null;
  sourceCount: number;
  publishedAt: string | null;
  updatedAt: string | null;
  archivedAt: string | null;
  title: string | null;
  tldr: string | null;
  exploitationType: string | null;
  platform: string | null;
  technology: string | null;
  affectedPopulation: string | null;
  offenderTactic: string | null;
  geography: string | null;
  intelType: string | null;
  zapRelevance: string | null;
};

export const accidentSelection = {
  itemId: accidents.itemId,
  sourceId: accidents.sourceId,
  sourceName: sources.name,
  sourceUrl: accidents.sourceUrl,
  // Its own link plus every different link attached to it.
  sourceCount: sql<number>`(
    select count(distinct url)
    from unnest(array_append(${accidents.sourceUrls}, ${accidents.sourceUrl}::text)) as url
  )`.mapWith(Number),
  publishedAt: accidents.publishedAt,
  updatedAt: sql<
    string | null
  >`coalesce(${accidents.editedAt}, ${accidents.addedAt}, ${accidents.publishedAt})`,
  archivedAt: accidents.archivedAt,
  title: accidents.title,
  tldr: accidents.tldr,
  exploitationType: accidents.exploitationType,
  platform: accidents.platform,
  technology: accidents.technology,
  affectedPopulation: accidents.affectedPopulation,
  offenderTactic: accidents.offenderTactic,
  geography: accidents.geography,
  intelType: accidents.intelType,
  zapRelevance: accidents.zapRelevance,
};

export type LibraryFilterOptions = {
  exploitationTypes: string[];
  platforms: string[];
  technologies: string[];
  affectedPopulations: string[];
  offenderTactics: string[];
  geographies: string[];
  intelTypes: string[];
  zapRelevances: string[];
  sources: Array<{ sourceId: string; name: string }>;
};

const beginningOfFollowingUtcDay = (date: Date) => {
  const followingDay = new Date(date);
  followingDay.setUTCDate(followingDay.getUTCDate() + 1);
  return followingDay;
};

export async function getIncidentCount() {
  return db.$count(
    accidents,
    and(isNull(accidents.archivedAt), await incidentVisibility()),
  );
}

export const getAccidents = async (
  filters: IntelligenceFilters,
  { includeArchived = false }: { includeArchived?: boolean } = {},
): Promise<Accident[]> => {
  const searchPattern = `%${filters.search.replace(/[\\%_]/g, "\\$&")}%`;
  const conditions = [
    await incidentVisibility(),
    includeArchived ? undefined : isNull(accidents.archivedAt),
    filters.search
      ? or(
          ...incidentSearchFields.map(field =>
            ilike(accidentSelection[field], searchPattern),
          ),
        )
      : undefined,
    filters.hasInvalidSourceIds ? sql`false` : undefined,
    filters.geographies.length
      ? or(
          exists(
            db
              .select({ id: itemLocations.id })
              .from(itemLocations)
              .where(
                and(
                  eq(itemLocations.itemId, accidents.itemId),
                  or(
                    inArray(itemLocations.countryCode, filters.geographies),
                    inArray(
                      sql`${itemLocations.rawExtracted}->>'country'`,
                      filters.geographies,
                    ),
                    inArray(itemLocations.stateCode, filters.geographies),
                    inArray(itemLocations.countyName, filters.geographies),
                    inArray(itemLocations.city, filters.geographies),
                    sql`${itemLocations.regions} && ARRAY[${sql.join(
                      filters.geographies.map(value => sql`${value}`),
                      sql`, `,
                    )}]::text[]`,
                  ),
                ),
              ),
          ),
          and(
            notExists(
              db
                .select({ id: itemLocations.id })
                .from(itemLocations)
                .where(eq(itemLocations.itemId, accidents.itemId)),
            ),
            inArray(accidents.geography, filters.geographies),
          ),
        )
      : undefined,
    filters.sourceIds.length
      ? inArray(accidents.sourceId, filters.sourceIds)
      : undefined,
    filters.publishedFrom
      ? gte(accidents.publishedAt, filters.publishedFrom.toISOString())
      : undefined,
    filters.publishedTo
      ? lt(
          accidents.publishedAt,
          beginningOfFollowingUtcDay(filters.publishedTo).toISOString(),
        )
      : undefined,
  ];

  const items = await db
    .select(accidentSelection)
    .from(accidents)
    .innerJoin(sources, eq(accidents.sourceId, sources.sourceId))
    .where(and(...conditions))
    .orderBy(
      filters.sort === "Oldest"
        ? asc(accidents.publishedAt)
        : filters.sort === "Title"
          ? asc(accidents.title)
          : sql`${accidents.publishedAt} desc nulls last`,
      desc(accidents.itemId),
    );

  // Ingestion stores JSON arrays in these columns. Older rows store a single label.
  const classifications = [
    ["exploitationType", filters.exploitationTypes],
    ["platform", filters.platforms],
    ["technology", filters.technologies],
    ["affectedPopulation", filters.affectedPopulations],
    ["offenderTactic", filters.offenderTactics],
    ["intelType", filters.intelTypes],
    ["zapRelevance", filters.zapRelevances],
  ] as const;
  const selected = classifications.filter(([, values]) => values.length > 0);
  if (!selected.length) return items;

  return items.filter(item =>
    selected.every(([field, values]) =>
      parseClassificationLabels(item[field]).some(label =>
        values.includes(label),
      ),
    ),
  );
};

export async function getItemLocations(
  itemIds: string[],
): Promise<ItemLocation[]> {
  if (!itemIds.length) return [];
  return db
    .select({
      itemId: itemLocations.itemId,
      countryCode: itemLocations.countryCode,
      stateCode: itemLocations.stateCode,
      countyName: itemLocations.countyName,
      city: itemLocations.city,
      regions: itemLocations.regions,
      rawCountry: sql<string | null>`${itemLocations.rawExtracted}->>'country'`,
    })
    .from(itemLocations)
    .innerJoin(accidents, eq(itemLocations.itemId, accidents.itemId))
    .where(
      and(
        sql`${itemLocations.itemId} = any(${sql.param(itemIds)}::uuid[])`,
        await incidentVisibility(),
      ),
    );
}

// The incident's own source link, or with sourceId one attached to it.
export async function getAccidentSourceUrl(
  itemId: string,
  sourceId?: string,
): Promise<string | null> {
  const [item] = await db
    .select({
      sourceUrl: sourceId ? itemArticles.url : accidents.sourceUrl,
    })
    .from(accidents)
    .leftJoin(
      itemArticles,
      and(
        eq(itemArticles.itemId, accidents.itemId),
        eq(itemArticles.articleId, sourceId ?? itemId),
      ),
    )
    .where(and(eq(accidents.itemId, itemId), await incidentVisibility()))
    .limit(1);

  return item?.sourceUrl ?? null;
}

const getLibraryFilterOptions = async (): Promise<LibraryFilterOptions> => {
  const visible = await incidentVisibility();
  const locationValues = await db.execute<{ value: string }>(sql`
      SELECT DISTINCT value FROM ${itemLocations}
      INNER JOIN ${accidents} ON ${itemLocations.itemId} = ${accidents.itemId}, LATERAL unnest(
        ARRAY[${itemLocations.countryCode}, ${itemLocations.rawExtracted}->>'country', ${itemLocations.stateCode},
          ${itemLocations.countyName}, ${itemLocations.city}] || ${itemLocations.regions}
      ) AS locations(value) WHERE ${visible} AND value IS NOT NULL AND value <> '' ORDER BY value
    `);
  const legacyGeographies = await db
    .selectDistinct({ value: accidents.geography })
    .from(accidents)
    .where(
      and(
        visible,
        isNotNull(accidents.geography),
        ne(accidents.geography, ""),
        notExists(
          db
            .select({ id: itemLocations.id })
            .from(itemLocations)
            .where(eq(itemLocations.itemId, accidents.itemId)),
        ),
      ),
    );
  const geographies = [
    ...new Set([
      ...locationValues.rows.map(row => row.value),
      ...legacyGeographies
        .map(row => row.value)
        .filter((value): value is string => value !== null),
    ]),
  ].sort();
  const relevanceRows = await db
    .selectDistinct({ value: accidents.zapRelevance })
    .from(accidents)
    .where(visible);
  const zapRelevances = [
    ...new Set(
      relevanceRows.flatMap(row => parseClassificationLabels(row.value)),
    ),
  ].sort();
  const sourceRows = await db
    .selectDistinct({ sourceId: sources.sourceId, name: sources.name })
    .from(sources)
    .innerJoin(accidents, eq(sources.sourceId, accidents.sourceId))
    .where(visible)
    .orderBy(asc(sources.name));

  return {
    exploitationTypes: [...INTELLIGENCE_TAXONOMY.exploitationTypes],
    platforms: [...INTELLIGENCE_TAXONOMY.platforms],
    technologies: [...INTELLIGENCE_TAXONOMY.technologies],
    affectedPopulations: [...INTELLIGENCE_TAXONOMY.affectedPopulations],
    offenderTactics: [...INTELLIGENCE_TAXONOMY.offenderTactics],
    geographies,
    intelTypes: [...INTELLIGENCE_TAXONOMY.intelTypes],
    zapRelevances,
    sources: sourceRows,
  };
};

export async function getAccidentsViewData(filters: IntelligenceFilters) {
  const [items, options] = await Promise.all([
    getAccidents(filters),
    getLibraryFilterOptions(),
  ]);
  return { items, options };
}
