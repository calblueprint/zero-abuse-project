import type { Accident } from "@/db/queries/library";
import type { EmergingPattern } from "@/lib/library/pattern-filters";
import type { ItemLocation, LocationNode } from "./locations.ts";
import type { ItemType } from "./saved.ts";
import {
  formatIntelType,
  parseClassificationLabels,
} from "../library/format-intel-type.ts";
import { locationPath } from "./locations.ts";

export type LibraryView = "patterns" | "incidents";
export type TagTone = "high" | "moderate" | "neutral";
export type TopicGroup = "exploitation" | "platforms" | "populations";
export type DateField = "published" | "incident" | "edited" | "emerged";

/** What the filters match a row on. */
export type RowFacets = {
  topics: Record<TopicGroup, string[]>;
  /** The pattern Platform filter (incidents filter platforms as a topic). */
  platforms: string[];
  priority: string | null;
  evidence: string | null;
  source: { id: string; name: string } | null;
  /** One path per place the row mentions, country first. */
  locations: LocationNode[][];
  dates: Partial<Record<DateField, string | null>>;
};

/** One table row, already formatted, shared by the patterns and incidents views. */
export type LibraryRow = {
  id: string;
  kind: ItemType;
  title: string;
  /** Second line under the title. */
  meta: string;
  /** Detail page; omitted when the row has none yet. */
  href?: string;
  /** Two-line cell: evidence for patterns, lead source for incidents. */
  detail: { primary: string; secondary: string };
  tag: { label: string; tone: TagTone };
  /** Text of the last column. */
  date: string;
  /** ISO timestamp used to sort; null sorts last. */
  sortDate: string | null;
  isNew: boolean;
  saved: boolean;
  archived: boolean;
  /** When it was archived; null if unknown or not archived. */
  archivedAt: string | null;
  facets: RowFacets;
};

const DAY_MS = 24 * 60 * 60 * 1000;
// Placeholder window for "new since your last visit" until visits are recorded.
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

/** "18 Oct" */
export function formatShortDate(value: string | null): string | null {
  const date = parseDate(value);
  return date ? shortDate.format(date) : null;
}

/** "Today", "2 days ago", "1 week ago", then a short date. */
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

/** "https://www.ncmec.org/x" → "ncmec.org" */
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
  Unassessed: "neutral",
};

export function toPatternRow(pattern: EmergingPattern, now: Date): LibraryRow {
  return {
    id: pattern.id,
    kind: "pattern",
    title: pattern.title,
    meta: joinMeta([formatShortDate(pattern.surfacedAt), pattern.description]),
    // TODO: Link to the pattern page (Figma 4.1) once it exists.
    detail: {
      primary: plural(pattern.supportingItemCount, "incident"),
      secondary: plural(pattern.sourceCount, "source"),
    },
    tag: { label: pattern.priority, tone: priorityTone[pattern.priority] },
    // PLACEHOLDER: patterns have no "updated" timestamp yet, so use when they
    // emerged.
    date: formatRelativeDate(pattern.surfacedAt, now),
    sortDate: pattern.surfacedAt,
    // PLACEHOLDER: no per-user "last visit" yet; treat unreviewed patterns as new.
    // Priority is always "Unassessed" until the patterns table stores one.
    isNew: pattern.reviewStatus === "Needs review" && !pattern.archived,
    // PLACEHOLDER: saving and archiving only last until reload (no tables yet).
    saved: pattern.saved,
    archived: pattern.archived,
    archivedAt: null,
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
      // Patterns have no locations of their own yet.
      locations: [],
      dates: { emerged: pattern.surfacedAt },
    },
  };
}

export function toIncidentRow(
  item: Accident,
  now: Date,
  locations: ItemLocation[] = [],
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
    detail: {
      primary: sourceDomain(item.sourceUrl, item.sourceName),
      // PLACEHOLDER: sources have no credibility rating yet.
      secondary: "Credibility not rated",
    },
    // PLACEHOLDER: an incident is one item from one source until items are
    // grouped into incidents.
    tag: { label: "1 source", tone: "neutral" },
    date: formatShortDate(item.publishedAt) ?? "No date",
    sortDate: item.publishedAt,
    // PLACEHOLDER: no per-user "last visit" yet; treat recently added items as new.
    isNew:
      updated !== null &&
      now.getTime() - updated.getTime() < NEW_INCIDENT_WINDOW_DAYS * DAY_MS,
    // PLACEHOLDER: saving and archiving only last until reload (no tables yet).
    saved: false,
    archived: false,
    archivedAt: null,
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
      // PLACEHOLDER: items have no separate incident date yet, so "Incident"
      // uses the published date. "Edited" falls back to added/published.
      dates: {
        published: item.publishedAt,
        incident: item.publishedAt,
        edited: item.updatedAt,
      },
    },
  };
}

/** Whether a row matches a library search (title, second line or detail). */
export function matchesSearch(row: LibraryRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return (
    !needle ||
    [row.title, row.meta, row.detail.primary].some(text =>
      text.toLowerCase().includes(needle),
    )
  );
}

/** Splits text around the first case-insensitive match, for highlighting. */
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
