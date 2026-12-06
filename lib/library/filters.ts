import type { SearchParams } from "../validation/search-params.ts";
import type {
  DateField,
  LibraryRow,
  LibrarySection,
  TopicGroup,
} from "./rows.ts";
import { parseCalendarDate } from "../validation/calendar-date.ts";
import { getAllowedValues, getValues } from "../validation/search-params.ts";
import { isUuid } from "../validation/uuid.ts";
import { parseClassificationLabels } from "./format-intel-type.ts";
import { formatShortDate } from "./rows.ts";
import INTELLIGENCE_TAXONOMY from "./taxonomy.ts";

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

export type DateRange = "7d" | "30d" | "90d" | "year" | "custom";
export type DateFilter = {
  field: DateField;
  range: DateRange;
  /** Inclusive ISO dates (YYYY-MM-DD) for a custom range. */
  from?: string;
  to?: string;
};

export type LibraryFilters = {
  topics: string[];
  date: DateFilter | null;
  locations: string[];
  priorities: string[];
  evidence: string[];
  platforms: string[];
  sources: string[];
};

export type FilterCategory =
  | "topic"
  | "date"
  | "location"
  | "priority"
  | "evidence"
  | "platform"
  | "source";

export const CATEGORIES: Record<LibrarySection, FilterCategory[]> = {
  patterns: ["topic", "date", "priority", "evidence", "platform"],
  incidents: ["topic", "date", "location", "source"],
};

export const CATEGORY_LABELS: Record<FilterCategory, string> = {
  topic: "Topic",
  date: "Date",
  location: "Location",
  priority: "Priority",
  evidence: "Evidence",
  platform: "Platform",
  source: "Source",
};

export const TOPIC_GROUPS: Record<LibrarySection, TopicGroup[]> = {
  patterns: ["exploitation", "populations"],
  incidents: ["exploitation", "platforms", "populations"],
};

export const TOPIC_GROUP_LABELS: Record<TopicGroup, string> = {
  exploitation: "Exploitation",
  platforms: "Platforms",
  populations: "Populations",
};

export const DATE_FIELDS: Record<LibrarySection, DateField[]> = {
  patterns: ["emerged"],
  incidents: ["published", "incident", "edited"],
};

export const DATE_FIELD_LABELS: Record<DateField, string> = {
  published: "Published",
  incident: "Incident",
  edited: "Edited",
  emerged: "Emerged",
};

export const DATE_RANGE_LABELS: Record<Exclude<DateRange, "custom">, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  year: "This year",
};

export const emptyFilters = (): LibraryFilters => ({
  topics: [],
  date: null,
  locations: [],
  priorities: [],
  evidence: [],
  platforms: [],
  sources: [],
});

export const topicKey = (group: TopicGroup, value: string) =>
  `${group}:${value}`;

export function splitTopicKey(key: string): [TopicGroup, string] {
  const index = key.indexOf(":");
  return [key.slice(0, index) as TopicGroup, key.slice(index + 1)];
}

export function isCategoryActive(
  filters: LibraryFilters,
  category: FilterCategory,
): boolean {
  switch (category) {
    case "topic":
      return filters.topics.length > 0;
    case "date":
      return filters.date !== null;
    case "location":
      return filters.locations.length > 0;
    case "priority":
      return filters.priorities.length > 0;
    case "evidence":
      return filters.evidence.length > 0;
    case "platform":
      return filters.platforms.length > 0;
    case "source":
      return filters.sources.length > 0;
  }
}

export const activeCategories = (
  filters: LibraryFilters,
  view: LibrarySection,
) => CATEGORIES[view].filter(category => isCategoryActive(filters, category));

export function clearCategory(
  filters: LibraryFilters,
  category: FilterCategory,
): LibraryFilters {
  const next = { ...filters };
  if (category === "topic") next.topics = [];
  if (category === "date") next.date = null;
  if (category === "location") next.locations = [];
  if (category === "priority") next.priorities = [];
  if (category === "evidence") next.evidence = [];
  if (category === "platform") next.platforms = [];
  if (category === "source") next.sources = [];
  return next;
}

export function toggleValue(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter(existing => existing !== value)
    : [...values, value];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function dateBounds(
  filter: DateFilter,
  now: Date,
): { from?: string; to?: string } {
  const isoDay = (date: Date) => date.toISOString().slice(0, 10);
  switch (filter.range) {
    case "7d":
    case "30d":
    case "90d": {
      const days = Number.parseInt(filter.range, 10);
      return { from: isoDay(new Date(now.getTime() - days * DAY_MS)) };
    }
    case "year":
      return { from: `${now.getUTCFullYear()}-01-01` };
    case "custom":
      return { from: filter.from, to: filter.to };
  }
}

function matchesCategory(
  row: LibraryRow,
  filters: LibraryFilters,
  category: FilterCategory,
  now: Date,
): boolean {
  const { facets } = row;
  const anyOf = (selected: string[], values: string[]) =>
    selected.length === 0 || values.some(value => selected.includes(value));

  switch (category) {
    case "topic": {
      // OR within a group, AND across groups.
      const byGroup = new Map<TopicGroup, string[]>();
      for (const key of filters.topics) {
        const [group, value] = splitTopicKey(key);
        byGroup.set(group, [...(byGroup.get(group) ?? []), value]);
      }
      return [...byGroup].every(([group, values]) =>
        anyOf(values, facets.topics[group] ?? []),
      );
    }
    case "date": {
      if (!filters.date) return true;
      const value = facets.dates[filters.date.field]?.slice(0, 10);
      if (!value) return false;
      const { from, to } = dateBounds(filters.date, now);
      return (!from || value >= from) && (!to || value <= to);
    }
    case "location":
      return anyOf(
        filters.locations,
        facets.locations.flatMap(path => path.map(node => node.key)),
      );
    case "priority":
      return anyOf(
        filters.priorities,
        facets.priority ? [facets.priority] : [],
      );
    case "evidence":
      return anyOf(filters.evidence, facets.evidence ? [facets.evidence] : []);
    case "platform":
      return anyOf(filters.platforms, facets.platforms);
    case "source":
      return anyOf(filters.sources, facets.source ? [facets.source.id] : []);
  }
}

export function matchesFilters(
  row: LibraryRow,
  filters: LibraryFilters,
  view: LibrarySection,
  now: Date,
  except?: FilterCategory,
): boolean {
  return CATEGORIES[view].every(
    category =>
      category === except || matchesCategory(row, filters, category, now),
  );
}

export function mostLimitingCategory(
  rows: LibraryRow[],
  filters: LibraryFilters,
  view: LibrarySection,
  now: Date,
): FilterCategory | null {
  let best: FilterCategory | null = null;
  let bestCount = 0;
  for (const category of activeCategories(filters, view)) {
    const count = rows.filter(row =>
      matchesFilters(row, filters, view, now, category),
    ).length;
    // Later categories win ties: they're usually the narrower ones.
    if (count > 0 && count >= bestCount) {
      best = category;
      bestCount = count;
    }
  }
  return best;
}

export const capitalize = (value: string) =>
  value ? value.charAt(0).toUpperCase() + value.slice(1) : value;

export function dateRangeLabel(filter: DateFilter): string {
  if (filter.range !== "custom") return DATE_RANGE_LABELS[filter.range];
  const from = formatShortDate(filter.from ?? null);
  const to = formatShortDate(filter.to ?? null);
  if (from && to) return `${from} – ${to}`;
  if (from) return `Since ${from}`;
  if (to) return `Until ${to}`;
  return "Any time";
}

const DATE_CHIP_LABELS: Record<DateField, string> = {
  published: "Date published",
  incident: "Date of incident",
  edited: "Date edited",
  emerged: "Date emerged",
};

export type FilterLabels = {
  locations: Map<string, string>;
  sources: Map<string, string>;
};

export type FilterChip = {
  category: FilterCategory;
  label: string;
  value: string;
};

function summarize(values: string[]): string {
  return values.length > 1
    ? `${values[0]} +${values.length - 1}`
    : (values[0] ?? "");
}

function categoryValues(
  filters: LibraryFilters,
  category: FilterCategory,
  labels: FilterLabels,
): string[] {
  switch (category) {
    case "topic":
      return filters.topics.map(key => capitalize(splitTopicKey(key)[1]));
    case "date":
      return filters.date ? [dateRangeLabel(filters.date)] : [];
    case "location":
      return filters.locations.map(key => labels.locations.get(key) ?? key);
    case "priority":
      return filters.priorities;
    case "evidence":
      return filters.evidence;
    case "platform":
      return filters.platforms.map(capitalize);
    case "source":
      return filters.sources.map(id => labels.sources.get(id) ?? "Unknown");
  }
}

export function filterChips(
  filters: LibraryFilters,
  view: LibrarySection,
  labels: FilterLabels,
): FilterChip[] {
  return activeCategories(filters, view).map(category => ({
    category,
    label:
      category === "date" && filters.date
        ? DATE_CHIP_LABELS[filters.date.field]
        : CATEGORY_LABELS[category],
    value: summarize(categoryValues(filters, category, labels)),
  }));
}

export function describeNoResults(
  filters: LibraryFilters,
  view: LibrarySection,
  labels: FilterLabels,
): string {
  const noun = view;
  const or = (values: string[]) =>
    values.length > 1
      ? `${values.slice(0, -1).join(", ")} or ${values[values.length - 1]}`
      : values[0];
  const places = filters.locations.map(key => labels.locations.get(key) ?? key);
  const topics = filters.topics.map(key => splitTopicKey(key)[1].toLowerCase());

  if (!places.length && !topics.length && !filters.date) {
    return "Try removing a filter, or clear them all.";
  }

  let sentence = places.length
    ? `${or(places)} ${places.length > 1 ? "have" : "has"} no ${noun}`
    : `There are no ${noun}`;
  if (topics.length) sentence += ` about ${or(topics)}`;
  if (filters.date) {
    const { range } = filters.date;
    sentence +=
      range === "year"
        ? " this year"
        : range === "custom"
          ? ` in that date range`
          : ` in the ${DATE_RANGE_LABELS[range].toLowerCase()}`;
  }
  return `${sentence}.`;
}

// URL search params. Every filter is a repeatable key; the date is one value
// "field:range" or "field:custom:from:to".
const LIST_PARAMS = {
  topic: "topics",
  location: "locations",
  priority: "priorities",
  evidence: "evidence",
  platform: "platforms",
  source: "sources",
} as const;

export const FILTER_PARAM_NAMES = [...Object.keys(LIST_PARAMS), "date"];

const DATE_RANGES: DateRange[] = ["7d", "30d", "90d", "year", "custom"];

export function parseFilters(
  params: SearchParams,
  view: LibrarySection,
): LibraryFilters {
  const filters = emptyFilters();
  for (const [param, key] of Object.entries(LIST_PARAMS)) {
    filters[key] = getValues(params, param);
  }
  filters.topics = filters.topics.filter(key => {
    const [group] = splitTopicKey(key);
    return TOPIC_GROUPS[view].includes(group);
  });

  const [field, range, from, to] = (getValues(params, "date")[0] ?? "").split(
    ":",
  );
  if (
    DATE_FIELDS[view].includes(field as DateField) &&
    DATE_RANGES.includes(range as DateRange)
  ) {
    const validFrom =
      range === "custom" && parseCalendarDate(from) ? from : undefined;
    const validTo =
      range === "custom" && parseCalendarDate(to) ? to : undefined;
    if (range !== "custom" || validFrom || validTo) {
      filters.date = {
        field: field as DateField,
        range: range as DateRange,
        ...(validFrom ? { from: validFrom } : {}),
        ...(validTo ? { to: validTo } : {}),
      };
    }
  }

  for (const category of Object.keys(CATEGORY_LABELS) as FilterCategory[]) {
    if (!CATEGORIES[view].includes(category)) {
      Object.assign(filters, clearCategory(filters, category));
    }
  }
  return filters;
}

export function writeFilterParams(
  params: URLSearchParams,
  filters: LibraryFilters,
  view?: LibrarySection,
): URLSearchParams {
  for (const name of FILTER_PARAM_NAMES) {
    if (view !== "incidents" || name !== "platform") params.delete(name);
  }
  for (const [param, key] of Object.entries(LIST_PARAMS)) {
    for (const value of filters[key]) params.append(param, value);
  }
  if (filters.date) {
    const { field, range, from, to } = filters.date;
    params.set(
      "date",
      range === "custom"
        ? `${field}:custom:${from ?? ""}:${to ?? ""}`
        : `${field}:${range}`,
    );
  }
  return params;
}
