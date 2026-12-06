import type { DateField, LibraryRow, LibraryView, TopicGroup } from "./rows";

export type DateRange = "7d" | "30d" | "90d" | "year" | "custom";
export type DateFilter = {
  field: DateField;
  range: DateRange;
  /** Inclusive ISO dates (YYYY-MM-DD) for a custom range. */
  from?: string;
  to?: string;
};

export type LibraryFilters = {
  /** "group:value", e.g. "exploitation:financial sextortion". */
  topics: string[];
  date: DateFilter | null;
  /** Location node keys (see locations.ts). */
  locations: string[];
  priorities: string[];
  evidence: string[];
  platforms: string[];
  /** Source IDs. */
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

// Patterns have no locations or separate published/incident/edited dates yet.
export const CATEGORIES: Record<LibraryView, FilterCategory[]> = {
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

export const TOPIC_GROUPS: Record<LibraryView, TopicGroup[]> = {
  // Patterns get a separate Platform category instead of a Platforms group.
  patterns: ["exploitation", "populations"],
  incidents: ["exploitation", "platforms", "populations"],
};

export const TOPIC_GROUP_LABELS: Record<TopicGroup, string> = {
  exploitation: "Exploitation",
  platforms: "Platforms",
  populations: "Populations",
};

export const DATE_FIELDS: Record<LibraryView, DateField[]> = {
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

export const activeCategories = (filters: LibraryFilters, view: LibraryView) =>
  CATEGORIES[view].filter(category => isCategoryActive(filters, category));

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

/** The earliest and latest ISO dates (inclusive) a date filter allows. */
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

/** Whether a row passes every filter of the view, optionally skipping one. */
export function matchesFilters(
  row: LibraryRow,
  filters: LibraryFilters,
  view: LibraryView,
  now: Date,
  except?: FilterCategory,
): boolean {
  return CATEGORIES[view].every(
    category =>
      category === except || matchesCategory(row, filters, category, now),
  );
}

/**
 * The active filter whose removal brings back the most rows: the one the
 * no-results state offers to remove. Null when removing any single filter
 * still leaves nothing.
 */
export function mostLimitingCategory(
  rows: LibraryRow[],
  filters: LibraryFilters,
  view: LibraryView,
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

const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const formatDay = (iso: string) =>
  shortDate.format(new Date(`${iso}T00:00:00Z`));

export function dateRangeLabel(filter: DateFilter): string {
  if (filter.range !== "custom") return DATE_RANGE_LABELS[filter.range];
  if (filter.from && filter.to) {
    return `${formatDay(filter.from)} – ${formatDay(filter.to)}`;
  }
  if (filter.from) return `Since ${formatDay(filter.from)}`;
  if (filter.to) return `Until ${formatDay(filter.to)}`;
  return "Any time";
}

const DATE_CHIP_LABELS: Record<DateField, string> = {
  published: "Date published",
  incident: "Date of incident",
  edited: "Date edited",
  emerged: "Date emerged",
};

/** Names for keys the filters store (location keys, source IDs). */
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

/** One chip per active category, e.g. "Topic: Sextortion +1". */
export function filterChips(
  filters: LibraryFilters,
  view: LibraryView,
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

/**
 * Explains an empty result in words, e.g. "Harris County has no patterns
 * about sextortion in the last 30 days."
 */
export function describeNoResults(
  filters: LibraryFilters,
  view: LibraryView,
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

type ParamValue = string | string[] | undefined;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_RANGES: DateRange[] = ["7d", "30d", "90d", "year", "custom"];

export function parseFilters(
  params: Record<string, ParamValue>,
  view: LibraryView,
): LibraryFilters {
  const values = (name: string) => {
    const value = params[name];
    const list = Array.isArray(value) ? value : value ? [value] : [];
    return [...new Set(list.map(item => item.trim()).filter(Boolean))];
  };
  const filters = emptyFilters();
  for (const [param, key] of Object.entries(LIST_PARAMS)) {
    filters[key] = values(param);
  }
  filters.topics = filters.topics.filter(key => {
    const [group] = splitTopicKey(key);
    return TOPIC_GROUPS[view].includes(group);
  });

  const [field, range, from, to] = (values("date")[0] ?? "").split(":");
  if (
    DATE_FIELDS[view].includes(field as DateField) &&
    DATE_RANGES.includes(range as DateRange)
  ) {
    filters.date = {
      field: field as DateField,
      range: range as DateRange,
      ...(range === "custom" && ISO_DAY.test(from ?? "") ? { from } : {}),
      ...(range === "custom" && ISO_DAY.test(to ?? "") ? { to } : {}),
    };
  }

  // Drop categories this view doesn't offer.
  for (const category of Object.keys(CATEGORY_LABELS) as FilterCategory[]) {
    if (!CATEGORIES[view].includes(category)) {
      Object.assign(filters, clearCategory(filters, category));
    }
  }
  return filters;
}

/** Writes the filters into `params`, replacing any filter params already there. */
export function writeFilterParams(
  params: URLSearchParams,
  filters: LibraryFilters,
): URLSearchParams {
  for (const name of FILTER_PARAM_NAMES) params.delete(name);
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
