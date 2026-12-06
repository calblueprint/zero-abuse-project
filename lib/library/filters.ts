import type { SearchParams } from "@/lib/validation/search-params";
import { parseClassificationLabels } from "@/lib/library/format-intel-type";
import INTELLIGENCE_TAXONOMY from "@/lib/library/taxonomy";
import { parseCalendarDate } from "@/lib/validation/calendar-date";
import { getAllowedValues, getValues } from "@/lib/validation/search-params";
import { isUuid } from "@/lib/validation/uuid";

export const intelligenceSortOptions = [
  "Most recent",
  "Oldest",
  "Title",
] as const;

export type IntelligenceFilters = {
  sort: (typeof intelligenceSortOptions)[number];
  search: string;
  exploitationTypes: string[];
  platforms: string[];
  technologies: string[];
  affectedPopulations: string[];
  offenderTactics: string[];
  geographies: string[];
  intelTypes: string[];
  zapRelevances: string[];
  sourceIds: string[];
  hasInvalidSourceIds: boolean;
  publishedFrom?: Date;
  publishedTo?: Date;
};

export const parseIntelligenceFilters = (
  params: SearchParams,
): IntelligenceFilters => {
  const publishedFrom = parseCalendarDate(
    getValues(params, "publishedFrom")[0],
  );
  const publishedTo = parseCalendarDate(getValues(params, "publishedTo")[0]);
  const requestedSourceIds = getValues(params, "sourceId");
  const sourceIds = requestedSourceIds.filter(isUuid);

  return {
    search: getValues(params, "q")[0] ?? "",
    sort:
      (getAllowedValues(params, "sort", intelligenceSortOptions)[0] as
        IntelligenceFilters["sort"] | undefined) ?? "Most recent",
    exploitationTypes: getAllowedValues(
      params,
      "exploitationType",
      INTELLIGENCE_TAXONOMY.exploitationTypes,
    ),
    platforms: getAllowedValues(
      params,
      "platform",
      INTELLIGENCE_TAXONOMY.platforms,
    ),
    technologies: getAllowedValues(
      params,
      "technology",
      INTELLIGENCE_TAXONOMY.technologies,
    ),
    affectedPopulations: getAllowedValues(
      params,
      "affectedPopulation",
      INTELLIGENCE_TAXONOMY.affectedPopulations,
    ),
    offenderTactics: getAllowedValues(
      params,
      "offenderTactic",
      INTELLIGENCE_TAXONOMY.offenderTactics,
    ),
    geographies: getValues(params, "geography"),
    intelTypes: getAllowedValues(
      params,
      "intelType",
      INTELLIGENCE_TAXONOMY.intelTypes,
    ),
    zapRelevances: [
      ...new Set(
        getValues(params, "zapRelevance").flatMap(parseClassificationLabels),
      ),
    ],
    sourceIds,
    hasInvalidSourceIds: sourceIds.length !== requestedSourceIds.length,
    publishedFrom,
    publishedTo,
  };
};
