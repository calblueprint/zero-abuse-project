import { isUuid } from "../validation/uuid.ts";

export const RECENT_HISTORY_LIMIT = 30;

export type RecentVisit = {
  id: string;
  kind: "accident" | "pattern";
  openedAt: string | null;
};

export function parseRecentVisits(value: unknown): RecentVisit[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const visits: RecentVisit[] = [];

  for (const entry of value) {
    // Older profiles stored accident IDs as plain strings.
    const visit =
      typeof entry === "string" ? { id: entry, kind: "accident" } : entry;
    if (
      !visit ||
      !isUuid(visit.id) ||
      (visit.kind !== "accident" && visit.kind !== "pattern")
    )
      continue;

    const id = visit.id.toLowerCase();
    const key = `${visit.kind}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    visits.push({
      id,
      kind: visit.kind,
      openedAt:
        typeof visit.openedAt === "string" &&
        Number.isFinite(Date.parse(visit.openedAt))
          ? visit.openedAt
          : null,
    });
    if (visits.length === RECENT_HISTORY_LIMIT) break;
  }

  return visits;
}
