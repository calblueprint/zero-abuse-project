import type { Accident } from "@/db/queries/library";
import type { EmergingPattern } from "@/lib/library/pattern-filters";
import type {
  SearchParams,
  SortDirection,
} from "../validation/search-params.ts";
import type { SourceDocument } from "./incidents.ts";
import type { ItemLocation, LocationNode } from "./locations.ts";
import {
  getAllowedValues,
  getValues,
  SORT_DIRECTIONS,
} from "../validation/search-params.ts";
import {
  formatIntelType,
  parseClassificationLabels,
} from "./format-intel-type.ts";
import { incidentSearchFields } from "./incident-search.ts";
import { UPLOADED_SOURCE_LABEL } from "./incidents.ts";
import { locationPath } from "./locations.ts";
import { patternSearchValues, priorityOptions } from "./pattern-filters.ts";

export type LibrarySection = "patterns" | "incidents";
export type TagTone = "high" | "moderate" | "low" | "neutral";
export type TopicGroup = "exploitation" | "platforms" | "populations";
export type DateField = "published" | "incident" | "edited" | "emerged";

export type RowFacets = {
  topics: Record<TopicGroup, string[]>;
  platforms: string[];
  priority: string | null;
  evidence: string | null;
  source: { id: string; name: string } | null;
  locations: LocationNode[][];
  dates: Partial<Record<DateField, string | null>>;
};

export type LibraryRow = {
  id: string;
  kind: "pattern" | "incident";
  title: string;
  meta: string;
  href: string;
  searchValues: string[];
  supportingItemCount?: number;
  sourceCount?: number;
  reviewStatus?: EmergingPattern["reviewStatus"];
  detail: { primary: string; secondary: string; opens?: boolean };
  tag: { label: string; tone: TagTone };
  date: string;
  sortDate: string | null;
  isNew: boolean;
  saved: boolean;
  archived: boolean;
  facets: RowFacets;
};

// One per column: the title, the detail and tag columns, and the date.
export const LIBRARY_SORTS = ["title", "detail", "tag", "date"] as const;
export type LibrarySortKey = (typeof LIBRARY_SORTS)[number];
export type LibrarySort = { sort: LibrarySortKey; dir: SortDirection };

// The order a column starts in when it is first clicked.
export const LIBRARY_SORT_DIRS: Record<
  LibrarySection,
  Record<LibrarySortKey, SortDirection>
> = {
  patterns: { title: "asc", detail: "desc", tag: "desc", date: "desc" },
  incidents: { title: "asc", detail: "asc", tag: "desc", date: "desc" },
};

export function parseLibrarySort(
  params: SearchParams,
  view: LibrarySection,
): LibrarySort {
  const dirs = LIBRARY_SORT_DIRS[view];
  const value = getValues(params, "sort")[0];
  // Links saved while sorting was a menu.
  if (value === "Oldest") return { sort: "date", dir: "asc" };
  if (value === "Title") return { sort: "title", dir: "asc" };

  const sort = LIBRARY_SORTS.find(key => key === value) ?? "date";
  return {
    sort,
    dir: getAllowedValues(params, "dir", SORT_DIRECTIONS)[0] ?? dirs[sort],
  };
}

const compareTitles = (a: LibraryRow, b: LibraryRow) =>
  a.title.localeCompare(b.title);

// priorityOptions lists the highest priority first.
const priorityRank = (row: LibraryRow) =>
  -(priorityOptions as readonly string[]).indexOf(row.facets.priority ?? "");

export function compareLibraryRows(
  a: LibraryRow,
  b: LibraryRow,
  { sort, dir }: LibrarySort,
): number {
  const sign = dir === "asc" ? 1 : -1;
  if (sort === "date") {
    // Rows without a date stay last in either order.
    if (!a.sortDate || !b.sortDate) return a.sortDate ? -1 : b.sortDate ? 1 : 0;
    return a.sortDate.localeCompare(b.sortDate) * sign;
  }

  const order =
    sort === "title"
      ? compareTitles(a, b)
      : a.kind === "pattern"
        ? sort === "tag"
          ? priorityRank(a) - priorityRank(b)
          : (a.supportingItemCount ?? 0) - (b.supportingItemCount ?? 0)
        : sort === "tag"
          ? (a.sourceCount ?? 0) - (b.sourceCount ?? 0)
          : a.detail.primary.localeCompare(b.detail.primary);
  return order * sign || compareTitles(a, b);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NEW_INCIDENT_WINDOW_DAYS = 7;

const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatShortDate(value: string | null): string | null {
  const date = parseDate(value);
  return date ? shortDate.format(date) : null;
}

export function formatRelativeDate(value: string | null, now: Date): string {
  const date = parseDate(value);
  if (!date) return "—";
  const days = Math.floor((now.getTime() - date.getTime()) / DAY_MS);
  if (days < 1) return "Today";
  if (days < 7) return days === 1 ? "1 day ago" : `${days} days ago`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? "1 week ago" : `${weeks} weeks ago`;
  }
  return shortDate.format(date);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function capitalize(value: string | null): string | null {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function joinMeta(parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(" · ");
}

export function sourceDomain(url: string, fallback: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || fallback;
  } catch {
    return fallback;
  }
}

export function sourceDocumentLabel(document: SourceDocument): string {
  return (
    document.filename ??
    (document.url ? sourceDomain(document.url, document.url) : "Unknown source")
  );
}

const priorityTone: Record<EmergingPattern["priority"], TagTone> = {
  High: "high",
  Moderate: "moderate",
  Low: "low",
  Unassessed: "neutral",
};

export function toPatternRow(pattern: EmergingPattern, now: Date): LibraryRow {
  return {
    id: pattern.id,
    kind: "pattern",
    title: pattern.title,
    meta: joinMeta([formatShortDate(pattern.surfacedAt), pattern.description]),
    href: `/patterns/${pattern.id}`,
    searchValues: patternSearchValues(pattern),
    supportingItemCount: pattern.supportingItemCount,
    reviewStatus: pattern.reviewStatus,
    detail: {
      primary: plural(pattern.supportingItemCount, "incident"),
      secondary: plural(pattern.sourceCount, "source"),
    },
    tag: { label: pattern.priority, tone: priorityTone[pattern.priority] },
    date: formatRelativeDate(pattern.surfacedAt, now),
    sortDate: pattern.surfacedAt,
    isNew: pattern.reviewStatus === "Needs review" && !pattern.archived,
    saved: pattern.saved,
    archived: pattern.archived,
    facets: {
      topics: {
        exploitation: pattern.topic ? [pattern.topic] : [],
        platforms: [],
        populations: pattern.populations,
      },
      platforms: pattern.platforms,
      priority: pattern.priority,
      evidence: pattern.evidence,
      source: null,
      locations: [],
      dates: { emerged: pattern.surfacedAt },
    },
  };
}

export function toIncidentRow(
  item: Accident,
  now: Date,
  locations: ItemLocation[] = [],
  saved = false,
): LibraryRow {
  const updated = parseDate(item.updatedAt);
  // One source per incident until multi-source incidents land.
  const sourceCount = 1;
  return {
    id: item.itemId,
    kind: "incident",
    title: item.title?.trim() || "Untitled incident",
    meta: joinMeta([
      capitalize(formatIntelType(item.intelType)),
      formatIntelType(item.geography),
    ]),
    href: `/accidents/${item.itemId}`,
    searchValues: incidentSearchFields.flatMap(field => item[field] ?? []),
    detail: {
      primary:
        item.uploadFilename ??
        (item.sourceUrl
          ? sourceDomain(item.sourceUrl, item.sourceName)
          : item.sourceName),
      secondary: item.uploadFilename
        ? UPLOADED_SOURCE_LABEL
        : item.sourceUrl
          ? item.sourceName
          : "",
      opens: Boolean(item.sourceUrl),
    },
    sourceCount,
    tag: { label: plural(sourceCount, "source"), tone: "neutral" },
    date: formatShortDate(item.publishedAt) ?? "No date",
    sortDate: item.publishedAt,
    isNew:
      updated !== null &&
      now.getTime() - updated.getTime() < NEW_INCIDENT_WINDOW_DAYS * DAY_MS,
    saved,
    archived: item.archivedAt != null,
    facets: {
      topics: {
        exploitation: parseClassificationLabels(item.exploitationType),
        platforms: parseClassificationLabels(item.platform),
        populations: parseClassificationLabels(item.affectedPopulation),
      },
      platforms: [],
      priority: null,
      evidence: null,
      source: { id: item.sourceId, name: item.sourceName },
      locations: locations.map(locationPath).filter(path => path.length > 0),
      // Incidents use the publication date until a separate incident date is available.
      dates: {
        published: item.publishedAt,
        incident: item.publishedAt,
        edited: item.updatedAt,
      },
    },
  };
}

export function matchesSearch(row: LibraryRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return (
    !needle ||
    [...row.searchValues, row.meta, row.detail.primary].some(text =>
      text.toLowerCase().includes(needle),
    )
  );
}

export function splitMatch(
  text: string,
  query: string,
): [before: string, match: string, after: string] {
  const needle = query.trim().toLowerCase();
  const index = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (index < 0) return [text, "", ""];
  return [
    text.slice(0, index),
    text.slice(index, index + needle.length),
    text.slice(index + needle.length),
  ];
}
