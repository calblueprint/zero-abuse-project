import type { ItemLocation } from "./locations.ts";
import type { PatternPriority } from "./pattern-filters.ts";
import {
  formatLongDate,
  formatShortDate,
} from "@/app/(authenticated)/(approved)/admin/users/view";
import { formatIntelType } from "./format-intel-type.ts";
import { locationPath } from "./locations.ts";

export type Credibility = "High" | "Medium" | "Low";

export type SourceDocument = {
  id: string;
  itemId: string;
  url: string | null;
  filename: string | null;
  title: string | null;
  docType: string | null;
  format: keyof typeof SOURCE_FORMAT_LABELS;
  publishedAt: string | null;
  addedAt: string | null;
  publisher: string | null;
  credibility: Credibility | null;
};

export type PatternRef = {
  id: string;
  title: string;
  priority: PatternPriority;
  incidentCount: number;
  emergedAt: string | null;
  updatedAt: string | null;
};

export type IncidentRef = {
  id: string;
  title: string;
  type: string | null;
  location: string | null;
  publishedAt: string | null;
};

export type IncidentDetail = IncidentRef & {
  archived: boolean;
  adminOnly: boolean;
  // The taxonomy label behind type, e.g. "research finding".
  typeValue: string | null;
  summary: string;
  platforms: string[];
  locations: ItemLocation[];
  editedAt: string | null;
  // Last edit, or when it was added.
  updatedAt: string | null;
  sources: SourceDocument[];
  patterns: PatternRef[];
};

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

// "Harris County, Texas": the most specific place, with its state.
export function formatLocation(location: ItemLocation): string | null {
  const path = locationPath(location);
  const place = path[path.length - 1];
  if (!place) return null;
  const state = path.find(node => node.level === "state");
  return state && state !== place
    ? `${place.label}, ${state.label}`
    : place.label;
}

// The most specific place, plus how many others there are.
export function formatIncidentLocation(
  locations: ItemLocation[],
): string | null {
  const ranked = [...locations].sort(
    (a, b) => locationPath(b).length - locationPath(a).length,
  );
  const labels = [
    ...new Set(ranked.flatMap(location => formatLocation(location) ?? [])),
  ];
  if (!labels.length) return null;
  return labels.length > 1 ? `${labels[0]} +${labels.length - 1}` : labels[0];
}

// "4 states, 2 countries" across every location in a pattern.
export function summarizeLocations(locations: ItemLocation[]): string | null {
  const nodes = locations.flatMap(locationPath);
  const keys = (level: string) =>
    new Set(nodes.filter(node => node.level === level).map(node => node.key));
  const states = keys("state");
  const countries = keys("country");

  const parts = [];
  if (states.size) parts.push(plural(states.size, "state"));
  if (countries.size > 1 || (countries.size === 1 && !states.size)) {
    parts.push(plural(countries.size, "country", "countries"));
  }
  return parts.join(", ") || null;
}

export function credibilityFromTier(
  tier: string | null | undefined,
): Credibility | null {
  switch (tier?.trim()) {
    case "1":
      return "High";
    case "2":
      return "Medium";
    case "3":
      return "Low";
    default:
      return null;
  }
}

export const evidenceLabel = (sourceCount: number) =>
  sourceCount > 1 ? "Corroborated" : "Single source";

export function formatIncidentType(
  intelType: string | null | undefined,
): string | null {
  const label = formatIntelType(intelType);
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : null;
}

export const SOURCE_FORMAT_LABELS = {
  web: "Web page",
  pdf: "PDF",
  txt: "TXT",
  docx: "DOCX",
  epub: "EPUB",
  document: "Document",
} as const;

export const UPLOADED_SOURCE_LABEL = "Uploaded document";

export function uploadFormat(filename: string): SourceDocument["format"] {
  const extension = filename.split(".").pop()?.toLowerCase();
  return extension === "pdf" ||
    extension === "txt" ||
    extension === "docx" ||
    extension === "epub"
    ? extension
    : "document";
}

export const evidenceKey = (document: SourceDocument) =>
  document.filename ? document.id : (document.url ?? document.id);

export function formatReportingPeriod(
  dates: (string | null)[],
  nowIso: string,
): string | null {
  const times = dates
    .flatMap(date => (date ? Date.parse(date) : []))
    .filter(Number.isFinite);
  if (!times.length) return null;

  const first = new Date(Math.min(...times)).toISOString();
  const last = new Date(Math.max(...times)).toISOString();
  const start = formatShortDate(first, nowIso);
  const end = formatShortDate(last, nowIso);
  if (start === end) return start;

  return first.slice(0, 4) === last.slice(0, 4)
    ? `${start} to ${end}`
    : `${formatLongDate(first)} to ${formatLongDate(last)}`;
}

// "Event in Harris County, Texas, on 18 Oct 2026"
export function describeIncident(incident: IncidentRef): string {
  const type = incident.type ?? "Incident";
  const place = incident.location ? ` in ${incident.location}` : "";
  const date = incident.publishedAt
    ? `${place ? "," : ""} on ${formatLongDate(incident.publishedAt)}`
    : "";
  return `${type}${place}${date}`;
}

export const countPlatforms = (incidents: { platforms: string[] }[]) =>
  new Set(incidents.flatMap(incident => incident.platforms)).size;
