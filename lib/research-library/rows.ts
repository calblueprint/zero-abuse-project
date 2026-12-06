import type { Accident } from "@/db/queries/library";
import type { EmergingPattern } from "@/lib/library/pattern-filters";
import { formatIntelType } from "../library/format-intel-type.ts";

export type LibraryView = "patterns" | "incidents";
export type TagTone = "high" | "moderate" | "neutral";

/** One table row, already formatted, shared by the patterns and incidents views. */
export type LibraryRow = {
  id: string;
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
    saved: pattern.saved,
    archived: pattern.archived,
  };
}

export function toIncidentRow(item: Accident, now: Date): LibraryRow {
  const updated = parseDate(item.updatedAt);
  return {
    id: item.itemId,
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
    // PLACEHOLDER: incidents can't be saved or archived in the database yet.
    saved: false,
    archived: false,
  };
}
