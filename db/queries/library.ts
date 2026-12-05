import "server-only";
import type { IntelligenceFilters } from "@/lib/library/filters";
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
  lt,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { accidents, itemLocations, sources } from "@/db/schema";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import INTELLIGENCE_TAXONOMY from "@/lib/library/taxonomy";

export type Accident = {
  itemId: string;
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  publishedAt: string | null;
  updatedAt: string | null;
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
  publishedAt: accidents.publishedAt,
  updatedAt: sql<
    string | null
  >`coalesce(${accidents.editedAt}, ${accidents.addedAt}, ${accidents.publishedAt})`,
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

export const getAccidents = async (
  filters: IntelligenceFilters,
): Promise<Accident[]> => {
  const searchPattern = `%${filters.search.replace(/[\\%_]/g, "\\$&")}%`;
  const conditions = [
    filters.search
      ? or(
          ...[
            accidents.title,
            accidents.tldr,
            sources.name,
            accidents.exploitationType,
            accidents.platform,
            accidents.technology,
            accidents.affectedPopulation,
            accidents.offenderTactic,
            accidents.geography,
            accidents.intelType,
            accidents.zapRelevance,
          ].map(column => ilike(column, searchPattern)),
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

export async function getAccidentSourceUrl(
  itemId: string,
): Promise<string | null> {
  const [item] = await db
    .select({ sourceUrl: accidents.sourceUrl })
    .from(accidents)
    .where(eq(accidents.itemId, itemId))
    .limit(1);

  return item?.sourceUrl ?? null;
}

const getLibraryFilterOptions = async (): Promise<LibraryFilterOptions> => {
  const locationValues = await db.execute<{ value: string }>(sql`
      SELECT DISTINCT value FROM ${itemLocations}, LATERAL unnest(
        ARRAY[${itemLocations.countryCode}, ${itemLocations.rawExtracted}->>'country', ${itemLocations.stateCode},
          ${itemLocations.countyName}, ${itemLocations.city}] || ${itemLocations.regions}
      ) AS locations(value) WHERE value IS NOT NULL AND value <> '' ORDER BY value
    `);
  const legacyGeographies = await db
    .selectDistinct({ value: accidents.geography })
    .from(accidents)
    .where(
      and(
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
    .from(accidents);
  const zapRelevances = [
    ...new Set(
      relevanceRows.flatMap(row => parseClassificationLabels(row.value)),
    ),
  ].sort();
  const sourceRows = await db
    .selectDistinct({ sourceId: sources.sourceId, name: sources.name })
    .from(sources)
    .innerJoin(accidents, eq(sources.sourceId, accidents.sourceId))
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
