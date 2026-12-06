import type { LibraryRow } from "./rows.ts";
import { formatShortDate, sourceDomain } from "./rows.ts";

/** A source added in "Add incident" (Figma 3.4): a link or a PDF. */
export type DraftSource =
  | { kind: "link"; id: string; url: string; domain: string }
  | { kind: "pdf"; id: string; name: string; size: number };

export const PDF_MAX_BYTES = 25 * 1024 * 1024;

/** "2.1 MB", "640 KB" */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Turns what someone pasted into a link, adding https:// if it's missing.
 * Returns null for anything that isn't a web address.
 */
export function parseSourceUrl(input: string): URL | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(
      /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`,
    );
    const isWeb = url.protocol === "http:" || url.protocol === "https:";
    return isWeb && url.hostname.includes(".") ? url : null;
  } catch {
    return null;
  }
}

/** A link as shown in the list: no protocol, no "www.", no trailing slash. */
export function displayUrl(url: URL): string {
  const text = `${url.hostname.replace(/^www\./, "")}${url.pathname}${url.search}`;
  return text.replace(/\/$/, "");
}

/** Why a file can't be added, or null if it's a PDF of an allowed size. */
export function pdfProblem(file: {
  name: string;
  type: string;
  size: number;
}): string | null {
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return `${file.name} isn't a PDF.`;
  if (file.size > PDF_MAX_BYTES) return `${file.name} is over 25 MB.`;
  return null;
}

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

/** The row a new pattern shows as until there's a backend to save it. */
export function newPatternRow(
  input: {
    id: string;
    title: string;
    description: string;
    incidents: LibraryRow[];
  },
  now: Date,
): LibraryRow {
  const today = now.toISOString();
  const sources = new Set(
    input.incidents.flatMap(row =>
      row.facets.source ? [row.facets.source.id] : [],
    ),
  );
  const unique = (values: string[]) => [...new Set(values)];
  return {
    id: input.id,
    kind: "pattern",
    title: input.title,
    meta: [formatShortDate(today), input.description]
      .filter(Boolean)
      .join(" · "),
    detail: {
      primary: plural(input.incidents.length, "incident"),
      secondary: plural(sources.size, "source"),
    },
    tag: { label: "Unassessed", tone: "neutral" },
    date: "Today",
    sortDate: today,
    isNew: false,
    saved: false,
    archived: false,
    archivedAt: null,
    facets: {
      topics: {
        exploitation: unique(
          input.incidents.flatMap(row => row.facets.topics.exploitation),
        ),
        platforms: [],
        populations: unique(
          input.incidents.flatMap(row => row.facets.topics.populations),
        ),
      },
      platforms: unique(
        input.incidents.flatMap(row => row.facets.topics.platforms),
      ),
      priority: "Unassessed",
      evidence: sources.size > 1 ? "Needs corroboration" : "Single source",
      source: null,
      locations: [],
      dates: { emerged: today },
    },
  };
}

/** The row a new incident shows as until there's a backend to save it. */
export function newIncidentRow(
  input: { id: string; title: string; sources: DraftSource[] },
  now: Date,
): LibraryRow {
  const today = now.toISOString();
  const lead = input.sources[0];
  return {
    id: input.id,
    kind: "incident",
    title: input.title,
    meta: "New incident",
    detail: {
      primary: !lead
        ? "No source"
        : lead.kind === "link"
          ? lead.domain
          : lead.name,
      secondary: "Credibility not rated",
    },
    tag: { label: plural(input.sources.length, "source"), tone: "neutral" },
    date: formatShortDate(today) ?? "Today",
    sortDate: today,
    isNew: false,
    saved: false,
    archived: false,
    archivedAt: null,
    facets: {
      topics: { exploitation: [], platforms: [], populations: [] },
      platforms: [],
      priority: null,
      evidence: null,
      source: null,
      locations: [],
      dates: { published: today, incident: today, edited: today },
    },
  };
}

export const linkSource = (id: string, url: URL): DraftSource => ({
  kind: "link",
  id,
  url: url.toString(),
  domain: sourceDomain(url.toString(), url.hostname),
});
