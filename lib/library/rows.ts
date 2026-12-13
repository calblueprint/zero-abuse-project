import type { Accident } from "@/db/queries/library";
import type { EmergingPattern } from "@/lib/library/pattern-filters";
import type { ItemLocation, LocationNode } from "./locations.ts";
import {
  formatIntelType,
  parseClassificationLabels,
} from "./format-intel-type.ts";
import { incidentSearchFields } from "./incident-search.ts";
import { locationPath } from "./locations.ts";
import { patternSearchValues } from "./pattern-filters.ts";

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
  reviewStatus?: EmergingPattern["reviewStatus"];
  detail: { primary: string; secondary: string };
  tag: { label: string; tone: TagTone };
  date: string;
  sortDate: string | null;
  isNew: boolean;
  saved: boolean;
  archived: boolean;
  facets: RowFacets;
};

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
      primary: item.sourceUrl
        ? sourceDomain(item.sourceUrl, item.sourceName)
        : item.sourceName,
      secondary: item.sourceUrl ? item.sourceName : "",
    },
    // An upload with no link still counts as its own source.
    tag: {
      label: plural(Math.max(item.sourceCount, 1), "source"),
      tone: "neutral",
    },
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
