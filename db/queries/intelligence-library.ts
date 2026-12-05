import "server-only";
import type { IntelligenceFilters } from "@/lib/intelligence-library/filters";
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
import { itelItems, itemLocations, sources } from "@/db/schema";
import { parseClassificationLabels } from "@/lib/intelligence-library/format-intel-type";
import INTELLIGENCE_TAXONOMY from "@/lib/intelligence-library/taxonomy";

export type IntelligenceLibraryItem = {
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

export const intelligenceLibraryItemSelection = {
  itemId: itelItems.itemId,
  sourceId: itelItems.sourceId,
  sourceName: sources.name,
  sourceUrl: itelItems.sourceUrl,
  publishedAt: itelItems.publishedAt,
  updatedAt: sql<
    string | null
  >`coalesce(${itelItems.editedAt}, ${itelItems.addedAt}, ${itelItems.publishedAt})`,
  title: itelItems.title,
  tldr: itelItems.tldr,
  exploitationType: itelItems.exploitationType,
  platform: itelItems.platform,
  technology: itelItems.technology,
  affectedPopulation: itelItems.affectedPopulation,
  offenderTactic: itelItems.offenderTactic,
  geography: itelItems.geography,
  intelType: itelItems.intelType,
  zapRelevance: itelItems.zapRelevance,
};

export type IntelligenceLibraryFilterOptions = {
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

export const getIntelligenceLibraryItems = async (
  filters: IntelligenceFilters,
): Promise<IntelligenceLibraryItem[]> => {
  const searchPattern = `%${filters.search.replace(/[\\%_]/g, "\\$&")}%`;
  const conditions = [
    filters.search
      ? or(
          ...[
            itelItems.title,
            itelItems.tldr,
            sources.name,
            itelItems.exploitationType,
            itelItems.platform,
            itelItems.technology,
            itelItems.affectedPopulation,
            itelItems.offenderTactic,
            itelItems.geography,
            itelItems.intelType,
            itelItems.zapRelevance,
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
                  eq(itemLocations.itemId, itelItems.itemId),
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
                .where(eq(itemLocations.itemId, itelItems.itemId)),
            ),
            inArray(itelItems.geography, filters.geographies),
          ),
        )
      : undefined,
    filters.sourceIds.length
      ? inArray(itelItems.sourceId, filters.sourceIds)
      : undefined,
    filters.publishedFrom
      ? gte(itelItems.publishedAt, filters.publishedFrom.toISOString())
      : undefined,
    filters.publishedTo
      ? lt(
          itelItems.publishedAt,
          beginningOfFollowingUtcDay(filters.publishedTo).toISOString(),
        )
      : undefined,
  ];

  const items = await db
    .select(intelligenceLibraryItemSelection)
    .from(itelItems)
    .innerJoin(sources, eq(itelItems.sourceId, sources.sourceId))
    .where(and(...conditions))
    .orderBy(
      filters.sort === "Oldest"
        ? asc(itelItems.publishedAt)
        : filters.sort === "Title"
          ? asc(itelItems.title)
          : sql`${itelItems.publishedAt} desc nulls last`,
      desc(itelItems.itemId),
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

export async function getIntelligenceItemSourceUrl(
  itemId: string,
): Promise<string | null> {
  const [item] = await db
    .select({ sourceUrl: itelItems.sourceUrl })
    .from(itelItems)
    .where(eq(itelItems.itemId, itemId))
    .limit(1);

  return item?.sourceUrl ?? null;
}

const getIntelligenceLibraryFilterOptions =
  async (): Promise<IntelligenceLibraryFilterOptions> => {
    const locationValues = await db.execute<{ value: string }>(sql`
      SELECT DISTINCT value FROM ${itemLocations}, LATERAL unnest(
        ARRAY[${itemLocations.countryCode}, ${itemLocations.rawExtracted}->>'country', ${itemLocations.stateCode},
          ${itemLocations.countyName}, ${itemLocations.city}] || ${itemLocations.regions}
      ) AS locations(value) WHERE value IS NOT NULL AND value <> '' ORDER BY value
    `);
    const legacyGeographies = await db
      .selectDistinct({ value: itelItems.geography })
      .from(itelItems)
      .where(
        and(
          isNotNull(itelItems.geography),
          ne(itelItems.geography, ""),
          notExists(
            db
              .select({ id: itemLocations.id })
              .from(itemLocations)
              .where(eq(itemLocations.itemId, itelItems.itemId)),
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
      .selectDistinct({ value: itelItems.zapRelevance })
      .from(itelItems);
    const zapRelevances = [
      ...new Set(
        relevanceRows.flatMap(row => parseClassificationLabels(row.value)),
      ),
    ].sort();
    const sourceRows = await db
      .selectDistinct({ sourceId: sources.sourceId, name: sources.name })
      .from(sources)
      .innerJoin(itelItems, eq(sources.sourceId, itelItems.sourceId))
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

export async function getIntelligenceItemsViewData(
  filters: IntelligenceFilters,
) {
  const [items, options] = await Promise.all([
    getIntelligenceLibraryItems(filters),
    getIntelligenceLibraryFilterOptions(),
  ]);
  return { items, options };
}
